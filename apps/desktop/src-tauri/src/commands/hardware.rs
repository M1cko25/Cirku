//! Real boards over USB (Phase 8 steps 8.8–8.12, ADR-085, `vault/06 Design/Real Boards USB v1.md`).
//!
//! - `hw_list_ports`: ports and the board on them, from `arduino-cli board list` (falls back to
//!   the `serialport` crate's list when arduino-cli can't run).
//! - `hw_upload`: a real build with arduino-cli (`--build-path`), then `arduino-cli upload
//!   --input-dir` (avrdude, UF2 or esptool come with the board cores). Progress on
//!   `cirku://hw-upload`.
//! - `hw_serial_*`: the Serial Monitor reading a real port, data on `cirku://hw-serial`.
//!
//! All of these are user-only: they are not MCP tools and the AI can't call them.

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_shell::process::CommandEvent;
use tauri_plugin_shell::ShellExt;

use super::compile::{
    compute_source_hash, core_for_fqbn, detect_installed_core_version, ensure_avr_toolchain_sync,
    extract_basename, find_bundled_arduino_libraries, parse_gcc_diagnostics, short_hash,
    validate_fqbn, CompileDiagnostic,
};
use super::esp32_hal::is_esp32_hal_fqbn;
use super::toolchain_dirs;

pub const HW_UPLOAD_EVENT: &str = "cirku://hw-upload";
pub const HW_SERIAL_EVENT: &str = "cirku://hw-serial";

/// The FQBN a real ESP32 DevKit is built for (the sim uses the Cirku HAL FQBN instead).
pub const ESP32_REAL_FQBN: &str = "esp32:esp32:esp32";

// ---------------------------------------------------------------------------------------------
// Port list
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HwPort {
    pub address: String,
    pub label: String,
    pub protocol: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_fqbn: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_name: Option<String>,
}

fn json_str(v: &serde_json::Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Parses `arduino-cli board list --format json`. arduino-cli 1.x prints
/// `{"detected_ports":[{"port":{...},"matching_boards":[...]}]}`; 0.x printed the array alone.
pub fn parse_board_list(json: &str) -> Vec<HwPort> {
    let Ok(root) = serde_json::from_str::<serde_json::Value>(json) else {
        return Vec::new();
    };
    let entries = root
        .get("detected_ports")
        .and_then(|v| v.as_array())
        .or_else(|| root.as_array())
        .cloned()
        .unwrap_or_default();
    let mut out = Vec::new();
    for entry in entries {
        let Some(port) = entry.get("port") else {
            continue;
        };
        let Some(address) = json_str(port, "address") else {
            continue;
        };
        let protocol = json_str(port, "protocol").unwrap_or_else(|| "serial".to_string());
        // Only serial ports can be uploaded to or monitored here (not network OTA ports).
        if protocol != "serial" {
            continue;
        }
        let props = port.get("properties").cloned().unwrap_or_default();
        let board = entry
            .get("matching_boards")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .cloned();
        let detected_name = board.as_ref().and_then(|b| json_str(b, "name"));
        let label = match &detected_name {
            Some(name) => format!("{address} · {name}"),
            None => match json_str(port, "protocol_label") {
                Some(pl) => format!("{address} · {pl}"),
                None => address.clone(),
            },
        };
        out.push(HwPort {
            label,
            protocol,
            vid: json_str(&props, "vid"),
            pid: json_str(&props, "pid"),
            detected_fqbn: board.as_ref().and_then(|b| json_str(b, "fqbn")),
            detected_name,
            address,
        });
    }
    out.sort_by(|a, b| a.address.cmp(&b.address));
    out
}

fn ports_from_serialport_crate() -> Vec<HwPort> {
    let Ok(list) = serialport::available_ports() else {
        return Vec::new();
    };
    let mut out: Vec<HwPort> = list
        .into_iter()
        .map(|p| {
            let (vid, pid, product) = match &p.port_type {
                serialport::SerialPortType::UsbPort(u) => (
                    Some(format!("0x{:04x}", u.vid)),
                    Some(format!("0x{:04x}", u.pid)),
                    u.product.clone(),
                ),
                _ => (None, None, None),
            };
            HwPort {
                label: match product {
                    Some(prod) => format!("{} · {prod}", p.port_name),
                    None => p.port_name.clone(),
                },
                address: p.port_name,
                protocol: "serial".to_string(),
                vid,
                pid,
                detected_fqbn: None,
                detected_name: None,
            }
        })
        .collect();
    out.sort_by(|a, b| a.address.cmp(&b.address));
    out
}

async fn arduino_cli_config(app: &AppHandle) -> Result<PathBuf, String> {
    let handle = app.clone();
    let (status, cfg) =
        tauri::async_runtime::spawn_blocking(move || ensure_avr_toolchain_sync(&handle))
            .await
            .map_err(|e| format!("Toolchain setup task failed: {e}"))??;
    if !status.ready {
        return Err(status
            .error
            .unwrap_or_else(|| "The Arduino compiler is not ready.".to_string()));
    }
    Ok(cfg)
}

/// Extra ports from `CIRKU_EXTRA_SERIAL_PORTS` (comma-separated). The e2e test uses it for a
/// virtual serial pair (socat), which arduino-cli doesn't list. Unset in normal use.
pub fn extra_ports_from_env(value: Option<&str>) -> Vec<HwPort> {
    value
        .unwrap_or_default()
        .split(',')
        .filter_map(|p| validate_port(p).ok())
        .map(|address| HwPort {
            label: format!("{address} · Virtual serial port"),
            address,
            protocol: "serial".to_string(),
            vid: None,
            pid: None,
            detected_fqbn: None,
            detected_name: None,
        })
        .collect()
}

#[tauri::command]
pub async fn hw_list_ports(app: AppHandle) -> Result<Vec<HwPort>, String> {
    let mut ports = list_ports_detected(&app).await;
    let extra = std::env::var("CIRKU_EXTRA_SERIAL_PORTS").ok();
    for p in extra_ports_from_env(extra.as_deref()) {
        if !ports.iter().any(|q| q.address == p.address) {
            ports.push(p);
        }
    }
    Ok(ports)
}

async fn list_ports_detected(app: &AppHandle) -> Vec<HwPort> {
    if let Ok(cfg) = arduino_cli_config(app).await {
        if let Ok(cmd) = app.shell().sidecar("arduino-cli") {
            let output = cmd
                .args([
                    "--config-file",
                    &cfg.to_string_lossy(),
                    "board",
                    "list",
                    "--format",
                    "json",
                ])
                .output()
                .await;
            if let Ok(output) = output {
                if output.status.success() {
                    return parse_board_list(&String::from_utf8_lossy(&output.stdout));
                }
            }
        }
    }
    tauri::async_runtime::spawn_blocking(ports_from_serialport_crate)
        .await
        .unwrap_or_default()
}

// ---------------------------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HwUploadRequest {
    pub upload_id: String,
    pub fqbn: String,
    pub source: String,
    pub sketch_name: Option<String>,
    pub port: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HwUploadProgress {
    pub upload_id: String,
    pub phase: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub percent: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HwUploadResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_kind: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub diagnostics: Vec<CompileDiagnostic>,
    pub log: String,
}

impl HwUploadResult {
    fn fail(kind: &'static str, message: impl Into<String>, log: String) -> Self {
        Self {
            ok: false,
            error_kind: Some(kind),
            message: Some(message.into()),
            diagnostics: Vec::new(),
            log,
        }
    }
}

/// The FQBN to build for real hardware: the Cirku ESP32 HAL FQBN becomes the official core's.
pub fn real_fqbn(fqbn: &str) -> String {
    if is_esp32_hal_fqbn(fqbn) {
        ESP32_REAL_FQBN.to_string()
    } else {
        fqbn.to_string()
    }
}

/// A port name is passed to arduino-cli as one argument; still refuse anything odd.
pub fn validate_port(port: &str) -> Result<String, String> {
    let p = port.trim();
    let ok = !p.is_empty()
        && p.len() <= 128
        && !p.starts_with('-')
        && p.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '\\' | '.' | '_' | '-' | ':'));
    if ok {
        Ok(p.to_string())
    } else {
        Err(format!("Invalid port: \"{port}\""))
    }
}

/// The last percentage in a chunk of uploader output ("Writing | #### | 63%", "(45 %)").
pub fn parse_percent(text: &str) -> Option<u8> {
    let bytes = text.as_bytes();
    let mut found = None;
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let mut j = i;
            while j > 0 && bytes[j - 1] == b' ' {
                j -= 1;
            }
            let end = j;
            while j > 0 && bytes[j - 1].is_ascii_digit() && end - j < 3 {
                j -= 1;
            }
            if j < end {
                if let Ok(n) = text[j..end].parse::<u16>() {
                    if n <= 100 {
                        found = Some(n as u8);
                    }
                }
            }
        }
        i += 1;
    }
    found
}

/// Sorts an upload failure into the kinds the UI explains in plain words.
pub fn classify_upload_error(log: &str) -> &'static str {
    let l = log.to_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|n| l.contains(n));
    if has(&["permission denied", "eacces"]) {
        "permission"
    } else if has(&[
        "access is denied",
        "resource busy",
        "device or resource busy",
        "port is busy",
        "in use",
    ]) {
        "busy"
    } else if has(&[
        "no such file or directory",
        "cannot find the file specified",
        "could not find the specified",
        "port not found",
        "no device found on",
        "could not open port",
        "can't open device",
    ]) {
        "no_port"
    } else if has(&[
        "not in sync",
        "not responding",
        "failed to connect to",
        "timed out waiting for packet",
        "no serial data received",
        "wrong boot mode",
        "unable to find a valid",
    ]) {
        "no_answer"
    } else {
        "other"
    }
}

fn emit_upload(
    app: &AppHandle,
    id: &str,
    phase: &'static str,
    percent: Option<u8>,
    msg: Option<String>,
) {
    let _ = app.emit(
        HW_UPLOAD_EVENT,
        HwUploadProgress {
            upload_id: id.to_string(),
            phase,
            percent,
            message: msg,
        },
    );
}

fn compiler_errors_from_json(stdout: &str, stderr: &str) -> String {
    let mut combined = stderr.to_string();
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(stdout) {
        for err in [
            v.get("builder_result").and_then(|b| b.get("compiler_err")),
            v.get("compiler_err"),
            v.get("error"),
        ]
        .into_iter()
        .flatten()
        .filter_map(|x| x.as_str())
        {
            if !err.is_empty() && !combined.contains(err) {
                if !combined.is_empty() {
                    combined.push('\n');
                }
                combined.push_str(err);
            }
        }
    }
    combined
}

#[tauri::command]
pub async fn hw_upload(
    app: AppHandle,
    state: State<'_, HardwareState>,
    request: HwUploadRequest,
) -> Result<HwUploadResult, String> {
    let id = request.upload_id.clone();
    let fqbn = real_fqbn(&validate_fqbn(&request.fqbn)?);
    let port = validate_port(&request.port)?;

    emit_upload(
        &app,
        &id,
        "compiling",
        Some(0),
        Some("Compiling for real hardware…".into()),
    );

    let cfg = match arduino_cli_config(&app).await {
        Ok(c) => c,
        Err(e) => {
            emit_upload(&app, &id, "error", None, Some(e.clone()));
            return Ok(HwUploadResult::fail("other", e, String::new()));
        }
    };

    if let Some(spec) = core_for_fqbn(&fqbn).filter(|s| !s.bundled) {
        let data_dir = toolchain_dirs::arduino_data_dir(&app)?;
        if detect_installed_core_version(&data_dir, spec.vendor, spec.arch).is_none() {
            emit_upload(&app, &id, "error", None, Some(spec.id.to_string()));
            return Ok(HwUploadResult::fail("core_missing", spec.id, String::new()));
        }
    }

    // Build folder: separate from the sim's cache so a real ESP32 build never mixes with HAL output.
    let sketch_file = request
        .sketch_name
        .as_deref()
        .map(|s| extract_basename(s, "sketch.ino"))
        .filter(|s| s.ends_with(".ino"))
        .unwrap_or_else(|| "sketch.ino".to_string());
    let hash = compute_source_hash(&fqbn, "upload", &request.source);
    let root = toolchain_dirs::build_root(&app)?.join(format!("hw-{}", short_hash(&hash)));
    let stem = sketch_file
        .strip_suffix(".ino")
        .unwrap_or("sketch")
        .to_string();
    let sketch_dir = root.join(&stem);
    let out_dir = root.join("out");
    fs::create_dir_all(&sketch_dir).map_err(|e| format!("Failed to create build dir: {e}"))?;
    fs::create_dir_all(&out_dir).map_err(|e| format!("Failed to create build dir: {e}"))?;
    fs::write(sketch_dir.join(&sketch_file), &request.source)
        .map_err(|e| format!("Failed to write sketch: {e}"))?;

    let mut args = vec![
        "--config-file".to_string(),
        cfg.to_string_lossy().to_string(),
        "compile".to_string(),
        "--fqbn".to_string(),
        fqbn.clone(),
        "--build-path".to_string(),
        out_dir.to_string_lossy().to_string(),
        "--format".to_string(),
        "json".to_string(),
    ];
    if let Some(libs) = find_bundled_arduino_libraries(&app) {
        args.push("--libraries".to_string());
        args.push(libs.to_string_lossy().to_string());
    }
    args.push(sketch_dir.to_string_lossy().to_string());

    let compiled = app
        .shell()
        .sidecar("arduino-cli")
        .map_err(|e| format!("Failed to locate arduino-cli sidecar: {e}"))?
        .args(args)
        .output()
        .await
        .map_err(|e| format!("Failed to run arduino-cli: {e}"))?;
    let c_out = String::from_utf8_lossy(&compiled.stdout).to_string();
    let c_err = String::from_utf8_lossy(&compiled.stderr).to_string();
    if !compiled.status.success() {
        let errors = compiler_errors_from_json(&c_out, &c_err);
        let diagnostics = parse_gcc_diagnostics(&errors, &sketch_file);
        let message = if is_esp32_hal_fqbn(&request.fqbn) {
            "This sketch builds in the simulator but not for the real ESP32.".to_string()
        } else {
            "The sketch did not compile for the real board.".to_string()
        };
        emit_upload(&app, &id, "error", None, Some(message.clone()));
        return Ok(HwUploadResult {
            ok: false,
            error_kind: Some("compile"),
            message: Some(message),
            diagnostics,
            log: errors,
        });
    }

    // Only one app can hold a port: close our own Serial Monitor session on it first.
    state.close_port(&app, &port);

    emit_upload(
        &app,
        &id,
        "uploading",
        Some(0),
        Some(format!("Uploading to {port}…")),
    );
    let (mut rx, _child) = app
        .shell()
        .sidecar("arduino-cli")
        .map_err(|e| format!("Failed to locate arduino-cli sidecar: {e}"))?
        .args([
            "--config-file".to_string(),
            cfg.to_string_lossy().to_string(),
            "upload".to_string(),
            "--fqbn".to_string(),
            fqbn,
            "--port".to_string(),
            port.clone(),
            "--input-dir".to_string(),
            out_dir.to_string_lossy().to_string(),
            "--verbose".to_string(),
            sketch_dir.to_string_lossy().to_string(),
        ])
        .spawn()
        .map_err(|e| format!("Failed to run arduino-cli: {e}"))?;

    let mut log = String::new();
    let mut code: Option<i32> = None;
    let mut last_pct: Option<u8> = None;
    while let Some(event) = rx.recv().await {
        let chunk = match event {
            CommandEvent::Stdout(b) | CommandEvent::Stderr(b) => {
                String::from_utf8_lossy(&b).to_string()
            }
            CommandEvent::Error(e) => e,
            CommandEvent::Terminated(t) => {
                code = t.code;
                break;
            }
            _ => continue,
        };
        log.push_str(&chunk);
        if !chunk.ends_with('\n') {
            log.push('\n');
        }
        if let Some(p) = parse_percent(&chunk) {
            if last_pct != Some(p) {
                last_pct = Some(p);
                emit_upload(&app, &id, "uploading", Some(p), None);
            }
        }
    }

    if code == Some(0) {
        let msg = format!("Uploaded to {port}");
        emit_upload(&app, &id, "done", Some(100), Some(msg.clone()));
        return Ok(HwUploadResult {
            ok: true,
            error_kind: None,
            message: Some(msg),
            diagnostics: Vec::new(),
            log,
        });
    }
    let kind = classify_upload_error(&log);
    let message = upload_error_message(kind, &port);
    emit_upload(&app, &id, "error", None, Some(message.clone()));
    Ok(HwUploadResult::fail(kind, message, log))
}

pub fn upload_error_message(kind: &str, port: &str) -> String {
    match kind {
        "busy" => format!("{port} is in use by another app (Arduino IDE, a serial monitor?). Close it and try again."),
        "permission" => format!("Cirku can't open {port}. Add yourself to the dialout group, then log out and in."),
        "no_port" => format!("{port} was not found. Is the board still plugged in?"),
        "no_answer" => "The board didn't answer. Check the board type and port. For ESP32, hold BOOT while the upload starts.".to_string(),
        _ => "The upload failed. Show details for the uploader's log.".to_string(),
    }
}

// ---------------------------------------------------------------------------------------------
// Serial Monitor on a real port
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HwSerialEvent {
    pub session_id: String,
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
}

struct SerialSession {
    port: String,
    stop: Arc<AtomicBool>,
    writer: Arc<Mutex<Box<dyn serialport::SerialPort>>>,
}

#[derive(Default)]
pub struct HardwareState {
    sessions: Mutex<HashMap<String, SerialSession>>,
    next_id: AtomicU64,
}

impl HardwareState {
    fn new_id(&self) -> String {
        format!("hw-{}", self.next_id.fetch_add(1, Ordering::Relaxed) + 1)
    }

    /// Stops every session on `port` and tells the UI (`closed`).
    fn close_port(&self, app: &AppHandle, port: &str) {
        let closed: Vec<String> = {
            let mut map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            let ids: Vec<String> = map
                .iter()
                .filter(|(_, s)| s.port == port)
                .map(|(id, _)| id.clone())
                .collect();
            for id in &ids {
                if let Some(s) = map.remove(id) {
                    s.stop.store(true, Ordering::Relaxed);
                }
            }
            ids
        };
        for id in closed {
            let _ = app.emit(
                HW_SERIAL_EVENT,
                HwSerialEvent {
                    session_id: id,
                    kind: "closed",
                    data: None,
                },
            );
        }
        if !port.is_empty() {
            // Give the reader thread time to drop its handle before the uploader opens the port.
            thread::sleep(Duration::from_millis(150));
        }
    }

    fn writer(&self, id: &str) -> Result<Arc<Mutex<Box<dyn serialport::SerialPort>>>, String> {
        let map = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        map.get(id)
            .map(|s| s.writer.clone())
            .ok_or_else(|| "This serial session is closed.".to_string())
    }
}

/// Reads `port` until `stop` is set or the port fails; calls `sink(kind, data)`.
/// Kept free of Tauri so it can be tested with a pseudo-terminal pair.
pub fn run_serial_reader(
    mut port: Box<dyn serialport::SerialPort>,
    stop: Arc<AtomicBool>,
    mut sink: impl FnMut(&'static str, Option<String>),
) {
    let mut buf = [0u8; 1024];
    // Bytes of a UTF-8 character split across two reads.
    let mut pending: Vec<u8> = Vec::new();
    while !stop.load(Ordering::Relaxed) {
        match port.read(&mut buf) {
            Ok(0) => continue,
            Ok(n) => {
                pending.extend_from_slice(&buf[..n]);
                let valid = match std::str::from_utf8(&pending) {
                    Ok(_) => pending.len(),
                    Err(e) if e.error_len().is_none() => e.valid_up_to(),
                    Err(_) => pending.len(),
                };
                if valid > 0 {
                    let text = String::from_utf8_lossy(&pending[..valid]).to_string();
                    pending.drain(..valid);
                    sink("data", Some(text));
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => continue,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => {
                if !stop.load(Ordering::Relaxed) {
                    sink("error", Some(format!("Disconnected: {e}")));
                }
                break;
            }
        }
    }
    sink("closed", None);
}

pub fn open_port(port: &str, baud: u32) -> Result<Box<dyn serialport::SerialPort>, String> {
    serialport::new(port, baud)
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|e| {
            let text = e.to_string();
            let kind = classify_upload_error(&text);
            match kind {
                "other" => format!("Can't open {port}: {text}"),
                _ => upload_error_message(kind, port),
            }
        })
}

pub const ALLOWED_BAUDS: [u32; 12] = [
    300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000,
];

#[tauri::command]
pub async fn hw_serial_open(app: AppHandle, port: String, baud: u32) -> Result<String, String> {
    let port_name = validate_port(&port)?;
    if !ALLOWED_BAUDS.contains(&baud) && baud != 500000 && baud != 921600 {
        return Err(format!("Unsupported baud rate {baud}"));
    }
    let name = port_name.clone();
    let port = tauri::async_runtime::spawn_blocking(move || open_port(&name, baud))
        .await
        .map_err(|e| format!("Serial task failed: {e}"))??;
    let writer = port
        .try_clone()
        .map_err(|e| format!("Can't use {port_name}: {e}"))?;

    let state = app.state::<HardwareState>();
    let id = state.new_id();
    let stop = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
        map.insert(
            id.clone(),
            SerialSession {
                port: port_name,
                stop: stop.clone(),
                writer: Arc::new(Mutex::new(writer)),
            },
        );
    }
    let handle = app.clone();
    let sid = id.clone();
    thread::spawn(move || {
        run_serial_reader(port, stop, |kind, data| {
            if kind == "closed" {
                // A session closed by `close_port` already said so.
                let st = handle.state::<HardwareState>();
                let removed = st
                    .sessions
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&sid)
                    .is_some();
                if !removed {
                    return;
                }
            }
            let _ = handle.emit(
                HW_SERIAL_EVENT,
                HwSerialEvent {
                    session_id: sid.clone(),
                    kind,
                    data,
                },
            );
        });
    });
    Ok(id)
}

#[tauri::command]
pub async fn hw_serial_write(
    state: State<'_, HardwareState>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let writer = state.writer(&session_id)?;
    let mut w = writer.lock().unwrap_or_else(|e| e.into_inner());
    w.write_all(data.as_bytes())
        .and_then(|_| w.flush())
        .map_err(|e| format!("Couldn't send: {e}"))
}

/// Pulses DTR (and RTS) low then high: resets Uno-style boards and most ESP32 DevKits.
#[tauri::command]
pub async fn hw_serial_reset(
    state: State<'_, HardwareState>,
    session_id: String,
) -> Result<(), String> {
    let writer = state.writer(&session_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut w = writer.lock().unwrap_or_else(|e| e.into_inner());
        let _ = w.write_request_to_send(true);
        w.write_data_terminal_ready(false)
            .map_err(|e| format!("Couldn't reset the board: {e}"))?;
        thread::sleep(Duration::from_millis(120));
        let _ = w.write_request_to_send(false);
        w.write_data_terminal_ready(true)
            .map_err(|e| format!("Couldn't reset the board: {e}"))
    })
    .await
    .map_err(|e| format!("Serial task failed: {e}"))?
}

#[tauri::command]
pub async fn hw_serial_close(
    state: State<'_, HardwareState>,
    session_id: String,
) -> Result<(), String> {
    let map = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(s) = map.get(&session_id) {
        // The reader thread removes the entry and emits `closed` once it has let go of the port.
        s.stop.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_board_list_v1() {
        let json = r#"{"detected_ports":[
          {"matching_boards":[{"name":"Arduino Uno","fqbn":"arduino:avr:uno"}],
           "port":{"address":"COM5","label":"COM5","protocol":"serial","protocol_label":"Serial Port (USB)",
                   "properties":{"pid":"0x0043","vid":"0x2341","serialNumber":"X"}}},
          {"port":{"address":"/dev/ttyUSB0","label":"/dev/ttyUSB0","protocol":"serial","protocol_label":"Serial Port (USB)",
                   "properties":{"pid":"0x7523","vid":"0x1A86"}}},
          {"port":{"address":"192.168.1.5","protocol":"network","label":"esp"}}
        ]}"#;
        let ports = parse_board_list(json);
        assert_eq!(ports.len(), 2);
        assert_eq!(ports[0].address, "/dev/ttyUSB0");
        assert_eq!(ports[0].label, "/dev/ttyUSB0 · Serial Port (USB)");
        assert_eq!(ports[0].vid.as_deref(), Some("0x1A86"));
        assert_eq!(ports[0].detected_fqbn, None);
        assert_eq!(ports[1].label, "COM5 · Arduino Uno");
        assert_eq!(ports[1].detected_fqbn.as_deref(), Some("arduino:avr:uno"));
    }

    #[test]
    fn parses_board_list_v0_and_garbage() {
        let json = r#"[{"port":{"address":"COM3","protocol":"serial"},"matching_boards":[]}]"#;
        let ports = parse_board_list(json);
        assert_eq!(ports.len(), 1);
        assert_eq!(ports[0].label, "COM3");
        assert!(parse_board_list("not json").is_empty());
        assert!(parse_board_list("{}").is_empty());
    }

    #[test]
    fn reads_extra_ports_from_env() {
        let ports = extra_ports_from_env(Some("/tmp/cirku-tty0, --bad ,COM9"));
        let names: Vec<_> = ports.iter().map(|p| p.address.as_str()).collect();
        assert_eq!(names, ["/tmp/cirku-tty0", "COM9"]);
        assert!(extra_ports_from_env(None).is_empty());
    }

    #[test]
    fn maps_hal_fqbn_to_real_esp32() {
        assert_eq!(real_fqbn("cirku:esp32hal:devkit"), ESP32_REAL_FQBN);
        assert_eq!(real_fqbn("arduino:avr:uno"), "arduino:avr:uno");
    }

    #[test]
    fn validates_ports() {
        assert!(validate_port("COM5").is_ok());
        assert!(validate_port("/dev/ttyUSB0").is_ok());
        assert!(validate_port("/dev/cu.usbserial-1410").is_ok());
        assert!(validate_port("--config-file=x").is_err());
        assert!(validate_port("COM5; rm -rf").is_err());
        assert!(validate_port("").is_err());
    }

    #[test]
    fn reads_progress_percent() {
        assert_eq!(
            parse_percent("Writing | ################ | 63% 0.50s"),
            Some(63)
        );
        assert_eq!(parse_percent("Writing at 0x00010000... (45 %)"), Some(45));
        assert_eq!(parse_percent("a 10% b 100%"), Some(100));
        assert_eq!(parse_percent("no numbers %"), None);
        // At most three digits are read: "234" is over 100, so nothing.
        assert_eq!(parse_percent("1234%"), None);
    }

    #[test]
    fn classifies_upload_errors() {
        assert_eq!(
            classify_upload_error(
                "avrdude: ser_open(): can't open device \"/dev/ttyACM0\": Permission denied"
            ),
            "permission"
        );
        assert_eq!(
            classify_upload_error(
                "avrdude: ser_open(): can't open device \"\\\\.\\COM5\": Access is denied."
            ),
            "busy"
        );
        assert_eq!(
            classify_upload_error("avrdude: stk500_recv(): programmer is not responding"),
            "no_answer"
        );
        assert_eq!(
            classify_upload_error(
                "A fatal error occurred: Failed to connect to ESP32: No serial data received."
            ),
            "no_answer"
        );
        assert_eq!(classify_upload_error("avrdude: ser_open(): can't open device \"/dev/ttyUSB9\": No such file or directory"), "no_port");
        assert_eq!(classify_upload_error("something else"), "other");
    }

    #[cfg(unix)]
    #[test]
    fn serial_reader_passes_data_and_stops() {
        use serialport::SerialPort;
        use std::sync::mpsc;
        let (mut master, slave) = serialport::TTYPort::pair().expect("pty pair");
        let mut slave = slave;
        slave.set_timeout(Duration::from_millis(50)).unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let (tx, rx) = mpsc::channel::<(&'static str, Option<String>)>();
        let s2 = stop.clone();
        let reader = thread::spawn(move || {
            run_serial_reader(Box::new(slave), s2, move |k, d| {
                let _ = tx.send((k, d));
            })
        });
        // "é" split across two writes must come out whole.
        master.write_all(b"hello \xc3").unwrap();
        master.flush().unwrap();
        thread::sleep(Duration::from_millis(150));
        master.write_all(b"\xa9\n").unwrap();
        master.flush().unwrap();
        let mut text = String::new();
        let deadline = std::time::Instant::now() + Duration::from_secs(3);
        while !text.contains('\n') && std::time::Instant::now() < deadline {
            if let Ok((kind, data)) = rx.recv_timeout(Duration::from_millis(200)) {
                assert_eq!(kind, "data");
                text.push_str(&data.unwrap());
            }
        }
        assert_eq!(text, "hello é\n");
        stop.store(true, Ordering::Relaxed);
        reader.join().unwrap();
        let rest: Vec<_> = rx.try_iter().collect();
        assert_eq!(rest.last().map(|r| r.0), Some("closed"));
    }

    #[test]
    fn upload_errors_read_plainly() {
        assert!(upload_error_message("busy", "COM5").starts_with("COM5 is in use"));
        assert!(upload_error_message("permission", "/dev/ttyUSB0").contains("dialout"));
        assert!(upload_error_message("no_answer", "COM5").contains("BOOT"));
    }
}
