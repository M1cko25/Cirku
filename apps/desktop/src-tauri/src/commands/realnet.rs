//! Real-internet bridge (Phase 8, steps 8.1–8.3 and 8.6, ADR-077). Simulated boards' HTTP(S) and
//! MQTT calls that the project routes to the real internet are made here, from the user's own PC:
//! nothing goes through a Cirku server. TLS is done here on the sim's behalf (the ESP32 HAL has
//! none), `localhost` and LAN hosts work, and `{{NAME}}` secrets are filled in from the OS
//! keychain just before a call leaves, so their values never reach the webview or the project file.

use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

pub const MQTT_EVENT: &str = "cirku://realnet-mqtt";
const KEYRING_SERVICE: &str = "io.github.m1cko25.cirku";
/// Response bodies beyond this are cut (a board could never hold more anyway).
const MAX_BODY_BYTES: u64 = 1024 * 1024;
const MAX_TIMEOUT_MS: u64 = 60_000;

// ------------------------------------------------------------------ secrets

/// Keychain entry of a project's secret (8.6). The project id is a UUID and `name` matches
/// `[A-Z][A-Z0-9_]*`, so the entry name is always a safe keychain key.
fn secret_entry_name(project_id: &str, name: &str) -> Result<String, String> {
    let id_ok = !project_id.is_empty()
        && project_id.len() <= 64
        && project_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-');
    let name_ok = !name.is_empty()
        && name.len() <= 64
        && name.starts_with(|c: char| c.is_ascii_uppercase())
        && name
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_');
    if id_ok && name_ok {
        Ok(format!("realnet.{project_id}.{name}"))
    } else {
        Err("Invalid secret name".into())
    }
}

fn keychain_secret(project_id: &str, name: &str) -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &secret_entry_name(project_id, name)?)
        .map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn placeholder_re() -> Regex {
    Regex::new(r"\{\{([A-Z][A-Z0-9_]{0,63})\}\}").expect("valid regex")
}

/// Replaces every `{{NAME}}` in `text` with `lookup(NAME)`. An unset secret is an error the
/// firmware sees, so a friend who opened a shared project knows to fill in their own value.
pub fn fill_secrets(
    text: &str,
    lookup: &dyn Fn(&str) -> Result<Option<String>, String>,
) -> Result<String, String> {
    let re = placeholder_re();
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for cap in re.captures_iter(text) {
        let whole = cap.get(0).expect("match");
        let name = &cap[1];
        let value =
            lookup(name)?.ok_or_else(|| format!("secret_missing: {{{{{name}}}}} is not set"))?;
        out.push_str(&text[last..whole.start()]);
        out.push_str(&value);
        last = whole.end();
    }
    out.push_str(&text[last..]);
    Ok(out)
}

#[tauri::command]
pub fn realnet_secret_status(project_id: String, names: Vec<String>) -> Result<Vec<bool>, String> {
    names
        .iter()
        .map(|n| Ok(keychain_secret(&project_id, n)?.is_some_and(|v| !v.is_empty())))
        .collect()
}

#[tauri::command]
pub fn realnet_secret_set(project_id: String, name: String, value: String) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &secret_entry_name(&project_id, &name)?)
        .map_err(|e| e.to_string())?;
    if value.is_empty() {
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        };
    }
    entry.set_password(&value).map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ HTTP

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequest {
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}

/// Mirrors `RealHttpResult` in `@cirku/emulators`.
#[derive(Serialize, Debug, PartialEq)]
#[serde(untagged, rename_all_fields = "camelCase")]
pub enum HttpResult {
    Ok {
        ok: bool,
        status: u16,
        headers: HashMap<String, String>,
        body: String,
        elapsed_ms: u64,
    },
    Err {
        ok: bool,
        error: String,
        elapsed_ms: u64,
    },
}

fn http_err(error: impl Into<String>, start: Instant) -> HttpResult {
    HttpResult::Err {
        ok: false,
        error: error.into(),
        elapsed_ms: start.elapsed().as_millis() as u64,
    }
}

/// Short reason the firmware sees for a failed call (8.5): `dns`, `refused`, `timeout`, `tls`.
fn transport_reason(t: &ureq::Transport) -> String {
    let text = t.to_string().to_lowercase();
    if text.contains("timed out") || text.contains("timeout") {
        return "timeout".into();
    }
    if text.contains("certificate") || text.contains("tls") || text.contains("handshake") {
        return format!("tls: {}", t.message().unwrap_or("handshake failed"));
    }
    match t.kind() {
        ureq::ErrorKind::Dns => "dns: host not found".into(),
        ureq::ErrorKind::ConnectionFailed => "refused".into(),
        ureq::ErrorKind::InvalidUrl | ureq::ErrorKind::UnknownScheme => "bad_url".into(),
        ureq::ErrorKind::TooManyRedirects => "too_many_redirects".into(),
        _ => format!("network: {}", t.message().unwrap_or("error")),
    }
}

fn read_response(resp: ureq::Response, start: Instant) -> HttpResult {
    let status = resp.status();
    let mut headers = HashMap::new();
    for name in resp.headers_names() {
        if let Some(v) = resp.header(&name) {
            headers.insert(name, v.to_string());
        }
    }
    let mut bytes = Vec::new();
    if let Err(e) = resp
        .into_reader()
        .take(MAX_BODY_BYTES)
        .read_to_end(&mut bytes)
    {
        return http_err(format!("network: {e}"), start);
    }
    HttpResult::Ok {
        ok: true,
        status,
        headers,
        body: String::from_utf8_lossy(&bytes).into_owned(),
        elapsed_ms: start.elapsed().as_millis() as u64,
    }
}

/// One real HTTP(S) call with secrets filled in. Any status (including 4xx/5xx) is a response.
pub fn http_call(
    req: &HttpRequest,
    lookup: &dyn Fn(&str) -> Result<Option<String>, String>,
) -> HttpResult {
    let start = Instant::now();
    let fill = |s: &str| fill_secrets(s, lookup);
    let url = match fill(&req.url) {
        Ok(u) => u,
        Err(e) => return http_err(e, start),
    };
    let body = match fill(&req.body) {
        Ok(b) => b,
        Err(e) => return http_err(e, start),
    };
    let timeout = Duration::from_millis(req.timeout_ms.unwrap_or(5000).clamp(100, MAX_TIMEOUT_MS));
    let agent = ureq::AgentBuilder::new()
        .timeout(timeout)
        .redirects(5)
        .user_agent("Cirku-sim/1 (ESP32 HTTPClient)")
        .build();
    let method = req.method.to_uppercase();
    let mut call = agent.request(&method, &url);
    for (k, v) in &req.headers {
        match fill(v) {
            Ok(v) => call = call.set(k, &v),
            Err(e) => return http_err(e, start),
        }
    }
    let result = if body.is_empty() && matches!(method.as_str(), "GET" | "HEAD" | "DELETE") {
        call.call()
    } else {
        call.send_string(&body)
    };
    match result {
        Ok(resp) | Err(ureq::Error::Status(_, resp)) => read_response(resp, start),
        Err(ureq::Error::Transport(t)) => http_err(transport_reason(&t), start),
    }
}

#[tauri::command]
pub async fn realnet_http(project_id: String, req: HttpRequest) -> Result<HttpResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        http_call(&req, &|name| keychain_secret(&project_id, name))
    })
    .await
    .map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ MQTT

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MqttWill {
    pub topic: String,
    pub payload: Vec<u8>,
    pub qos: u8,
    pub retain: bool,
}

/// Mirrors `RealMqttOptions` in `@cirku/emulators`.
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MqttOpen {
    pub host: String,
    pub port: u16,
    pub tls: bool,
    pub client_id: String,
    pub keep_alive_s: u64,
    pub clean_session: bool,
    pub username: Option<String>,
    pub password: Option<String>,
    pub will: Option<MqttWill>,
}

struct MqttSession {
    client: rumqttc::Client,
    closing: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct RealNetState {
    mqtt: Mutex<HashMap<u32, MqttSession>>,
}

fn qos(q: u8) -> rumqttc::QoS {
    if q >= 1 {
        rumqttc::QoS::AtLeastOnce
    } else {
        rumqttc::QoS::AtMostOnce
    }
}

fn emit_mqtt(app: &AppHandle, session_id: u32, kind: &str, data: Value) {
    let _ = app.emit(
        MQTT_EVENT,
        json!({ "sessionId": session_id, "kind": kind, "data": data }),
    );
}

fn mqtt_options(
    opts: &MqttOpen,
    lookup: &dyn Fn(&str) -> Result<Option<String>, String>,
) -> Result<rumqttc::MqttOptions, String> {
    let client_id = if opts.client_id.is_empty() {
        "cirku-sim".to_string()
    } else {
        opts.client_id.clone()
    };
    let mut o = rumqttc::MqttOptions::new(client_id, opts.host.clone(), opts.port);
    o.set_keep_alive(Duration::from_secs(opts.keep_alive_s.clamp(5, 3600)));
    o.set_clean_session(opts.clean_session);
    if let Some(user) = &opts.username {
        let pass = opts.password.as_deref().unwrap_or("");
        o.set_credentials(fill_secrets(user, lookup)?, fill_secrets(pass, lookup)?);
    }
    if let Some(w) = &opts.will {
        o.set_last_will(rumqttc::LastWill::new(
            w.topic.clone(),
            w.payload.clone(),
            qos(w.qos),
            w.retain,
        ));
    }
    if opts.tls {
        o.set_transport(rumqttc::Transport::tls_with_config(
            rumqttc::TlsConfiguration::Native,
        ));
    }
    Ok(o)
}

/// Opens a session to a real broker. Events arrive on `cirku://realnet-mqtt`:
/// `connect`, `connectFailed {rc, reason}`, `message {topic, payload, qos, retain}`, `closed {reason}`.
#[tauri::command]
pub fn realnet_mqtt_open(
    app: AppHandle,
    state: State<'_, RealNetState>,
    session_id: u32,
    project_id: String,
    opts: MqttOpen,
) -> Result<(), String> {
    let options = match mqtt_options(&opts, &|n| keychain_secret(&project_id, n)) {
        Ok(o) => o,
        Err(reason) => {
            emit_mqtt(
                &app,
                session_id,
                "connectFailed",
                json!({ "rc": -1, "reason": reason }),
            );
            return Ok(());
        }
    };
    let (client, mut connection) = rumqttc::Client::new(options, 64);
    let closing = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.mqtt.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(old) = map.remove(&session_id) {
            old.closing.store(true, Ordering::Relaxed);
            let _ = old.client.disconnect();
        }
        map.insert(
            session_id,
            MqttSession {
                client,
                closing: closing.clone(),
            },
        );
    }
    std::thread::spawn(move || {
        run_mqtt(&mut connection, &closing, &|kind, data| {
            emit_mqtt(&app, session_id, kind, data)
        });
        if let Some(state) = tauri::Manager::try_state::<RealNetState>(&app) {
            let mut map = state.mqtt.lock().unwrap_or_else(|e| e.into_inner());
            if map
                .get(&session_id)
                .is_some_and(|s| Arc::ptr_eq(&s.closing, &closing))
            {
                map.remove(&session_id);
            }
        }
    });
    Ok(())
}

/// Reads a session's events until it ends; `emit(kind, data)` reports them (see `realnet_mqtt_open`).
fn run_mqtt(
    connection: &mut rumqttc::Connection,
    closing: &AtomicBool,
    emit: &dyn Fn(&str, Value),
) {
    use rumqttc::{ConnectReturnCode, Event, Packet};
    let mut connected = false;
    for notification in connection.iter() {
        if closing.load(Ordering::Relaxed) {
            break;
        }
        match notification {
            Ok(Event::Incoming(Packet::ConnAck(ack))) => {
                if ack.code == ConnectReturnCode::Success {
                    connected = true;
                    emit("connect", Value::Null);
                } else {
                    let rc = ack.code as u8;
                    emit(
                        "connectFailed",
                        json!({ "rc": rc, "reason": format!("{:?}", ack.code) }),
                    );
                    break;
                }
            }
            Ok(Event::Incoming(Packet::Publish(p))) => emit(
                "message",
                json!({
                    "topic": p.topic,
                    "payload": p.payload.to_vec(),
                    "qos": p.qos as u8,
                    "retain": p.retain,
                }),
            ),
            Ok(Event::Incoming(Packet::Disconnect)) => {
                emit("closed", json!({ "reason": "broker closed" }));
                break;
            }
            Ok(_) => {}
            Err(e) => {
                if closing.load(Ordering::Relaxed) {
                    break;
                }
                let reason = mqtt_reason(&e.to_string());
                if connected {
                    emit("closed", json!({ "reason": reason }));
                } else {
                    emit("connectFailed", json!({ "rc": -1, "reason": reason }));
                }
                break;
            }
        }
    }
}

/// Same short reasons as HTTP, from a rumqttc connection error.
fn mqtt_reason(text: &str) -> String {
    let t = text.to_lowercase();
    if t.contains("dns") || t.contains("lookup") || t.contains("resolve") || t.contains("not known")
    {
        "dns: host not found".into()
    } else if t.contains("refused") {
        "refused".into()
    } else if t.contains("timed out") || t.contains("timeout") {
        "timeout".into()
    } else if t.contains("tls") || t.contains("certificate") || t.contains("handshake") {
        format!("tls: {text}")
    } else {
        format!("network: {text}")
    }
}

fn with_client(
    state: &RealNetState,
    session_id: u32,
    f: impl FnOnce(&rumqttc::Client) -> Result<(), rumqttc::ClientError>,
) -> Result<(), String> {
    let map = state.mqtt.lock().unwrap_or_else(|e| e.into_inner());
    let session = map.get(&session_id).ok_or("No such MQTT session")?;
    f(&session.client).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn realnet_mqtt_publish(
    state: State<'_, RealNetState>,
    session_id: u32,
    topic: String,
    payload: Vec<u8>,
    qos: u8,
    retain: bool,
) -> Result<(), String> {
    with_client(&state, session_id, |c| {
        c.try_publish(topic, self::qos(qos), retain, payload)
    })
}

#[tauri::command]
pub fn realnet_mqtt_subscribe(
    state: State<'_, RealNetState>,
    session_id: u32,
    filter: String,
    qos: u8,
) -> Result<(), String> {
    with_client(&state, session_id, |c| {
        c.try_subscribe(filter, self::qos(qos))
    })
}

#[tauri::command]
pub fn realnet_mqtt_unsubscribe(
    state: State<'_, RealNetState>,
    session_id: u32,
    filter: String,
) -> Result<(), String> {
    with_client(&state, session_id, |c| c.try_unsubscribe(filter))
}

#[tauri::command]
pub fn realnet_mqtt_close(state: State<'_, RealNetState>, session_id: u32) {
    let session = state
        .mqtt
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&session_id);
    if let Some(s) = session {
        s.closing.store(true, Ordering::Relaxed);
        let _ = s.client.try_disconnect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    fn secrets(name: &str) -> Result<Option<String>, String> {
        Ok(match name {
            "API_KEY" => Some("s3cret".into()),
            _ => None,
        })
    }

    #[test]
    fn fills_secrets_and_reports_missing_ones() {
        assert_eq!(
            fill_secrets("Bearer {{API_KEY}}!", &secrets).unwrap(),
            "Bearer s3cret!"
        );
        assert_eq!(
            fill_secrets("no {{lower}} here", &secrets).unwrap(),
            "no {{lower}} here"
        );
        let err = fill_secrets("{{OTHER}}", &secrets).unwrap_err();
        assert!(err.starts_with("secret_missing"), "{err}");
    }

    #[test]
    fn secret_entry_names_are_safe() {
        assert_eq!(
            secret_entry_name("8f1e-22", "API_KEY").unwrap(),
            "realnet.8f1e-22.API_KEY"
        );
        assert!(secret_entry_name("../x", "API_KEY").is_err());
        assert!(secret_entry_name("abc", "api").is_err());
    }

    /// A one-shot HTTP server on localhost (8.3): returns the request line and headers it saw.
    fn serve_once(status: &str, body: &str) -> (u16, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let reply = format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut head = String::new();
            let mut len = 0usize;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if let Some(v) = line.to_lowercase().strip_prefix("content-length:") {
                    len = v.trim().parse().unwrap();
                }
                if line == "\r\n" {
                    break;
                }
                head.push_str(&line);
            }
            let mut body = vec![0u8; len];
            reader.read_exact(&mut body).unwrap();
            head.push_str(&String::from_utf8_lossy(&body));
            stream.write_all(reply.as_bytes()).unwrap();
            head
        });
        (port, handle)
    }

    #[test]
    fn posts_to_a_localhost_server_with_secrets_filled_in() {
        let (port, server) = serve_once("201 Created", r#"{"pump":"on"}"#);
        let req = HttpRequest {
            method: "post".into(),
            url: format!("http://localhost:{port}/api/plant"),
            headers: HashMap::from([("Authorization".into(), "Bearer {{API_KEY}}".into())]),
            body: r#"{"soil":41}"#.into(),
            timeout_ms: Some(3000),
        };
        let result = http_call(&req, &secrets);
        let seen = server.join().unwrap();
        assert!(seen.starts_with("POST /api/plant HTTP/1.1"), "{seen}");
        assert!(
            seen.to_lowercase().contains("authorization: bearer s3cret"),
            "{seen}"
        );
        assert!(seen.ends_with(r#"{"soil":41}"#), "{seen}");
        match result {
            HttpResult::Ok {
                status,
                body,
                headers,
                ..
            } => {
                assert_eq!(status, 201);
                assert_eq!(body, r#"{"pump":"on"}"#);
                assert_eq!(
                    headers.get("content-type").map(String::as_str),
                    Some("application/json")
                );
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn error_statuses_are_responses_not_failures() {
        let (port, server) = serve_once("404 Not Found", "{}");
        let req = HttpRequest {
            method: "GET".into(),
            url: format!("http://127.0.0.1:{port}/nope"),
            headers: HashMap::new(),
            body: String::new(),
            timeout_ms: None,
        };
        let result = http_call(&req, &secrets);
        server.join().unwrap();
        assert!(
            matches!(result, HttpResult::Ok { status: 404, .. }),
            "{result:?}"
        );
    }

    #[test]
    fn a_closed_port_is_refused() {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let req = HttpRequest {
            method: "GET".into(),
            url: format!("http://127.0.0.1:{port}/"),
            headers: HashMap::new(),
            body: String::new(),
            timeout_ms: Some(2000),
        };
        match http_call(&req, &secrets) {
            HttpResult::Err { ok, error, .. } => {
                assert!(!ok);
                assert_eq!(error, "refused");
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_missing_secret_stops_the_call_before_it_leaves() {
        let req = HttpRequest {
            method: "GET".into(),
            url: "http://127.0.0.1:9/?k={{NOPE}}".into(),
            headers: HashMap::new(),
            body: String::new(),
            timeout_ms: None,
        };
        assert!(
            matches!(http_call(&req, &secrets), HttpResult::Err { error, .. } if error.starts_with("secret_missing"))
        );
    }

    #[test]
    fn mqtt_to_a_closed_port_fails_to_connect() {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let opts = MqttOpen {
            host: "127.0.0.1".into(),
            port,
            tls: false,
            client_id: "t".into(),
            keep_alive_s: 15,
            clean_session: true,
            username: None,
            password: None,
            will: None,
        };
        let (_client, mut conn) = rumqttc::Client::new(mqtt_options(&opts, &secrets).unwrap(), 8);
        let events = Mutex::new(Vec::new());
        run_mqtt(&mut conn, &AtomicBool::new(false), &|kind, data| {
            events.lock().unwrap().push((kind.to_string(), data))
        });
        let events = events.into_inner().unwrap();
        assert_eq!(events.len(), 1, "{events:?}");
        assert_eq!(events[0].0, "connectFailed");
        assert_eq!(events[0].1["reason"], "refused");
    }

    /// Reads one MQTT packet (fixed header + remaining length) from `s`.
    fn read_packet(s: &mut std::net::TcpStream) -> (u8, Vec<u8>) {
        let mut b = [0u8; 1];
        s.read_exact(&mut b).unwrap();
        let kind = b[0];
        let (mut len, mut mul) = (0usize, 1usize);
        loop {
            s.read_exact(&mut b).unwrap();
            len += (b[0] & 0x7f) as usize * mul;
            mul *= 128;
            if b[0] & 0x80 == 0 {
                break;
            }
        }
        let mut body = vec![0u8; len];
        s.read_exact(&mut body).unwrap();
        (kind, body)
    }

    #[test]
    fn mqtt_connects_subscribes_and_receives_from_a_local_broker() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        // A tiny broker: CONNACK, SUBACK, then one PUBLISH "plant/pump" = "on".
        let broker = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let (kind, connect) = read_packet(&mut s);
            assert_eq!(kind >> 4, 1, "CONNECT");
            let text = String::from_utf8_lossy(&connect).to_string();
            s.write_all(&[0x20, 0x02, 0x00, 0x00]).unwrap();
            let (kind, sub) = read_packet(&mut s);
            assert_eq!(kind >> 4, 8, "SUBSCRIBE");
            s.write_all(&[0x90, 0x03, sub[0], sub[1], 0x00]).unwrap();
            let topic = b"plant/pump";
            let mut publish = vec![0x30, (2 + topic.len() + 2) as u8, 0x00, topic.len() as u8];
            publish.extend_from_slice(topic);
            publish.extend_from_slice(b"on");
            s.write_all(&publish).unwrap();
            std::thread::sleep(Duration::from_millis(300));
            text
        });
        let opts = MqttOpen {
            host: "127.0.0.1".into(),
            port,
            tls: false,
            client_id: "plant".into(),
            keep_alive_s: 15,
            clean_session: true,
            username: Some("user".into()),
            password: Some("{{API_KEY}}".into()),
            will: None,
        };
        let (client, mut conn) = rumqttc::Client::new(mqtt_options(&opts, &secrets).unwrap(), 8);
        client
            .subscribe("plant/pump", rumqttc::QoS::AtMostOnce)
            .unwrap();
        let closing = AtomicBool::new(false);
        let events = Mutex::new(Vec::new());
        run_mqtt(&mut conn, &closing, &|kind, data| {
            events.lock().unwrap().push((kind.to_string(), data));
        });
        let seen = broker.join().unwrap();
        // The password placeholder was filled in from the keychain before it left.
        assert!(seen.contains("s3cret"), "{seen:?}");
        assert!(!seen.contains("{{API_KEY}}"));
        let events = events.into_inner().unwrap();
        assert_eq!(events[0].0, "connect", "{events:?}");
        let msg = events.iter().find(|e| e.0 == "message").expect("message");
        assert_eq!(msg.1["topic"], "plant/pump");
        assert_eq!(msg.1["payload"], json!([111, 110]));
        assert_eq!(events.last().unwrap().0, "closed");
    }

    #[test]
    fn results_serialise_like_the_typescript_type() {
        let ok = HttpResult::Ok {
            ok: true,
            status: 200,
            headers: HashMap::new(),
            body: "x".into(),
            elapsed_ms: 3,
        };
        assert_eq!(
            serde_json::to_value(&ok).unwrap(),
            json!({ "ok": true, "status": 200, "headers": {}, "body": "x", "elapsedMs": 3 })
        );
    }
}
