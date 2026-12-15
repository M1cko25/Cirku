use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::FsExt;

pub const OPEN_FILE_EVENT: &str = "cirku://open-file";
pub const RECENT_FILES_NAME: &str = "recent-files.json";

#[derive(Default)]
struct PendingState {
    frontend_ready: bool,
    paths: Vec<String>,
}

#[derive(Default)]
pub struct PendingOpenFiles(Mutex<PendingState>);

impl PendingOpenFiles {
    /// Queues a path before the frontend is ready, or returns `true` if the caller should emit
    /// directly because the frontend has already subscribed.
    pub fn record_or_should_emit(&self, path: String) -> bool {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if guard.frontend_ready {
            true
        } else {
            if !guard.paths.contains(&path) {
                guard.paths.push(path);
            }
            false
        }
    }

    /// Marks the frontend ready and drains all queued startup open-file paths.
    pub fn take_all(&self) -> Vec<String> {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.frontend_ready = true;
        std::mem::take(&mut guard.paths)
    }
}

#[derive(Debug, Deserialize)]
struct StoredRecentEntry {
    path: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentFileCheck {
    pub path: String,
    pub exists: bool,
}

/// Returns true if `path` has a `.cirku` extension (case-insensitive) and a non-empty file stem.
pub fn is_cirku_path(path: &Path) -> bool {
    let has_cirku_ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("cirku"));
    has_cirku_ext && path.file_stem().is_some_and(|stem| !stem.is_empty())
}

/// Finds the first `.cirku` file path passed on the command line (skipping argv[0] and flags).
pub fn extract_cirku_arg(args: &[String], cwd: Option<&str>) -> Option<PathBuf> {
    for raw in args.iter().skip(1) {
        if raw.is_empty() || raw.starts_with('-') {
            continue;
        }
        let candidate = PathBuf::from(raw);
        if !is_cirku_path(&candidate) {
            continue;
        }
        if candidate.is_absolute() {
            return Some(candidate);
        }
        if let Some(dir) = cwd.filter(|d| !d.is_empty()) {
            return Some(Path::new(dir).join(candidate));
        }
        if let Ok(dir) = std::env::current_dir() {
            return Some(dir.join(candidate));
        }
        return Some(candidate);
    }
    None
}

fn allow_cirku_in_fs_scope(app: &AppHandle, path: &Path) {
    if is_cirku_path(path) {
        let _ = app.fs_scope().allow_file(path);
    }
}

/// Grants fs-scope read/write access for an OS-opened `.cirku` file and delivers it to the UI.
pub fn enqueue_or_emit_open_file(app: &AppHandle, path: PathBuf) {
    if !is_cirku_path(&path) {
        return;
    }
    allow_cirku_in_fs_scope(app, &path);
    let path_str = path.to_string_lossy().into_owned();
    let should_emit = app
        .state::<PendingOpenFiles>()
        .record_or_should_emit(path_str.clone());
    if should_emit {
        let _ = app.emit(OPEN_FILE_EVENT, path_str);
    }
}

#[tauri::command]
pub async fn take_pending_open_files(
    app: AppHandle,
    state: State<'_, PendingOpenFiles>,
) -> Result<Vec<String>, String> {
    let paths = state.take_all();
    for p in &paths {
        allow_cirku_in_fs_scope(&app, Path::new(p));
    }
    Ok(paths)
}

/// Reads `$APPDATA/recent-files.json`, checks whether each `.cirku` file still exists on disk,
/// and grants runtime fs-scope access for existing recent `.cirku` files so they can be opened
/// and saved across app restarts.
#[tauri::command]
pub async fn check_recent_files(app: AppHandle) -> Result<Vec<RecentFileCheck>, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data directory: {e}"))?;
    let recent_path = app_data.join(RECENT_FILES_NAME);
    if !recent_path.is_file() {
        return Ok(Vec::new());
    }
    let content = std::fs::read_to_string(&recent_path)
        .map_err(|e| format!("Could not read recent files list: {e}"))?;
    let entries: Vec<StoredRecentEntry> = match serde_json::from_str(&content) {
        Ok(parsed) => parsed,
        Err(_) => return Ok(Vec::new()),
    };

    let mut checks = Vec::with_capacity(entries.len());
    for entry in entries {
        let path = PathBuf::from(&entry.path);
        if !is_cirku_path(&path) {
            continue;
        }
        let exists = path.is_file();
        if exists {
            allow_cirku_in_fs_scope(&app, &path);
        }
        checks.push(RecentFileCheck {
            path: entry.path,
            exists,
        });
    }
    Ok(checks)
}

/// Reveals a saved `.cirku` file in the operating system's file manager.
#[tauri::command]
pub async fn reveal_project_file(path: String) -> Result<(), String> {
    let file_path = PathBuf::from(&path);
    if !is_cirku_path(&file_path) {
        return Err("Only .cirku project files can be revealed.".into());
    }
    if !file_path.exists() {
        return Err("The project file could not be found on disk.".into());
    }
    tauri_plugin_opener::reveal_item_in_dir(&file_path)
        .map_err(|e| format!("Could not reveal project in folder: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_cirku_extensions_case_insensitively() {
        assert!(is_cirku_path(Path::new("project.cirku")));
        assert!(is_cirku_path(Path::new("/tmp/Smart Room.CIRKU")));
        assert!(!is_cirku_path(Path::new("project.json")));
        assert!(!is_cirku_path(Path::new("project")));
        assert!(!is_cirku_path(Path::new(".cirku")));
    }

    #[test]
    fn extracts_first_cirku_argument_and_resolves_relative_paths() {
        let args = vec![
            "cirku.exe".to_string(),
            "--flag".to_string(),
            "notes.txt".to_string(),
            "demo.cirku".to_string(),
        ];
        let resolved = extract_cirku_arg(&args, Some("/workspace/projects"));
        assert_eq!(
            resolved,
            Some(PathBuf::from("/workspace/projects").join("demo.cirku"))
        );

        let no_match = vec!["cirku".to_string(), "--version".to_string()];
        assert_eq!(extract_cirku_arg(&no_match, Some("/workspace")), None);
    }

    #[test]
    fn pending_open_files_queues_before_ready_and_emits_after() {
        let pending = PendingOpenFiles::default();
        assert!(!pending.record_or_should_emit("a.cirku".into()));
        assert!(!pending.record_or_should_emit("a.cirku".into()));
        assert!(!pending.record_or_should_emit("b.cirku".into()));

        let drained = pending.take_all();
        assert_eq!(drained, vec!["a.cirku".to_string(), "b.cirku".to_string()]);
        assert!(pending.take_all().is_empty());

        // Once frontend is ready, subsequent opens should emit immediately.
        assert!(pending.record_or_should_emit("c.cirku".into()));
    }
}
