//! App side of the link: a loopback-only TCP listener. A connection must open with a hello line
//! carrying the session token; anything else is told "not authorised" and closed. After that each
//! line is one JSON-RPC message from the MCP client, passed to the [`Handler`].

use crate::discovery::{self, Endpoint};
use crate::{read_limited_line, MAX_LINE_BYTES};
use std::collections::HashMap;
use std::io::{self, BufReader, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

const HELLO_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_HELLO_BYTES: usize = 4096;

/// Called from the connection threads; keep the calls quick (hand work to another thread).
pub trait Handler: Send + Sync + 'static {
    fn opened(&self, conn: u64, server: &ServerHandle);
    fn message(&self, conn: u64, line: String, server: &ServerHandle);
    fn closed(&self, conn: u64);
}

struct Inner {
    conns: Mutex<HashMap<u64, Arc<Mutex<TcpStream>>>>,
    next_id: AtomicU64,
    stopping: AtomicBool,
}

#[derive(Clone)]
pub struct ServerHandle {
    inner: Arc<Inner>,
}

impl ServerHandle {
    /// Sends one line to a connection. `false` if it is gone.
    pub fn send(&self, conn: u64, line: &str) -> bool {
        let stream = self.inner.conns.lock().unwrap().get(&conn).cloned();
        let Some(stream) = stream else { return false };
        let mut s = stream.lock().unwrap();
        s.write_all(line.as_bytes())
            .and_then(|_| s.write_all(b"\n"))
            .and_then(|_| s.flush())
            .is_ok()
    }

    pub fn disconnect(&self, conn: u64) {
        if let Some(stream) = self.inner.conns.lock().unwrap().remove(&conn) {
            let _ = stream.lock().unwrap().shutdown(Shutdown::Both);
        }
    }

    pub fn connection_count(&self) -> usize {
        self.inner.conns.lock().unwrap().len()
    }
}

pub struct Server {
    handle: ServerHandle,
    dir: PathBuf,
    port: u16,
    token: String,
}

impl Server {
    /// Binds 127.0.0.1 on a free port, makes a fresh token, writes the discovery file and starts
    /// accepting. The previous session's file is replaced.
    pub fn start(dir: &Path, handler: Arc<dyn Handler>) -> io::Result<Server> {
        let listener = TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0)))?;
        let port = listener.local_addr()?.port();
        let token = discovery::new_token()?;
        discovery::write_endpoint(
            dir,
            &Endpoint {
                port,
                token: token.clone(),
                pid: std::process::id(),
            },
        )?;
        let handle = ServerHandle {
            inner: Arc::new(Inner {
                conns: Mutex::new(HashMap::new()),
                next_id: AtomicU64::new(1),
                stopping: AtomicBool::new(false),
            }),
        };
        let accept_handle = handle.clone();
        let accept_token = token.clone();
        thread::Builder::new()
            .name("cirku-mcp-accept".into())
            .spawn(move || {
                for stream in listener.incoming() {
                    if accept_handle.inner.stopping.load(Ordering::SeqCst) {
                        break;
                    }
                    let Ok(stream) = stream else { continue };
                    let handle = accept_handle.clone();
                    let handler = handler.clone();
                    let token = accept_token.clone();
                    let _ = thread::Builder::new()
                        .name("cirku-mcp-conn".into())
                        .spawn(move || serve_connection(stream, &token, handle, handler));
                }
            })?;
        Ok(Server {
            handle,
            dir: dir.to_path_buf(),
            port,
            token,
        })
    }

    pub fn handle(&self) -> ServerHandle {
        self.handle.clone()
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn token(&self) -> &str {
        &self.token
    }

    /// Removes the discovery file, drops every connection and stops accepting.
    pub fn shutdown(&self) {
        self.handle.inner.stopping.store(true, Ordering::SeqCst);
        discovery::remove_endpoint(&self.dir);
        let ids: Vec<u64> = self
            .handle
            .inner
            .conns
            .lock()
            .unwrap()
            .keys()
            .copied()
            .collect();
        for id in ids {
            self.handle.disconnect(id);
        }
        // Wake the accept loop so it sees the flag.
        let _ = TcpStream::connect(SocketAddr::from(([127, 0, 0, 1], self.port)));
    }
}

fn reject(stream: &mut TcpStream, why: &str) {
    let line = serde_json::json!({ "ok": false, "error": why }).to_string();
    let _ = stream.write_all(line.as_bytes());
    let _ = stream.write_all(b"\n");
    let _ = stream.shutdown(Shutdown::Both);
}

fn serve_connection(
    stream: TcpStream,
    token: &str,
    server: ServerHandle,
    handler: Arc<dyn Handler>,
) {
    let mut writer = match stream.try_clone() {
        Ok(w) => w,
        Err(_) => return,
    };
    let _ = stream.set_read_timeout(Some(HELLO_TIMEOUT));
    let mut reader = BufReader::new(stream);

    // 1. Hello with the token, or nothing.
    let hello = match read_limited_line(&mut reader, MAX_HELLO_BYTES) {
        Ok(Some(line)) => line,
        _ => {
            reject(&mut writer, "No hello received.");
            return;
        }
    };
    let presented = serde_json::from_str::<serde_json::Value>(&hello)
        .ok()
        .and_then(|v| v.get("token").and_then(|t| t.as_str()).map(str::to_string));
    match presented {
        Some(t) if discovery::tokens_match(&t, token) => {}
        _ => {
            reject(
                &mut writer,
                "Not authorised: missing or wrong session token.",
            );
            return;
        }
    }
    let ok = serde_json::json!({ "ok": true, "app": "cirku" }).to_string();
    if writer
        .write_all(ok.as_bytes())
        .and_then(|_| writer.write_all(b"\n"))
        .is_err()
    {
        return;
    }
    let _ = reader.get_ref().set_read_timeout(None);

    // 2. Register and relay.
    let conn = server.inner.next_id.fetch_add(1, Ordering::SeqCst);
    server
        .inner
        .conns
        .lock()
        .unwrap()
        .insert(conn, Arc::new(Mutex::new(writer)));
    handler.opened(conn, &server);
    while let Ok(Some(line)) = read_limited_line(&mut reader, MAX_LINE_BYTES) {
        if !line.trim().is_empty() {
            handler.message(conn, line, &server);
        }
    }
    server.disconnect(conn);
    handler.closed(conn);
}
