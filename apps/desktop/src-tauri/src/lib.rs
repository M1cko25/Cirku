// Native commands go in src/commands/<area>.rs and are registered here (vault skill: tauri-command).

mod commands;

use commands::project_files::PendingOpenFiles;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(PendingOpenFiles::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        if let Some(path) = commands::project_files::extract_cirku_arg(&args, Some(&cwd)) {
            commands::project_files::enqueue_or_emit_open_file(app, path);
        }
    }));

    let app = builder
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            if let Some(path) = commands::project_files::extract_cirku_arg(&args, None) {
                commands::project_files::enqueue_or_emit_open_file(app.handle(), path);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::project_files::take_pending_open_files,
            commands::project_files::check_recent_files,
            commands::project_files::reveal_project_file,
            commands::compile::get_toolchain_status,
            commands::compile::ensure_avr_toolchain,
            commands::compile::compile_arduino_sketch,
            commands::compile::list_installed_cores,
            commands::compile::install_board_core,
            commands::compile::update_board_core,
            commands::compile::remove_board_core,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Cirku");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    if commands::project_files::is_cirku_path(&path) {
                        commands::project_files::enqueue_or_emit_open_file(app_handle, path);
                    }
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}
