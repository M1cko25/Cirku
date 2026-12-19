//! The app side of the local MCP server (step 6.5, ADR-060).
//!
//! A loopback server (`cirku-mcp-link`) takes lines from `cirku mcp` bridges that know this
//! session's token and hands each to the webview as a `cirku://mcp` event. The webview runs the
//! MCP handler on the open project and answers with `mcp_respond`. Nothing else is exposed.

use cirku_mcp_link::discovery;
use cirku_mcp_link::server::{Handler, Server, ServerHandle};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub const EVENT: &str = "cirku://mcp";

#[derive(Serialize, Clone)]
struct McpEvent {
    /// `open`, `message` or `close`.
    kind: &'static str,
    conn: u64,
    line: Option<String>,
}

#[derive(Default)]
pub struct McpState {
    server: Mutex<Option<Server>>,
    /// Set when the webview listens; before that calls are answered "still starting".
    ready: Arc<AtomicBool>,
}

struct AppHandler {
    app: AppHandle,
    ready: Arc<AtomicBool>,
}

impl Handler for AppHandler {
    fn opened(&self, conn: u64, _server: &ServerHandle) {
        let _ = self.app.emit(
            EVENT,
            McpEvent {
                kind: "open",
                conn,
                line: None,
            },
        );
    }

    fn message(&self, conn: u64, line: String, server: &ServerHandle) {
        if !self.ready.load(Ordering::SeqCst) {
            let id = serde_json::from_str::<serde_json::Value>(&line)
                .ok()
                .and_then(|v| v.get("id").cloned());
            if let Some(id) = id {
                let reply = serde_json::json!({
                    "jsonrpc": "2.0", "id": id,
                    "error": { "code": -32603, "message": "Cirku is still starting. Try again in a moment." }
                });
                server.send(conn, &reply.to_string());
            }
            return;
        }
        let _ = self.app.emit(
            EVENT,
            McpEvent {
                kind: "message",
                conn,
                line: Some(line),
            },
        );
    }

    fn closed(&self, conn: u64) {
        let _ = self.app.emit(
            EVENT,
            McpEvent {
                kind: "close",
                conn,
                line: None,
            },
        );
    }
}

/// Starts the loopback server and writes the discovery file. A failure only disables MCP.
pub fn start(app: &AppHandle) {
    let state = app.state::<McpState>();
    let handler = Arc::new(AppHandler {
        app: app.clone(),
        ready: state.ready.clone(),
    });
    match Server::start(&discovery::default_dir(), handler) {
        Ok(server) => *state.server.lock().unwrap() = Some(server),
        Err(e) => eprintln!("Cirku MCP server not started: {e}"),
    }
}

/// Removes the discovery file and drops every client.
pub fn stop(app: &AppHandle) {
    if let Some(server) = app.state::<McpState>().server.lock().unwrap().take() {
        server.shutdown();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInfo {
    /// This executable: what an AI app must launch, with the argument `mcp`.
    exe_path: String,
    /// A debug build (`tauri dev`): the path changes when it is rebuilt.
    is_dev: bool,
    claude_desktop_config: Option<String>,
    /// False when the loopback server could not start.
    running: bool,
}

/// Copies `src` into `dir` (same file name) when the copy is missing or older, and returns the
/// copy's path. If the copy is in use (an AI app is running it), the old copy is kept and still
/// returned; it is refreshed the next time the AI app is closed and Cirku starts.
fn stable_bridge_exe(src: &Path, dir: &Path) -> std::io::Result<PathBuf> {
    let name = src
        .file_name()
        .ok_or_else(|| std::io::Error::other("exe has no file name"))?;
    let dest = dir.join(name);
    let meta = std::fs::metadata(src)?;
    let up_to_date = std::fs::metadata(&dest).is_ok_and(|d| {
        d.len() == meta.len()
            && matches!((d.modified(), meta.modified()), (Ok(dm), Ok(sm)) if dm >= sm)
    });
    if up_to_date {
        return Ok(dest);
    }
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join(format!(".{}.tmp", name.to_string_lossy()));
    std::fs::copy(src, &tmp)?;
    match std::fs::rename(&tmp, &dest) {
        Ok(()) => Ok(dest),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            if dest.exists() {
                Ok(dest)
            } else {
                Err(e)
            }
        }
    }
}

fn strip_verbatim(path: PathBuf) -> String {
    let s = path.to_string_lossy().into_owned();
    s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
}

fn claude_desktop_config_path() -> Option<PathBuf> {
    claude_desktop_config_candidates()
        .into_iter()
        .find(|p| p.exists())
        .or_else(|| claude_desktop_config_candidates().into_iter().next())
}

/// Where Claude Desktop's config can live, most likely first. The Windows Store / MSIX build of
/// Claude Desktop keeps its %APPDATA% inside its package folder
/// (%LOCALAPPDATA%\Packages\Claude_<id>\LocalCache\Roaming\Claude), which other apps cannot
/// see under the real %APPDATA%.
fn claude_desktop_config_candidates() -> Vec<PathBuf> {
    let var = |k: &str| std::env::var_os(k).map(PathBuf::from);
    let mut out = Vec::new();
    #[cfg(windows)]
    {
        if let Some(local) = var("LOCALAPPDATA") {
            if let Ok(entries) = std::fs::read_dir(local.join("Packages")) {
                let mut packaged: Vec<PathBuf> = entries
                    .flatten()
                    .filter(|e| e.file_name().to_string_lossy().starts_with("Claude_"))
                    .map(|e| e.path().join("LocalCache").join("Roaming").join("Claude"))
                    .filter(|dir| dir.is_dir())
                    .map(|dir| dir.join("claude_desktop_config.json"))
                    .collect();
                packaged.sort();
                out.extend(packaged);
            }
        }
        if let Some(base) = var("APPDATA") {
            out.push(base.join("Claude").join("claude_desktop_config.json"));
        }
    }
    #[cfg(target_os = "macos")]
    if let Some(home) = var("HOME") {
        out.push(home.join("Library/Application Support/Claude/claude_desktop_config.json"));
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    if let Some(base) = var("XDG_CONFIG_HOME").or_else(|| var("HOME").map(|h| h.join(".config"))) {
        out.push(base.join("Claude").join("claude_desktop_config.json"));
    }
    out
}

/// Called once by the webview when it listens: from now on requests are forwarded to it.
#[tauri::command]
pub fn mcp_attach(state: State<'_, McpState>) -> Result<McpInfo, String> {
    state.ready.store(true, Ordering::SeqCst);
    let exe = std::env::current_exe().map_err(|e| format!("Cannot find Cirku's own path: {e}"))?;
    // Dev builds: the AI app runs a copy outside `target`, so it never locks the exe a rebuild
    // has to replace ("failed to remove file target\debug\cirku.exe, Access is denied").
    let exe = if cfg!(debug_assertions) {
        stable_bridge_exe(&exe, &discovery::default_dir().join("bridge")).unwrap_or(exe)
    } else {
        exe
    };
    Ok(McpInfo {
        exe_path: strip_verbatim(exe),
        is_dev: cfg!(debug_assertions),
        claude_desktop_config: claude_desktop_config_path().map(strip_verbatim),
        running: state.server.lock().unwrap().is_some(),
    })
}

#[tauri::command]
pub fn mcp_respond(state: State<'_, McpState>, conn: u64, line: String) -> Result<(), String> {
    let guard = state.server.lock().unwrap();
    let server = guard.as_ref().ok_or("The MCP server is not running.")?;
    if server.handle().send(conn, &line) {
        Ok(())
    } else {
        Err("The AI app has disconnected.".into())
    }
}

#[tauri::command]
pub fn mcp_disconnect(state: State<'_, McpState>, conn: u64) {
    if let Some(server) = state.server.lock().unwrap().as_ref() {
        server.handle().disconnect(conn);
    }
}

/// Shows Claude Desktop's config file (or the folder it will be in) in the file manager.
#[tauri::command]
pub fn mcp_reveal_claude_config() -> Result<(), String> {
    let candidates = claude_desktop_config_candidates();
    let target = candidates
        .iter()
        .find(|f| f.exists())
        .cloned()
        .or_else(|| {
            candidates
                .iter()
                .filter_map(|f| f.parent())
                .find(|p| p.is_dir())
                .map(PathBuf::from)
        })
        .ok_or(
            "Claude Desktop's config folder was not found. Open Claude Desktop, go to Settings → Developer → Edit Config, then try again.",
        )?;
    tauri_plugin_opener::reveal_item_in_dir(&target)
        .map_err(|e| format!("Could not show the file: {e}"))
}

#[cfg(test)]
mod tests {
    use super::stable_bridge_exe;

    #[test]
    fn copies_the_exe_once_and_reuses_it() {
        let root = std::env::temp_dir().join(format!("cirku-bridge-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let src = root.join("cirku.exe");
        std::fs::write(&src, b"v1").unwrap();
        let dir = root.join("bridge");

        let dest = stable_bridge_exe(&src, &dir).unwrap();
        assert_eq!(dest, dir.join("cirku.exe"));
        assert_eq!(std::fs::read(&dest).unwrap(), b"v1");

        // A rebuild (different size) refreshes the copy.
        std::fs::write(&src, b"v2-longer").unwrap();
        let dest = stable_bridge_exe(&src, &dir).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"v2-longer");
        assert!(!dir.join(".cirku.exe.tmp").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
