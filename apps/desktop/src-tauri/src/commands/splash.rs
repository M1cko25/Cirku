//! Splash window (Phase 7.10, ADR-070). A small borderless window made first thing in `setup`,
//! showing a static page (`public/splash.html`, no bundle to load). The main window starts hidden;
//! the frontend calls `app_ready` once it has mounted, and this module keeps the splash up for at
//! least 0.8 s, shows the main window, fades the splash out and closes it.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const MIN_SPLASH: Duration = Duration::from_millis(800);
const FADE: Duration = Duration::from_millis(200);
/// If the frontend never reports ready (a crash on start), show the main window anyway.
const WATCHDOG: Duration = Duration::from_secs(30);

pub struct SplashState {
    started: Instant,
    status: Mutex<String>,
    error: Mutex<Option<String>>,
}

impl Default for SplashState {
    fn default() -> Self {
        Self {
            started: Instant::now(),
            status: Mutex::new("Starting…".into()),
            error: Mutex::new(None),
        }
    }
}

/// Runs the JS `window.__cirkuSplash.<call>` in the splash page, if it is open.
fn splash_eval(app: &AppHandle, call: &str) {
    if let Some(w) = app.get_webview_window("splash") {
        let _ = w.eval(format!(
            "window.__cirkuSplash && window.__cirkuSplash.{call}"
        ));
    }
}

fn show_main_and_close_splash(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
}

/// True when the app runs under WebDriver tests (`e2e/wdio.conf.mjs` sets `CIRKU_E2E=1`, which
/// tauri-driver and the native driver pass on to the app). A second window confuses the driver,
/// so the splash is left out there.
fn under_e2e() -> bool {
    std::env::var_os("CIRKU_E2E").is_some_and(|v| v == "1")
        // msedgedriver always passes --enable-automation to WebView2.
        || std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
            .is_ok_and(|v| v.contains("--enable-automation"))
}

/// The Chromium flags wry uses when a window sets none (wry `webview2::create_environment`).
const WRY_DEFAULT_BROWSER_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

/// WebView2 ignores `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` when the app passes its own
/// browser arguments, and wry always does. So msedgedriver's `--remote-debugging-port` never
/// reached the webview and WebDriver could not attach ("DevToolsActivePort file doesn't exist").
/// When the variable is set, add it after wry's defaults for every window.
/// All webviews of one app share a WebView2 environment, so the splash gets the same flags.
pub fn apply_env_browser_args(config: &mut tauri::Config) {
    let Some(args) = env_browser_args() else {
        return;
    };
    for window in &mut config.app.windows {
        window.additional_browser_args = Some(args.clone());
    }
}

fn env_browser_args() -> Option<String> {
    if !cfg!(windows) {
        return None;
    }
    let extra = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok()?;
    let extra = extra.trim();
    (!extra.is_empty()).then(|| format!("{WRY_DEFAULT_BROWSER_ARGS} {extra}"))
}

/// Creates the splash window. If that fails (or under e2e tests) the main window is shown
/// straight away.
pub fn open(app: &AppHandle) {
    if under_e2e() {
        show_main_and_close_splash(app);
        return;
    }
    let builder = WebviewWindowBuilder::new(app, "splash", WebviewUrl::App("splash.html".into()))
        .title("Cirku")
        .inner_size(480.0, 300.0)
        .center()
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true);
    // Rounded corners need a transparent window; macOS needs a private API for that, so it gets
    // a plain rectangle.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.transparent(true).shadow(false);
    let builder = match env_browser_args() {
        Some(args) => builder.additional_browser_args(&args),
        None => builder,
    };

    if builder.build().is_err() {
        show_main_and_close_splash(app);
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(WATCHDOG);
        if handle.get_webview_window("splash").is_some() {
            show_main_and_close_splash(&handle);
        }
    });
}

#[tauri::command]
pub fn splash_info(app: AppHandle) -> serde_json::Value {
    let state = app.state::<SplashState>();
    serde_json::json!({
        "version": app.package_info().version.to_string(),
        "status": state.status.lock().map(|s| s.clone()).unwrap_or_default(),
        "error": state.error.lock().ok().and_then(|e| e.clone()),
    })
}

/// One grey status line, and a progress bar when `progress` (0..1) is known.
#[tauri::command]
pub fn splash_status(app: AppHandle, text: String, progress: Option<f64>) {
    if let Ok(mut s) = app.state::<SplashState>().status.lock() {
        *s = text.clone();
    }
    let text_js = serde_json::to_string(&text).unwrap_or_else(|_| "\"\"".into());
    let progress_js = progress.map_or("null".to_string(), |p| p.clamp(0.0, 1.0).to_string());
    splash_eval(&app, &format!("status({text_js}, {progress_js})"));
}

/// Status from Rust code (the first-launch compiler copy, 2.11). Does nothing once the splash is closed.
pub fn report_progress(app: &AppHandle, text: &str, progress: f64) {
    if app.get_webview_window("splash").is_some() {
        splash_status(app.clone(), text.to_string(), Some(progress));
    }
}

/// The start failed: the splash shows the message with "Copy details" and "Quit".
#[tauri::command]
pub fn splash_error(app: AppHandle, message: String) {
    if let Ok(mut e) = app.state::<SplashState>().error.lock() {
        *e = Some(message.clone());
    }
    let js = serde_json::to_string(&message).unwrap_or_else(|_| "\"\"".into());
    splash_eval(&app, &format!("error({js})"));
}

#[tauri::command]
pub fn splash_quit(app: AppHandle) {
    app.exit(0);
}

/// The main window has mounted: wait out the minimum splash time, show it, fade and close.
/// Returns at once; the work runs on its own thread so no async runtime is needed.
#[tauri::command]
pub fn app_ready(app: AppHandle) {
    let started = app.state::<SplashState>().started;
    std::thread::spawn(move || {
        if let Some(rest) = MIN_SPLASH.checked_sub(started.elapsed()) {
            std::thread::sleep(rest);
        }
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.show();
            let _ = main.set_focus();
        }
        splash_eval(&app, "fade()");
        std::thread::sleep(FADE);
        if let Some(splash) = app.get_webview_window("splash") {
            let _ = splash.close();
        }
    });
}
