//! Update check for release builds with `--features updater` (ADR-076, prompt approved by Mico
//! 2026-12-20 under ADR-015). A few seconds after launch Cirku asks the signed feed
//! (`plugins.updater.endpoints`) once. If a newer version exists, a native dialog offers
//! "Install and restart" or "Later". Offline, a bad feed or a failed install stays silent apart
//! from a log line, so the app never nags or blocks on it.

use std::time::Duration;

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

/// Wait before checking, so the check never competes with startup.
const CHECK_DELAY: Duration = Duration::from_secs(5);

pub fn check_in_background<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CHECK_DELAY);
        if let Err(e) = check_and_prompt(&app) {
            eprintln!("[cirku] update check skipped: {e}");
        }
    });
}

fn check_and_prompt<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let update = match tauri::async_runtime::block_on(updater.check()) {
        Ok(Some(update)) => update,
        Ok(None) => return Ok(()),
        Err(e) => return Err(e.to_string()),
    };

    let install = app
        .dialog()
        .message(format!(
            "Cirku {} is available (you have {}). Install it now? Cirku will restart.",
            update.version, update.current_version
        ))
        .title("Update available")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Install and restart".to_string(),
            "Later".to_string(),
        ))
        .blocking_show();
    if !install {
        return Ok(());
    }

    // On Windows the NSIS installer takes over (installMode "passive") and closes Cirku itself.
    tauri::async_runtime::block_on(update.download_and_install(|_, _| {}, || {}))
        .map_err(|e| e.to_string())?;
    app.restart();
}
