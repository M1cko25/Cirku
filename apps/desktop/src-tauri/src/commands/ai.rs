//! Built-in assistant (Phase 6, ADR-055/058): the user's own Anthropic key lives in the OS keychain
//! and is only ever read here. The Anthropic calls (model list, key test, streaming Messages) are
//! made from Rust; the webview gets model ids and stream events, never the key.

use std::io::{BufRead, BufReader};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, State};

pub const AI_STREAM_EVENT: &str = "cirku://ai-stream";
const KEYRING_SERVICE: &str = "io.github.m1cko25.cirku";
const KEY_ENTRY: &str = "ai.anthropic.key";
const API_BASE: &str = "https://api.anthropic.com";
const API_VERSION: &str = "2023-06-01";
const MAX_KEY_LEN: usize = 400;

/// Where the key is kept. A trait so tests use an in-memory double instead of the real keychain.
pub trait KeyStore: Send + Sync {
    fn get(&self) -> Result<Option<String>, String>;
    fn set(&self, key: &str) -> Result<(), String>;
    fn delete(&self) -> Result<(), String>;
}

pub struct KeychainStore;

impl KeychainStore {
    fn entry() -> Result<keyring::Entry, String> {
        keyring::Entry::new(KEYRING_SERVICE, KEY_ENTRY).map_err(|e| e.to_string())
    }
}

impl KeyStore for KeychainStore {
    fn get(&self) -> Result<Option<String>, String> {
        match Self::entry()?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    fn set(&self, key: &str) -> Result<(), String> {
        Self::entry()?.set_password(key).map_err(|e| e.to_string())
    }
    fn delete(&self) -> Result<(), String> {
        match Self::entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

/// Managed Tauri state: the key store and the running streams (so a stream can be cancelled).
pub struct AiState {
    store: Box<dyn KeyStore>,
    cancels: Mutex<Vec<(String, Arc<AtomicBool>)>>,
}

impl AiState {
    pub fn new(store: Box<dyn KeyStore>) -> Self {
        Self {
            store,
            cancels: Mutex::new(Vec::new()),
        }
    }
    pub fn keychain() -> Self {
        Self::new(Box::new(KeychainStore))
    }
}

fn require_key(store: &dyn KeyStore) -> Result<String, String> {
    store
        .get()?
        .filter(|k| !k.is_empty())
        .ok_or_else(|| "No API key saved. Add one in Settings → AI.".to_string())
}

/// Accepts a pasted key: trims it and rejects anything that cannot be an API key.
pub fn validate_key(raw: &str) -> Result<String, String> {
    let key = raw.trim();
    let ok = !key.is_empty()
        && key.len() <= MAX_KEY_LEN
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(key.to_string())
    } else {
        Err("That does not look like an API key.".into())
    }
}

pub fn save_key(store: &dyn KeyStore, raw: &str) -> Result<(), String> {
    store.set(&validate_key(raw)?)
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub display_name: String,
}

/// Reads `data[]` of a Models API page.
pub fn parse_models(body: &Value) -> Vec<ModelInfo> {
    body.get("data")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|m| {
                    let id = m.get("id")?.as_str()?.to_string();
                    let display_name = m
                        .get("display_name")
                        .and_then(Value::as_str)
                        .unwrap_or(&id)
                        .to_string();
                    Some(ModelInfo { id, display_name })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// One server-sent event: `data:` payload only (the JSON carries its own `type`).
#[derive(Default)]
pub struct SseParser {
    data: Vec<String>,
}

impl SseParser {
    /// Feed one line (without the newline). Returns a finished event's data when a blank line ends it.
    pub fn push_line(&mut self, line: &str) -> Option<String> {
        let line = line.trim_end_matches('\r');
        if line.is_empty() {
            if self.data.is_empty() {
                return None;
            }
            return Some(std::mem::take(&mut self.data).join("\n"));
        }
        if let Some(rest) = line.strip_prefix("data:") {
            self.data
                .push(rest.strip_prefix(' ').unwrap_or(rest).to_string());
        }
        None
    }
}

fn agent() -> Result<ureq::Agent, String> {
    let tls = native_tls::TlsConnector::new().map_err(|e| format!("TLS setup failed: {e}"))?;
    Ok(ureq::AgentBuilder::new()
        .tls_connector(Arc::new(tls))
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(120))
        .build())
}

/// The provider's own error message, or a short status text. Never includes the request headers.
fn describe_error(err: ureq::Error) -> String {
    match err {
        ureq::Error::Status(code, resp) => {
            let body: Value = resp
                .into_string()
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or(Value::Null);
            let msg = body
                .pointer("/error/message")
                .and_then(Value::as_str)
                .unwrap_or("The request was rejected.");
            format!("Anthropic error {code}: {msg}")
        }
        ureq::Error::Transport(t) => format!("Could not reach Anthropic: {}", t.kind()),
    }
}

fn list_models_with(store: &dyn KeyStore) -> Result<Vec<ModelInfo>, String> {
    let key = require_key(store)?;
    let agent = agent()?;
    let mut out = Vec::new();
    let mut after: Option<String> = None;
    for _ in 0..5 {
        let mut req = agent
            .get(&format!("{API_BASE}/v1/models"))
            .set("x-api-key", &key)
            .set("anthropic-version", API_VERSION)
            .query("limit", "100");
        if let Some(a) = &after {
            req = req.query("after_id", a);
        }
        let text = req
            .call()
            .map_err(describe_error)?
            .into_string()
            .map_err(|e| e.to_string())?;
        let body: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        out.extend(parse_models(&body));
        let more = body
            .get("has_more")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        after = body
            .get("last_id")
            .and_then(Value::as_str)
            .map(str::to_string);
        if !more || after.is_none() {
            break;
        }
    }
    Ok(out)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    pub has_key: bool,
}

#[tauri::command]
pub fn ai_key_status(state: State<'_, AiState>) -> Result<KeyStatus, String> {
    Ok(KeyStatus {
        has_key: state.store.get()?.is_some_and(|k| !k.is_empty()),
    })
}

#[tauri::command]
pub fn ai_save_key(state: State<'_, AiState>, key: String) -> Result<(), String> {
    save_key(state.store.as_ref(), &key)
}

#[tauri::command]
pub fn ai_remove_key(state: State<'_, AiState>) -> Result<(), String> {
    state.store.delete()
}

/// Lists models with the saved key. Doubles as "Test key": an error means the key was refused.
#[tauri::command]
pub async fn ai_list_models(state: State<'_, AiState>) -> Result<Vec<ModelInfo>, String> {
    let store: &dyn KeyStore = state.store.as_ref();
    // The keychain read and the HTTP call block; run them off the async runtime's thread.
    tauri::async_runtime::spawn_blocking({
        let key = require_key(store)?;
        move || list_models_with(&FixedKey(key))
    })
    .await
    .map_err(|e| e.to_string())?
}

struct FixedKey(String);
impl KeyStore for FixedKey {
    fn get(&self) -> Result<Option<String>, String> {
        Ok(Some(self.0.clone()))
    }
    fn set(&self, _: &str) -> Result<(), String> {
        Err("read only".into())
    }
    fn delete(&self) -> Result<(), String> {
        Err("read only".into())
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StreamPayload {
    request_id: String,
    /// `event` (a Messages API stream event as JSON), `error` (message) or `done`.
    kind: &'static str,
    data: Value,
}

fn emit(app: &AppHandle, request_id: &str, kind: &'static str, data: Value) {
    let _ = app.emit(
        AI_STREAM_EVENT,
        StreamPayload {
            request_id: request_id.into(),
            kind,
            data,
        },
    );
}

fn run_stream(app: &AppHandle, key: &str, request_id: &str, body: &Value, cancel: &AtomicBool) {
    let result = (|| -> Result<(), String> {
        let resp = agent()?
            .post(&format!("{API_BASE}/v1/messages"))
            .set("x-api-key", key)
            .set("anthropic-version", API_VERSION)
            .set("content-type", "application/json")
            .send_string(&body.to_string())
            .map_err(describe_error)?;
        let mut parser = SseParser::default();
        for line in BufReader::new(resp.into_reader()).lines() {
            if cancel.load(Ordering::Relaxed) {
                return Ok(());
            }
            let line = line.map_err(|e| format!("The stream was interrupted: {e}"))?;
            if let Some(data) = parser.push_line(&line) {
                if let Ok(json) = serde_json::from_str::<Value>(&data) {
                    emit(app, request_id, "event", json);
                }
            }
        }
        Ok(())
    })();
    match result {
        Ok(()) => emit(app, request_id, "done", Value::Null),
        Err(message) => emit(app, request_id, "error", Value::String(message)),
    }
}

/// Starts a streaming Messages request. `body` is the request without `stream`; events arrive on
/// `cirku://ai-stream` tagged with `request_id`. Returns as soon as the stream has started.
#[tauri::command]
pub fn ai_stream_message(
    app: AppHandle,
    state: State<'_, AiState>,
    request_id: String,
    mut body: Value,
) -> Result<(), String> {
    let key = require_key(state.store.as_ref())?;
    let object = body
        .as_object_mut()
        .ok_or("The request must be an object.")?;
    object.insert("stream".into(), Value::Bool(true));
    let cancel = Arc::new(AtomicBool::new(false));
    state
        .cancels
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .push((request_id.clone(), cancel.clone()));
    std::thread::spawn(move || run_stream(&app, &key, &request_id, &body, &cancel));
    Ok(())
}

#[tauri::command]
pub fn ai_cancel(state: State<'_, AiState>, request_id: String) {
    let mut list = state.cancels.lock().unwrap_or_else(|e| e.into_inner());
    list.retain(|(id, flag)| {
        if *id == request_id {
            flag.store(true, Ordering::Relaxed);
            false
        } else {
            true
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Mutex;

    #[derive(Default)]
    struct MemoryStore(Mutex<Option<String>>);
    impl KeyStore for MemoryStore {
        fn get(&self) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().clone())
        }
        fn set(&self, key: &str) -> Result<(), String> {
            *self.0.lock().unwrap() = Some(key.to_string());
            Ok(())
        }
        fn delete(&self) -> Result<(), String> {
            *self.0.lock().unwrap() = None;
            Ok(())
        }
    }

    #[test]
    fn saves_trims_and_removes_the_key() {
        let store = MemoryStore::default();
        assert!(require_key(&store).is_err());
        save_key(&store, "  test-key_123 \n").unwrap();
        assert_eq!(require_key(&store).unwrap(), "test-key_123");
        store.delete().unwrap();
        assert!(require_key(&store).is_err());
    }

    #[test]
    fn rejects_bad_keys() {
        let store = MemoryStore::default();
        assert!(save_key(&store, "").is_err());
        assert!(save_key(&store, "has space").is_err());
        assert!(save_key(&store, &"a".repeat(MAX_KEY_LEN + 1)).is_err());
        assert!(store.get().unwrap().is_none());
    }

    #[test]
    fn parses_model_pages() {
        let body = json!({"data":[{"id":"m-1","display_name":"One"},{"id":"m-2"},{"nope":1}]});
        assert_eq!(
            parse_models(&body),
            vec![
                ModelInfo {
                    id: "m-1".into(),
                    display_name: "One".into()
                },
                ModelInfo {
                    id: "m-2".into(),
                    display_name: "m-2".into()
                },
            ]
        );
        assert!(parse_models(&json!({})).is_empty());
    }

    #[test]
    fn sse_parser_joins_events() {
        let mut p = SseParser::default();
        assert_eq!(p.push_line("event: content_block_delta"), None);
        assert_eq!(p.push_line("data: {\"a\":1}"), None);
        assert_eq!(p.push_line("").as_deref(), Some("{\"a\":1}"));
        assert_eq!(p.push_line(""), None);
        assert_eq!(p.push_line("data:{\"b\":2}\r"), None);
        assert_eq!(p.push_line("\r").as_deref(), Some("{\"b\":2}"));
    }
}
