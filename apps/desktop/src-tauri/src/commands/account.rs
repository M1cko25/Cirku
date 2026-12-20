//! Accounts and cloud (Phase 4.2): deep links (`cirku://auth-callback`, `cirku://open/<slug>`),
//! the signed-in session in the OS keychain, and the device name shown in version history.

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

pub const DEEP_LINK_EVENT: &str = "cirku://deep-link";
const KEYRING_SERVICE: &str = "io.github.m1cko25.cirku";
/// Windows Credential Manager caps one secret at 2560 bytes, so long values are split.
const CHUNK_CHARS: usize = 1000;
const MAX_CHUNKS: usize = 32;

#[derive(Default)]
struct PendingLinksState {
    frontend_ready: bool,
    urls: Vec<String>,
}

#[derive(Default)]
pub struct PendingDeepLinks(Mutex<PendingLinksState>);

impl PendingDeepLinks {
    pub fn record_or_should_emit(&self, url: String) -> bool {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if guard.frontend_ready {
            true
        } else {
            if !guard.urls.contains(&url) {
                guard.urls.push(url);
            }
            false
        }
    }

    pub fn take_all(&self) -> Vec<String> {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.frontend_ready = true;
        std::mem::take(&mut guard.urls)
    }
}

/// Only `cirku://auth-callback...` and `cirku://open/<slug>` are passed to the app.
pub fn is_cirku_deep_link(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    (lower.starts_with("cirku://auth-callback") || lower.starts_with("cirku://open/"))
        && url.len() <= 4096
}

pub fn enqueue_or_emit_deep_link(app: &AppHandle, url: String) {
    if !is_cirku_deep_link(&url) {
        return;
    }
    let should_emit = app
        .state::<PendingDeepLinks>()
        .record_or_should_emit(url.clone());
    if should_emit {
        let _ = app.emit(DEEP_LINK_EVENT, url);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn take_pending_deep_links(state: State<'_, PendingDeepLinks>) -> Vec<String> {
    state.take_all()
}

fn valid_key(key: &str) -> Result<(), String> {
    let ok = !key.is_empty()
        && key.len() <= 100
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if ok {
        Ok(())
    } else {
        Err("Invalid secure store key".into())
    }
}

fn entry(name: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, name).map_err(|e| e.to_string())
}

fn read_one(name: &str) -> Result<Option<String>, String> {
    match entry(name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn delete_one(name: &str) -> Result<(), String> {
    match entry(name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Splits a value into keychain-sized chunks: the header entry stores `chunks:<n>`.
pub fn split_chunks(value: &str) -> Vec<String> {
    let chars: Vec<char> = value.chars().collect();
    if chars.is_empty() {
        return vec![String::new()];
    }
    chars
        .chunks(CHUNK_CHARS)
        .map(|c| c.iter().collect())
        .collect()
}

pub fn parse_chunk_header(header: &str) -> Option<usize> {
    header
        .strip_prefix("chunks:")
        .and_then(|n| n.parse::<usize>().ok())
        .filter(|n| *n >= 1 && *n <= MAX_CHUNKS)
}

#[tauri::command]
pub fn secure_store_get(key: String) -> Result<Option<String>, String> {
    valid_key(&key)?;
    let Some(header) = read_one(&key)? else {
        return Ok(None);
    };
    let Some(count) = parse_chunk_header(&header) else {
        return Ok(None);
    };
    let mut out = String::new();
    for i in 0..count {
        match read_one(&format!("{key}#{i}"))? {
            Some(part) => out.push_str(&part),
            None => return Ok(None),
        }
    }
    Ok(Some(out))
}

#[tauri::command]
pub fn secure_store_set(key: String, value: String) -> Result<(), String> {
    valid_key(&key)?;
    let chunks = split_chunks(&value);
    if chunks.len() > MAX_CHUNKS {
        return Err("Value too large for the secure store".into());
    }
    let previous = read_one(&key)?
        .and_then(|h| parse_chunk_header(&h))
        .unwrap_or(0);
    for (i, chunk) in chunks.iter().enumerate() {
        entry(&format!("{key}#{i}"))?
            .set_password(chunk)
            .map_err(|e| e.to_string())?;
    }
    for i in chunks.len()..previous {
        delete_one(&format!("{key}#{i}"))?;
    }
    entry(&key)?
        .set_password(&format!("chunks:{}", chunks.len()))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secure_store_delete(key: String) -> Result<(), String> {
    valid_key(&key)?;
    let count = read_one(&key)?
        .and_then(|h| parse_chunk_header(&h))
        .unwrap_or(0);
    for i in 0..count {
        delete_one(&format!("{key}#{i}"))?;
    }
    delete_one(&key)
}

/// The PC name shown in version history and the conflict prompt ("changed on LAPTOP-2").
#[tauri::command]
pub fn get_device_name() -> String {
    let name = gethostname::gethostname()
        .to_string_lossy()
        .trim()
        .to_string();
    if name.is_empty() {
        "This PC".into()
    } else {
        name.chars().take(100).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_cirku_links() {
        assert!(is_cirku_deep_link("cirku://auth-callback?code=abc"));
        assert!(is_cirku_deep_link("cirku://open/AbCdEf123456"));
        assert!(!is_cirku_deep_link("cirku://evil"));
        assert!(!is_cirku_deep_link("https://example.com"));
    }

    #[test]
    fn chunks_round_trip() {
        let value: String = "x".repeat(CHUNK_CHARS * 2 + 5);
        let chunks = split_chunks(&value);
        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks.concat(), value);
        assert_eq!(parse_chunk_header("chunks:3"), Some(3));
        assert_eq!(parse_chunk_header("chunks:0"), None);
        assert_eq!(parse_chunk_header("nope"), None);
    }

    #[test]
    fn keys_are_restricted() {
        assert!(valid_key("sb-auth-token").is_ok());
        assert!(valid_key("a/b").is_err());
        assert!(valid_key("").is_err());
    }
}
