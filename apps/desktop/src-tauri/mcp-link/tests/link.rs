use cirku_mcp_link::bridge;
use cirku_mcp_link::discovery::{self, Endpoint};
use cirku_mcp_link::server::{Handler, Server, ServerHandle};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("cirku-mcp-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// stdin stand-in that stays open until the test drops the sender.
struct ChannelReader(Receiver<Vec<u8>>, Vec<u8>);
impl Read for ChannelReader {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if self.1.is_empty() {
            match self.0.recv() {
                Ok(bytes) => self.1 = bytes,
                Err(_) => return Ok(0),
            }
        }
        let n = buf.len().min(self.1.len());
        buf[..n].copy_from_slice(&self.1[..n]);
        self.1.drain(..n);
        Ok(n)
    }
}

#[derive(Clone, Default)]
struct Sink(Arc<Mutex<Vec<u8>>>);
impl Write for Sink {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
impl Sink {
    fn lines(&self) -> Vec<Value> {
        String::from_utf8_lossy(&self.0.lock().unwrap())
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }
    fn wait_for(&self, count: usize) -> Vec<Value> {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(5) {
            let lines = self.lines();
            if lines.len() >= count {
                return lines;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("expected {count} lines, got {:?}", self.lines());
    }
}

struct Client {
    tx: Sender<Vec<u8>>,
    sink: Sink,
    done: thread::JoinHandle<()>,
}
impl Client {
    fn start(dir: &PathBuf) -> Client {
        let (tx, rx) = channel();
        let sink = Sink::default();
        let (d, s) = (dir.clone(), sink.clone());
        let done = thread::spawn(move || {
            bridge::run(BufReader::new(ChannelReader(rx, vec![])), Box::new(s), &d).unwrap();
        });
        Client { tx, sink, done }
    }
    fn send(&self, v: Value) {
        self.tx.send(format!("{v}\n").into_bytes()).unwrap();
    }
    fn finish(self) {
        drop(self.tx);
        self.done.join().unwrap();
    }
}

/// Answers every request with `{echo: method}`, except method "hang" (never answered).
struct Echo {
    seen: Mutex<Vec<String>>,
}
impl Handler for Echo {
    fn opened(&self, _: u64, _: &ServerHandle) {}
    fn message(&self, conn: u64, line: String, server: &ServerHandle) {
        self.seen.lock().unwrap().push(line.clone());
        let v: Value = serde_json::from_str(&line).unwrap();
        let (Some(id), Some(m)) = (v.get("id"), v["method"].as_str()) else {
            return;
        };
        if m == "hang" {
            return;
        }
        if m == "slow" {
            // Like a compile: the answer comes after the bridge handshake timeout (3 s).
            let (server, reply) = (
                server.clone(),
                json!({ "jsonrpc": "2.0", "id": id, "result": { "echo": m } }),
            );
            thread::spawn(move || {
                thread::sleep(Duration::from_secs(4));
                server.send(conn, &reply.to_string());
            });
            return;
        }
        let reply = json!({ "jsonrpc": "2.0", "id": id, "result": { "echo": m } });
        server.send(conn, &reply.to_string());
    }
    fn closed(&self, _: u64) {}
}

fn init_request(id: u64, version: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": "initialize", "params": {
        "protocolVersion": version, "capabilities": {},
        "clientInfo": { "name": "Claude Code", "version": "1" } } })
}

#[test]
fn app_not_running_handshake_and_open_cirku_first() {
    let dir = temp_dir("down");
    let c = Client::start(&dir);
    c.send(init_request(1, "2025-06-18"));
    c.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
    c.send(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }));
    c.send(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
        "params": { "name": "compile", "arguments": {} } }));
    c.send(json!({ "jsonrpc": "2.0", "id": 4, "method": "ping" }));
    let out = c.sink.wait_for(4);
    assert_eq!(out[0]["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(out[0]["result"]["serverInfo"]["name"], "cirku");
    assert!(out[0]["result"]["capabilities"]["tools"].is_object());
    let tools = out[1]["result"]["tools"].as_array().unwrap();
    let names: Vec<&str> = tools.iter().filter_map(|t| t["name"].as_str()).collect();
    assert!(
        names.contains(&"cirku_status"),
        "status tool offered while Cirku is closed"
    );
    assert!(
        names.contains(&"get_project") && names.contains(&"compile"),
        "full list while closed"
    );
    assert_eq!(out[2]["result"]["isError"], true);
    assert!(out[2]["result"]["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("Open the Cirku app"));
    assert_eq!(out[3]["result"], json!({}));
    c.finish();
}

#[test]
fn unknown_version_falls_back_to_newest_legacy_and_discover_works() {
    let dir = temp_dir("versions");
    let c = Client::start(&dir);
    c.send(init_request(1, "1999-01-01"));
    c.send(
        json!({ "jsonrpc": "2.0", "id": 2, "method": "server/discover",
        "params": { "_meta": { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }),
    );
    c.send(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list",
        "params": { "_meta": { "io.modelcontextprotocol/protocolVersion": "1900-01-01" } } }));
    let out = c.sink.wait_for(3);
    assert_eq!(out[0]["result"]["protocolVersion"], "2025-11-25");
    assert_eq!(out[1]["result"]["resultType"], "complete");
    assert!(
        out[1]["result"]["supportedVersions"]
            .as_array()
            .unwrap()
            .len()
            >= 2
    );
    assert_eq!(out[2]["error"]["code"], -32022);
    assert_eq!(out[2]["error"]["data"]["requested"], "1900-01-01");
    c.finish();
}

#[test]
fn framing_errors_and_split_input() {
    let dir = temp_dir("framing");
    let c = Client::start(&dir);
    c.tx.send(b"{not json\n".to_vec()).unwrap();
    c.tx.send(b"[{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}]\n".to_vec())
        .unwrap();
    // One message split over three writes, with CRLF and a blank line.
    c.tx.send(b"{\"jsonrpc\":\"2.0\",\"id\"".to_vec()).unwrap();
    c.tx.send(b":7,\"method\":".to_vec()).unwrap();
    c.tx.send(b"\"ping\"}\r\n\n".to_vec()).unwrap();
    let out = c.sink.wait_for(3);
    assert_eq!(out[0]["error"]["code"], -32700);
    assert_eq!(out[1]["error"]["code"], -32600);
    assert_eq!(out[2]["id"], 7);
    c.finish();
}

#[test]
fn server_refuses_missing_and_wrong_token() {
    let dir = temp_dir("token");
    let server = Server::start(
        &dir,
        Arc::new(Echo {
            seen: Mutex::new(vec![]),
        }),
    )
    .unwrap();
    let port = server.port();
    for hello in [
        "{\"hello\":\"x\"}\n".to_string(),
        "{\"token\":\"wrong\"}\n".to_string(),
        format!("{{\"token\":\"{}x\"}}\n", server.token()),
        "not json\n".to_string(),
    ] {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.write_all(hello.as_bytes()).unwrap();
        let mut line = String::new();
        BufReader::new(s.try_clone().unwrap())
            .read_line(&mut line)
            .unwrap();
        let v: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(v["ok"], false, "{hello}");
        assert_eq!(server.handle().connection_count(), 0);
    }
    // A message sent without hello is read as the hello and refused too.
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.write_all(b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}\n")
        .unwrap();
    let mut line = String::new();
    BufReader::new(s).read_line(&mut line).unwrap();
    assert!(line.contains("Not authorised"));
    server.shutdown();
}

#[test]
fn good_token_is_accepted_and_discovery_file_is_removed_on_shutdown() {
    let dir = temp_dir("good");
    let server = Server::start(
        &dir,
        Arc::new(Echo {
            seen: Mutex::new(vec![]),
        }),
    )
    .unwrap();
    let ep = discovery::read_endpoint(&dir).unwrap();
    assert_eq!(ep.port, server.port());
    assert_eq!(ep.token.len(), 64);
    let mut s = TcpStream::connect(("127.0.0.1", ep.port)).unwrap();
    s.write_all(format!("{{\"token\":\"{}\"}}\n", ep.token).as_bytes())
        .unwrap();
    let mut r = BufReader::new(s.try_clone().unwrap());
    let mut line = String::new();
    r.read_line(&mut line).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&line).unwrap()["ok"], true);
    s.write_all(b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"hello\"}\n")
        .unwrap();
    line.clear();
    r.read_line(&mut line).unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&line).unwrap()["result"]["echo"],
        "hello"
    );
    server.shutdown();
    assert!(discovery::read_endpoint(&dir).is_none());
}

#[test]
fn bridge_with_wrong_token_in_file_acts_as_app_not_running() {
    let dir = temp_dir("badfile");
    let server = Server::start(
        &dir,
        Arc::new(Echo {
            seen: Mutex::new(vec![]),
        }),
    )
    .unwrap();
    discovery::write_endpoint(
        &dir,
        &Endpoint {
            port: server.port(),
            token: "0".repeat(64),
            pid: 1,
        },
    )
    .unwrap();
    let c = Client::start(&dir);
    c.send(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": { "name": "get_project", "arguments": {} } }));
    let out = c.sink.wait_for(1);
    assert_eq!(out[0]["result"]["isError"], true);
    assert_eq!(server.handle().connection_count(), 0);
    c.finish();
    server.shutdown();
}

#[test]
fn bridge_relays_both_ways_replays_initialize_and_fails_pending_when_app_quits() {
    let dir = temp_dir("relay");
    let echo = Arc::new(Echo {
        seen: Mutex::new(vec![]),
    });
    let c = Client::start(&dir);

    // Client initialises while the app is down...
    c.send(init_request(1, "2025-11-25"));
    c.sink.wait_for(1);

    // ...then the app starts: the next call goes through, and the app learned the client first.
    let server = Server::start(&dir, echo.clone()).unwrap();
    c.send(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }));
    c.send(json!({ "jsonrpc": "2.0", "id": "abc", "method": "hang" }));
    let out = c.sink.wait_for(2);
    assert_eq!(out[1]["result"]["echo"], "tools/list");
    let seen = echo.seen.lock().unwrap().clone();
    assert!(
        seen[0].contains("\"initialize\"") && seen[0].contains("Claude Code"),
        "{seen:?}"
    );
    assert!(seen[1].contains("notifications/initialized"));
    // The replayed initialize's answer is not passed to the client.
    assert_eq!(c.sink.lines().len(), 2);

    // The app quits with a call in flight: the client gets an error for it, not silence.
    server.shutdown();
    let out = c.sink.wait_for(3);
    assert_eq!(out[2]["id"], "abc");
    assert_eq!(out[2]["error"]["code"], -32603);

    // Quit app: back to "Open Cirku first".
    c.send(json!({ "jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": { "name": "x" } }));
    let out = c.sink.wait_for(4);
    assert_eq!(out[3]["result"]["isError"], true);
    c.finish();
}

#[test]
fn bridge_waits_for_a_slow_answer_instead_of_dropping_the_link() {
    let dir = temp_dir("slow");
    let echo = Arc::new(Echo {
        seen: Mutex::new(vec![]),
    });
    let server = Server::start(&dir, echo).unwrap();
    let c = Client::start(&dir);
    c.send(init_request(1, "2025-11-25"));
    c.sink.wait_for(1);
    c.send(json!({ "jsonrpc": "2.0", "id": 2, "method": "slow" }));
    let start = Instant::now();
    while c.sink.lines().len() < 2 && start.elapsed() < Duration::from_secs(10) {
        thread::sleep(Duration::from_millis(20));
    }
    let out = c.sink.lines();
    assert_eq!(out.len(), 2, "{out:?}");
    assert_eq!(out[1]["result"]["echo"], "slow", "{out:?}");
    server.shutdown();
    c.finish();
}
