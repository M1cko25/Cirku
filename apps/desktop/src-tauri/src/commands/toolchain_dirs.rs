//! Where downloaded toolchains live, and whether an install finished (ADR-052).
//!
//! **Short paths on Windows.** arduino-pico's gcc builds un-normalised include paths
//! (`…\bin\..\lib\gcc\arm-none-eabi\12.3.0\..\..\..\..\arm-none-eabi\include\c++\…`) and cannot
//! open headers once they pass Windows' 260-character limit. Under
//! `%APPDATA%\io.github.m1cko25.cirku\toolchains\arduino-data` that already happens for a user
//! folder like `C:\Users\Irish Jane Alvarez`. So on Windows the arduino-cli data folder, the
//! sketch build folders and Zig live under `%LOCALAPPDATA%\Cirku` (`ad`, `b`, `zig`). Other
//! systems keep the app's own folders. An existing `arduino-data` folder is moved once.
//!
//! **Interrupted installs.** A board core counts as installed only when no
//! `.cirku-installing-<vendor>-<arch>` marker is left (written before `arduino-cli core install`,
//! removed after it succeeds) and its version folder has `platform.txt` and `boards.txt`.
//! Anything else is cleaned up and offered for download again.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

/// Written last into a finished toolchain folder (Zig); a folder without it is not installed.
pub const COMPLETE_STAMP: &str = ".cirku-complete";

fn app_data(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Unable to resolve app data dir: {e}"))
}

fn app_cache(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map_err(|e| format!("Unable to resolve app cache dir: {e}"))
}

/// `%LOCALAPPDATA%\Cirku` on Windows; `None` elsewhere.
fn short_root(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    if !cfg!(windows) {
        return Ok(None);
    }
    let local = app
        .path()
        .local_data_dir()
        .map_err(|e| format!("Unable to resolve local app data dir: {e}"))?;
    Ok(Some(local.join("Cirku")))
}

/// The arduino-cli `directories.data` folder (cores, tools), moved once to the short path.
pub fn arduino_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let legacy = app_data(app)?.join("toolchains").join("arduino-data");
    let Some(root) = short_root(app)? else {
        return Ok(legacy);
    };
    let target = root.join("ad");
    move_once(&legacy, &target);
    Ok(target)
}

/// Parent of the per-sketch build folders (`<hash>/…`).
pub fn build_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(match short_root(app)? {
        Some(root) => root.join("b"),
        None => app_cache(app)?.join("builds"),
    })
}

/// Parent of the installed Zig versions (`<version>/zig[.exe]`).
pub fn zig_root(app: &AppHandle) -> Result<PathBuf, String> {
    // The compile cache used to sit here (with the bundled Zig); it now lives under the Zig root.
    let legacy_cache = app_data(app)?.join("toolchains").join("zig-cache");
    if legacy_cache.is_dir() {
        let _ = fs::remove_dir_all(legacy_cache);
    }
    Ok(match short_root(app)? {
        Some(root) => root.join("zig"),
        None => app_data(app)?.join("toolchains").join("zig"),
    })
}

/// Moves `from` to `to` when `to` does not exist yet (same volume: a rename). If the rename fails
/// the old folder stays; the bundled AVR core is copied again and other cores are offered for
/// download, so nothing breaks.
pub fn move_once(from: &Path, to: &Path) {
    if to.exists() || !from.is_dir() {
        return;
    }
    if let Some(parent) = to.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::rename(from, to);
}

fn installs_in_progress() -> &'static Mutex<HashSet<String>> {
    static SET: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    SET.get_or_init(|| Mutex::new(HashSet::new()))
}

/// Held while a core or Zig install runs in this process: state checks then leave its marker
/// and staging files alone, and a second install of the same id is refused.
pub struct InstallGuard(String);

impl InstallGuard {
    pub fn acquire(id: &str) -> Result<Self, String> {
        let mut set = installs_in_progress().lock().map_err(|e| e.to_string())?;
        if !set.insert(id.to_string()) {
            return Err(format!("{id} is already being installed"));
        }
        Ok(Self(id.to_string()))
    }
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        if let Ok(mut set) = installs_in_progress().lock() {
            set.remove(&self.0);
        }
    }
}

pub fn is_installing(id: &str) -> bool {
    installs_in_progress()
        .lock()
        .map(|set| set.contains(id))
        .unwrap_or(false)
}

/// Marker for an `arduino-cli core install` in progress.
pub fn installing_marker(data_dir: &Path, vendor: &str, arch: &str) -> PathBuf {
    data_dir.join(format!(".cirku-installing-{vendor}-{arch}"))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoreState {
    /// Complete; the newest complete version.
    Installed(String),
    /// A marker or an incomplete version folder is left from a cut-off install.
    Interrupted,
    Missing,
}

fn is_complete_core_version(dir: &Path) -> bool {
    dir.join("platform.txt").is_file() && dir.join("boards.txt").is_file()
}

pub fn core_state(data_dir: &Path, vendor: &str, arch: &str) -> CoreState {
    if installing_marker(data_dir, vendor, arch).exists() {
        return CoreState::Interrupted;
    }
    let arch_dir = data_dir
        .join("packages")
        .join(vendor)
        .join("hardware")
        .join(arch);
    let Ok(entries) = fs::read_dir(&arch_dir) else {
        return CoreState::Missing;
    };
    let mut complete: Vec<String> = Vec::new();
    let mut incomplete = false;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if is_complete_core_version(&path) {
            if let Ok(name) = entry.file_name().into_string() {
                complete.push(name);
            }
        } else {
            incomplete = true;
        }
    }
    complete.sort();
    match complete.pop() {
        Some(version) if !incomplete => CoreState::Installed(version),
        _ if incomplete => CoreState::Interrupted,
        _ => CoreState::Missing,
    }
}

fn remove_path(path: &Path) -> io::Result<()> {
    if path.is_dir() {
        fs::remove_dir_all(path)
    } else if path.exists() {
        fs::remove_file(path)
    } else {
        Ok(())
    }
}

/// Removes what a cut-off core install left (after `arduino-cli core uninstall` was tried): the
/// core's folders, arduino-cli's `staging` folder (half-downloaded archives) and the marker. A
/// vendor other than `arduino` belongs to that one core, so its whole package folder goes; the
/// bundled `arduino` package only loses this architecture.
pub fn clean_interrupted_core(data_dir: &Path, vendor: &str, arch: &str) -> io::Result<()> {
    let package = data_dir.join("packages").join(vendor);
    if vendor == "arduino" {
        remove_path(&package.join("hardware").join(arch))?;
    } else {
        remove_path(&package)?;
    }
    remove_path(&data_dir.join("staging"))?;
    remove_path(&installing_marker(data_dir, vendor, arch))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("cirku-tc-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn version_dir(data: &Path, version: &str, complete: bool) -> PathBuf {
        let dir = data.join("packages/rp2040/hardware/rp2040").join(version);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("platform.txt"), "name=x").unwrap();
        if complete {
            fs::write(dir.join("boards.txt"), "x").unwrap();
        }
        dir
    }

    #[test]
    fn complete_install_is_installed() {
        let data = temp_dir("complete");
        version_dir(&data, "3.9.5", true);
        assert_eq!(
            core_state(&data, "rp2040", "rp2040"),
            CoreState::Installed("3.9.5".into())
        );
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn marker_present_is_not_installed_and_cleans_up() {
        let data = temp_dir("marker");
        version_dir(&data, "3.9.5", true);
        fs::create_dir_all(data.join("packages/rp2040/tools/pqt-gcc")).unwrap();
        fs::create_dir_all(data.join("staging/packages")).unwrap();
        fs::write(installing_marker(&data, "rp2040", "rp2040"), "").unwrap();
        assert_eq!(
            core_state(&data, "rp2040", "rp2040"),
            CoreState::Interrupted
        );
        clean_interrupted_core(&data, "rp2040", "rp2040").unwrap();
        assert!(!data.join("packages/rp2040").exists());
        assert!(!data.join("staging").exists());
        assert!(!installing_marker(&data, "rp2040", "rp2040").exists());
        assert_eq!(core_state(&data, "rp2040", "rp2040"), CoreState::Missing);
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn version_folder_without_boards_txt_is_interrupted() {
        let data = temp_dir("partial");
        version_dir(&data, "3.9.5", false);
        assert_eq!(
            core_state(&data, "rp2040", "rp2040"),
            CoreState::Interrupted
        );
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn nothing_is_missing() {
        let data = temp_dir("missing");
        assert_eq!(core_state(&data, "esp32", "esp32"), CoreState::Missing);
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn cleaning_the_bundled_vendor_keeps_its_other_folders() {
        let data = temp_dir("arduino");
        let avr = data.join("packages/arduino/hardware/avr/1.8.6");
        fs::create_dir_all(&avr).unwrap();
        fs::create_dir_all(data.join("packages/arduino/tools/avr-gcc")).unwrap();
        clean_interrupted_core(&data, "arduino", "avr").unwrap();
        assert!(!avr.exists());
        assert!(data.join("packages/arduino/tools/avr-gcc").exists());
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn move_once_moves_only_when_the_target_is_new() {
        let root = temp_dir("move");
        let old = root.join("old");
        let new = root.join("short/ad");
        fs::create_dir_all(old.join("packages")).unwrap();
        move_once(&old, &new);
        assert!(new.join("packages").is_dir());
        assert!(!old.exists());
        fs::create_dir_all(old.join("other")).unwrap();
        move_once(&old, &new);
        assert!(
            old.join("other").is_dir(),
            "an existing target is never overwritten"
        );
        let _ = fs::remove_dir_all(&root);
    }
}
