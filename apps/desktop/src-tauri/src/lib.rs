// Native commands go in src/commands/<area>.rs and are registered here (vault skill: tauri-command).

mod commands;

use commands::account::PendingDeepLinks;
use commands::project_files::PendingOpenFiles;
use tauri::Manager;
use tauri_plugin_deep_link::DeepLinkExt;

/// `cirku mcp`: the stdio bridge that Claude Desktop / Claude Code launch (ADR-060). No window.
pub fn run_mcp_bridge() -> i32 {
    cirku_mcp_link::bridge::run_stdio()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    commands::splash::apply_env_browser_args(context.config_mut());
    let builder = tauri::Builder::default();

    // single-instance must be the first plugin. With its `deep-link` feature, a `cirku://` link
    // opened while Cirku runs is passed to the running app (on_open_url below).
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

    let builder = builder
        .manage(PendingOpenFiles::default())
        .manage(PendingDeepLinks::default())
        .manage(commands::ai::AiState::keychain())
        .manage(commands::mcp::McpState::default())
        .manage(commands::splash::SplashState::default())
        .manage(commands::realnet::RealNetState::default())
        .manage(commands::hardware::HardwareState::default())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init());

    // Signed updates: only in release builds with `--features updater` (ADR-076).
    #[cfg(all(
        feature = "updater",
        not(any(target_os = "android", target_os = "ios"))
    ))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    let app = builder
        .setup(|app| {
            // First thing: the splash, so a cold start never shows a blank window (ADR-070).
            commands::splash::open(app.handle());
            let args: Vec<String> = std::env::args().collect();
            if let Some(path) = commands::project_files::extract_cirku_arg(&args, None) {
                commands::project_files::enqueue_or_emit_open_file(app.handle(), path);
            }

            // Installers register the cirku:// scheme; this also covers dev builds and AppImage.
            #[cfg(any(windows, target_os = "linux"))]
            let _ = app.deep_link().register_all();

            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    commands::account::enqueue_or_emit_deep_link(app.handle(), url.to_string());
                }
            }
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            commands::mcp::start(app.handle());
            #[cfg(all(
                feature = "updater",
                not(any(target_os = "android", target_os = "ios"))
            ))]
            commands::updates::check_in_background(app.handle());

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    commands::account::enqueue_or_emit_deep_link(&handle, url.to_string());
                }
            });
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
            commands::account::take_pending_deep_links,
            commands::account::secure_store_get,
            commands::account::secure_store_set,
            commands::account::secure_store_delete,
            commands::account::get_device_name,
            commands::ai::ai_key_status,
            commands::ai::ai_save_key,
            commands::ai::ai_remove_key,
            commands::ai::ai_list_models,
            commands::ai::ai_stream_message,
            commands::ai::ai_cancel,
            commands::mcp::mcp_attach,
            commands::mcp::mcp_respond,
            commands::mcp::mcp_disconnect,
            commands::mcp::mcp_reveal_claude_config,
            commands::splash::splash_info,
            commands::splash::splash_status,
            commands::splash::splash_error,
            commands::splash::splash_quit,
            commands::splash::app_ready,
            commands::realnet::realnet_http,
            commands::realnet::realnet_secret_status,
            commands::realnet::realnet_secret_set,
            commands::realnet::realnet_mqtt_open,
            commands::realnet::realnet_mqtt_publish,
            commands::realnet::realnet_mqtt_subscribe,
            commands::realnet::realnet_mqtt_unsubscribe,
            commands::realnet::realnet_mqtt_close,
            commands::hardware::hw_list_ports,
            commands::hardware::hw_upload,
            commands::hardware::hw_serial_open,
            commands::hardware::hw_serial_write,
            commands::hardware::hw_serial_reset,
            commands::hardware::hw_serial_close,
        ])
        .build(context)
        .expect("error while building Cirku");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            commands::mcp::stop(app_handle);
            return;
        }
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
