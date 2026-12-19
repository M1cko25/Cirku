//! `cirku mcp`: MCP over stdio (one JSON message per line) relayed to the running Cirku app.
//!
//! When the app is not running (or has no token file) the bridge still completes the handshake and
//! answers `tools/list` with the full tool list (`tools.json`, generated from the app's own list),
//! and every `tools/call` with "Open Cirku first", so the AI app can tell the user what to do. The
//! list must not depend on the app being up: Claude Desktop asks for it once at start-up. As soon as the app is up, the next message
//! goes through; the bridge replays the client's `initialize` so the app knows who is calling.
//! Nothing is written to stdout except MCP messages (logs go to stderr).

use crate::discovery;
use crate::{read_limited_line, LEGACY_VERSIONS, MAX_LINE_BYTES, SUPPORTED_VERSIONS};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{self, BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

pub const NOT_RUNNING: &str =
    "Cirku isn't running. Open the Cirku app and a project first, then try again.";
const BRIDGE_INIT_ID: &str = "cirku-bridge-init";
const META_VERSION: &str = "io.modelcontextprotocol/protocolVersion";
const META_SERVER: &str = "io.modelcontextprotocol/serverInfo";
/// The app's MCP tool list, written by `packages/project-api/src/mcpTools.test.ts`.
const TOOLS_JSON: &str = include_str!("../tools.json");
const STATUS_TOOL: &str = "cirku_status";

fn offline_tools() -> Value {
    serde_json::from_str(TOOLS_JSON).unwrap_or_else(|_| json!([]))
}

type Out = Arc<Mutex<Box<dyn Write + Send>>>;
type Pending = Arc<Mutex<HashSet<String>>>;

struct Link {
    stream: TcpStream,
    alive: Arc<AtomicBool>,
}

/// Entry point of `cirku mcp` and of the `cirku-mcp` dev binary. Returns the exit code.
pub fn run_stdio() -> i32 {
    let dir = discovery::default_dir();
    let stdin = io::stdin();
    match run(stdin.lock(), Box::new(io::stdout()), &dir) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("cirku mcp: {e}");
            1
        }
    }
}

/// Runs until `input` ends. `dir` is where the app's discovery file is.
pub fn run<R: BufRead>(mut input: R, output: Box<dyn Write + Send>, dir: &Path) -> io::Result<()> {
    let mut bridge = Bridge {
        out: Arc::new(Mutex::new(output)),
        dir: dir.to_path_buf(),
        link: None,
        pending: Arc::new(Mutex::new(HashSet::new())),
        init_params: None,
    };
    while let Some(line) = read_limited_line(&mut input, MAX_LINE_BYTES)? {
        if !line.trim().is_empty() {
            bridge.handle(&line);
        }
    }
    Ok(())
}

struct Bridge {
    out: Out,
    dir: PathBuf,
    link: Option<Link>,
    pending: Pending,
    init_params: Option<Value>,
}

fn write_out(out: &Out, value: &Value) {
    let mut o = out.lock().unwrap();
    let _ = o
        .write_all(value.to_string().as_bytes())
        .and_then(|_| o.write_all(b"\n"))
        .and_then(|_| o.flush());
}

fn error_reply(id: &Value, code: i64, message: &str, data: Option<Value>) -> Value {
    let mut error = json!({ "code": code, "message": message });
    if let Some(d) = data {
        error["data"] = d;
    }
    json!({ "jsonrpc": "2.0", "id": id, "error": error })
}

impl Bridge {
    fn handle(&mut self, line: &str) {
        let msg: Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => {
                write_out(
                    &self.out,
                    &error_reply(&Value::Null, -32700, "Parse error", None),
                );
                return;
            }
        };
        if msg.is_array() {
            write_out(
                &self.out,
                &error_reply(&Value::Null, -32600, "Batches are not supported", None),
            );
            return;
        }
        let Some(method) = msg
            .get("method")
            .and_then(Value::as_str)
            .map(str::to_string)
        else {
            return; // a response from the client: this server never sends requests
        };
        let id = msg.get("id").cloned();

        let link_ok = self.ensure_link();
        if method == "initialize" {
            self.init_params = msg.get("params").cloned();
        }
        if link_ok {
            if let Some(id) = &id {
                self.pending.lock().unwrap().insert(id.to_string());
            }
            let link = self.link.as_mut().unwrap();
            let sent = link
                .stream
                .write_all(line.as_bytes())
                .and_then(|_| link.stream.write_all(b"\n"))
                .and_then(|_| link.stream.flush());
            if sent.is_ok() {
                return;
            }
            link.alive.store(false, Ordering::SeqCst);
            self.link = None;
            if let Some(id) = &id {
                self.pending.lock().unwrap().remove(&id.to_string());
            }
        }
        if let Some(id) = id {
            write_out(&self.out, &local_reply(&method, msg.get("params"), &id));
        }
    }

    fn ensure_link(&mut self) -> bool {
        if let Some(l) = &self.link {
            if l.alive.load(Ordering::SeqCst) {
                return true;
            }
            self.link = None;
        }
        self.link = self.connect();
        self.link.is_some()
    }

    fn connect(&self) -> Option<Link> {
        let endpoint = discovery::read_endpoint(&self.dir)?;
        let addr = SocketAddr::from(([127, 0, 0, 1], endpoint.port));
        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(2)).ok()?;
        stream.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
        let hello = json!({ "hello": "cirku-mcp", "token": endpoint.token }).to_string();
        stream.write_all(hello.as_bytes()).ok()?;
        stream.write_all(b"\n").ok()?;
        let mut reader = BufReader::new(stream.try_clone().ok()?);
        let reply = read_limited_line(&mut reader, 4096).ok()??;
        let ok = serde_json::from_str::<Value>(&reply)
            .ok()
            .and_then(|v| v.get("ok").and_then(Value::as_bool))
            .unwrap_or(false);
        if !ok {
            return None;
        }
        // Clear the handshake timeout on the clone the relay reads from too: on Windows the
        // clone keeps its own timeout, and any answer slower than 3 s (a compile) dropped the link.
        stream.set_read_timeout(None).ok()?;
        reader.get_ref().set_read_timeout(None).ok()?;

        // Tell the app who the client is, if the client already initialised against the fallback.
        if let Some(params) = &self.init_params {
            let init = json!({
                "jsonrpc": "2.0", "id": BRIDGE_INIT_ID, "method": "initialize", "params": params
            });
            let note = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
            let mut s = &stream;
            for m in [init, note] {
                s.write_all(m.to_string().as_bytes()).ok()?;
                s.write_all(b"\n").ok()?;
            }
        }

        let alive = Arc::new(AtomicBool::new(true));
        let (out, pending, flag) = (self.out.clone(), self.pending.clone(), alive.clone());
        thread::Builder::new()
            .name("cirku-mcp-relay".into())
            .spawn(move || {
                while let Ok(Some(line)) = read_limited_line(&mut reader, MAX_LINE_BYTES) {
                    let parsed: Option<Value> = serde_json::from_str(&line).ok();
                    if let Some(v) = &parsed {
                        if v.get("id").and_then(Value::as_str) == Some(BRIDGE_INIT_ID) {
                            continue;
                        }
                        let is_reply = v.get("result").is_some() || v.get("error").is_some();
                        if let (true, Some(id)) = (is_reply, v.get("id")) {
                            pending.lock().unwrap().remove(&id.to_string());
                        }
                    }
                    let mut o = out.lock().unwrap();
                    let _ = o
                        .write_all(line.as_bytes())
                        .and_then(|_| o.write_all(b"\n"))
                        .and_then(|_| o.flush());
                }
                flag.store(false, Ordering::SeqCst);
                let ids: Vec<String> = pending.lock().unwrap().drain().collect();
                for id in ids {
                    if let Ok(id) = serde_json::from_str::<Value>(&id) {
                        write_out(
                            &out,
                            &error_reply(
                                &id,
                                -32603,
                                "Cirku closed the connection. Open Cirku and try again.",
                                None,
                            ),
                        );
                    }
                }
            })
            .ok()?;
        Some(Link { stream, alive })
    }
}

fn server_info() -> Value {
    json!({ "name": "cirku", "title": "Cirku", "version": env!("CARGO_PKG_VERSION") })
}

fn requested_modern_version(params: Option<&Value>) -> Option<String> {
    params?
        .get("_meta")?
        .get(META_VERSION)?
        .as_str()
        .map(str::to_string)
}

/// What the bridge answers itself while the app is not reachable.
fn local_reply(method: &str, params: Option<&Value>, id: &Value) -> Value {
    let modern = requested_modern_version(params);
    if let Some(v) = &modern {
        if !SUPPORTED_VERSIONS.contains(&v.as_str()) {
            return error_reply(
                id,
                -32022,
                "Unsupported protocol version",
                Some(json!({ "supported": SUPPORTED_VERSIONS, "requested": v })),
            );
        }
    }
    let mut result = match method {
        "initialize" => {
            let asked = params
                .and_then(|p| p.get("protocolVersion"))
                .and_then(Value::as_str)
                .unwrap_or("");
            let version = if LEGACY_VERSIONS.contains(&asked) {
                asked
            } else {
                LEGACY_VERSIONS[0]
            };
            json!({
                "protocolVersion": version,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": server_info(),
                "instructions": NOT_RUNNING,
            })
        }
        "server/discover" => json!({
            "supportedVersions": SUPPORTED_VERSIONS,
            "capabilities": { "tools": {} },
            "instructions": NOT_RUNNING,
        }),
        "ping" => json!({}),
        "tools/list" => json!({ "tools": offline_tools() }),
        "tools/call" => {
            // Asking for the status is not a failure: it answers the question.
            let status =
                params.and_then(|p| p.get("name")).and_then(Value::as_str) == Some(STATUS_TOOL);
            json!({
                "content": [{ "type": "text", "text": NOT_RUNNING }],
                "isError": !status,
            })
        }
        _ => return error_reply(id, -32601, "Method not found", None),
    };
    if modern.is_some() {
        result["resultType"] = json!("complete");
        result["_meta"] = json!({ META_SERVER: server_info() });
    }
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}
