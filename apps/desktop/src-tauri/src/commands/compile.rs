use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_shell::ShellExt;

use super::bundle_archive;
use super::esp32_hal::{compile_esp32_hal_sketch, is_esp32_hal_fqbn};
use super::toolchain_dirs::{
    self, clean_interrupted_core, core_state, installing_marker, CoreState, InstallGuard,
};
use super::zig_toolchain::{self, ZIG_CORE_ID};

pub const TOOLCHAIN_PROGRESS_EVENT: &str = "toolchain://progress";

const ADDITIONAL_BOARD_URLS: &[&str] = &[
    "https://espressif.github.io/arduino-esp32/package_esp32_index.json",
    "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolchainStatus {
    pub ready: bool,
    pub avr_version: Option<String>,
    pub cli_version: Option<String>,
    pub offline: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolchainProgress {
    pub stage: String,
    pub percent: u8,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledCoreInfo {
    pub id: String,
    pub name: String,
    pub version: Option<String>,
    pub installed: bool,
    pub size_bytes: u64,
    pub bundled: bool,
    pub approx_download_mb: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct KnownCoreSpec {
    pub id: &'static str,
    pub vendor: &'static str,
    pub arch: &'static str,
    pub name: &'static str,
    pub bundled: bool,
    pub approx_download_mb: u32,
    /// Exact core version installed on first use (`None` = latest from the index).
    pub pinned_version: Option<&'static str>,
}

const KNOWN_CORES: &[KnownCoreSpec] = &[
    KnownCoreSpec {
        id: "arduino:avr",
        vendor: "arduino",
        arch: "avr",
        name: "Arduino AVR Boards",
        bundled: true,
        approx_download_mb: 145,
        pinned_version: None,
    },
    KnownCoreSpec {
        id: "esp32:esp32",
        vendor: "esp32",
        arch: "esp32",
        // The simulator builds ESP32 sketches with Zig (ADR-052); this core is only for uploading
        // to a real ESP32 over USB (ADR-085), downloaded on first upload.
        name: "ESP32 Boards (for uploading to a real ESP32)",
        bundled: false,
        approx_download_mb: 300,
        pinned_version: None,
    },
    KnownCoreSpec {
        id: "rp2040:rp2040",
        vendor: "rp2040",
        arch: "rp2040",
        name: "Raspberry Pi Pico / RP2040",
        bundled: false,
        // 3.9.5 is the last arduino-pico release without the RP2350 RISC-V toolchain (ADR-044):
        // ~210 MB download, ~710 MB installed.
        approx_download_mb: 210,
        pinned_version: Some("3.9.5"),
    },
];

/// Strictly allow only known Cirku board core identifiers (prevents CLI flag injection).
pub fn validate_core_id(core_id: &str) -> Result<&'static KnownCoreSpec, String> {
    let trimmed = core_id.trim();
    KNOWN_CORES
        .iter()
        .find(|spec| spec.id == trimmed)
        .ok_or_else(|| format!("Unsupported board core: \"{core_id}\""))
}

/// The known core an FQBN belongs to (`rp2040:rp2040:rpipico` → `rp2040:rp2040`).
pub fn core_for_fqbn(fqbn: &str) -> Option<&'static KnownCoreSpec> {
    let mut parts = fqbn.split(':');
    let vendor = parts.next()?;
    let arch = parts.next()?;
    KNOWN_CORES
        .iter()
        .find(|spec| spec.vendor == vendor && spec.arch == arch)
}

/// Error text for a compile that needs a download first; the UI matches the
/// `CORE_NOT_INSTALLED:` prefix (`compilerService.ts`) and opens the download dialog.
pub fn missing_core_error(core_id: &str, name: &str) -> String {
    format!("CORE_NOT_INSTALLED:{core_id}: {name} is not installed. Download it from Settings → Compilers.")
}

/// Build folders are named by the first 16 hex digits of the build hash (short paths on Windows).
pub fn short_hash(hash: &str) -> &str {
    &hash[..hash.len().min(16)]
}

pub fn compute_dir_size_bytes(dir: &Path) -> u64 {
    let mut total: u64 = 0;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                total = total.saturating_add(compute_dir_size_bytes(&path));
            } else if let Ok(meta) = entry.metadata() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

/// The installed version of a core, if its install finished (see `toolchain_dirs::core_state`).
pub fn detect_installed_core_version(data_dir: &Path, vendor: &str, arch: &str) -> Option<String> {
    match core_state(data_dir, vendor, arch) {
        CoreState::Installed(version) => Some(version),
        _ => None,
    }
}

fn inspect_core_info(data_dir: &Path, spec: &KnownCoreSpec) -> InstalledCoreInfo {
    let version = detect_installed_core_version(data_dir, spec.vendor, spec.arch);
    let installed = version.is_some();
    let size_bytes = if installed {
        compute_dir_size_bytes(&data_dir.join("packages").join(spec.vendor))
    } else {
        0
    };
    InstalledCoreInfo {
        id: spec.id.to_string(),
        name: spec.name.to_string(),
        version,
        installed,
        size_bytes,
        bundled: spec.bundled,
        approx_download_mb: spec.approx_download_mb,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompileDiagnostic {
    pub file: String,
    pub line: u32,
    pub column: u32,
    pub severity: String,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileSketchRequest {
    pub fqbn: String,
    pub source: String,
    pub sketch_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileSketchResult {
    pub success: bool,
    pub cached: bool,
    pub duration_ms: u64,
    pub hex: Option<String>,
    /// Base64 of the .uf2 image (RP2040 boards, which do not run Intel HEX; ADR-044).
    pub uf2_base64: Option<String>,
    /// Base64 of the WebAssembly module (ESP32 DevKit in HAL mode; ADR-046).
    pub wasm_base64: Option<String>,
    pub size_bytes: Option<u64>,
    pub diagnostics: Vec<CompileDiagnostic>,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
struct BundleMeta {
    cli: String,
    avr: String,
    #[serde(default)]
    triple: String,
}

/// Strictly validate an Arduino FQBN (e.g. `arduino:avr:uno` or `arduino:avr:nano:cpu=atmega328old`).
/// Prevents any CLI flag or path injection when constructing arduino-cli arguments in Rust.
pub fn validate_fqbn(fqbn: &str) -> Result<String, String> {
    let trimmed = fqbn.trim();
    if trimmed.is_empty() || trimmed.len() > 128 || trimmed.starts_with('-') {
        return Err(format!("Invalid FQBN: \"{fqbn}\""));
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() < 3 || parts.len() > 4 {
        return Err(format!("Invalid FQBN format: \"{fqbn}\""));
    }
    for (idx, part) in parts.iter().enumerate() {
        if part.is_empty() {
            return Err(format!("Empty segment in FQBN: \"{fqbn}\""));
        }
        let valid = part.chars().all(|c| {
            c.is_ascii_alphanumeric()
                || c == '_'
                || c == '-'
                || (idx == 3 && (c == '=' || c == ','))
        });
        if !valid {
            return Err(format!("Disallowed character in FQBN: \"{fqbn}\""));
        }
    }
    Ok(trimmed.to_string())
}

/// True for FQBNs whose firmware is a .uf2 image (Raspberry Pi Pico family).
pub fn fqbn_outputs_uf2(fqbn: &str) -> bool {
    fqbn.starts_with("rp2040:")
}

/// Standard base64 (RFC 4648, with padding).
pub fn encode_base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            ALPHABET[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            ALPHABET[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

/// Compute a deterministic SHA-256 hex digest for build caching.
pub fn compute_source_hash(fqbn: &str, avr_version: &str, source: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(fqbn.as_bytes());
    hasher.update(b"\0");
    hasher.update(avr_version.as_bytes());
    hasher.update(b"\0");
    hasher.update(source.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

/// Count total program bytes encoded in an Intel HEX string (record type 0x00 data records).
pub fn count_intel_hex_bytes(hex_text: &str) -> u64 {
    let mut total: u64 = 0;
    for raw_line in hex_text.lines() {
        let line = raw_line.trim();
        if !line.starts_with(':') || line.len() < 11 {
            continue;
        }
        let byte_count = u64::from_str_radix(&line[1..3], 16).unwrap_or(0);
        let record_type = u8::from_str_radix(&line[7..9], 16).unwrap_or(0xFF);
        if record_type == 0x00 {
            total += byte_count;
        }
    }
    total
}

/// Parse GCC / avr-gcc diagnostic lines such as:
/// `C:\...\sketch.ino:4:3: error: 'foo' was not declared in this scope`
pub fn parse_gcc_diagnostics(text: &str, default_file: &str) -> Vec<CompileDiagnostic> {
    let mut out = Vec::new();
    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(diag) = parse_single_gcc_line(line, default_file) {
            out.push(diag);
        }
    }
    out
}

fn parse_single_gcc_line(line: &str, default_file: &str) -> Option<CompileDiagnostic> {
    // Match `...:<line>:<col>: <severity>: <message>` or `...:<line>: <severity>: <message>`
    let (prefix, severity, message) = if let Some(idx) = line.find(": fatal error: ") {
        (
            &line[..idx],
            "error",
            line[idx + ": fatal error: ".len()..].trim(),
        )
    } else if let Some(idx) = line.find(": error: ") {
        (
            &line[..idx],
            "error",
            line[idx + ": error: ".len()..].trim(),
        )
    } else {
        let idx = line.find(": warning: ")?;
        (
            &line[..idx],
            "warning",
            line[idx + ": warning: ".len()..].trim(),
        )
    };

    if message.is_empty() {
        return None;
    }

    // Split trailing `:line:col` or `:line` from prefix (handles Windows `C:\...` drive colons).
    let mut segments = prefix.rsplitn(3, ':');
    let last = segments.next()?;
    let second = segments.next();
    let rest = segments.next();

    let (file_raw, line_num, col_num) = match (
        last.parse::<u32>(),
        second.and_then(|s| s.parse::<u32>().ok()),
    ) {
        (Ok(col), Some(ln)) => (rest.unwrap_or(default_file), ln, col),
        (Ok(ln), None) => {
            let file_part = match (second, rest) {
                (Some(s), Some(r)) => format!("{r}:{s}"),
                (Some(s), None) => s.to_string(),
                _ => default_file.to_string(),
            };
            return Some(CompileDiagnostic {
                file: extract_basename(&file_part, default_file),
                line: ln.max(1),
                column: 1,
                severity: severity.to_string(),
                message: message.to_string(),
            });
        }
        _ => (prefix, 1, 1),
    };

    Some(CompileDiagnostic {
        file: extract_basename(file_raw, default_file),
        line: line_num.max(1),
        column: col_num.max(1),
        severity: severity.to_string(),
        message: message.to_string(),
    })
}

pub(crate) fn extract_basename(path_str: &str, fallback: &str) -> String {
    let trimmed = path_str.trim();
    if trimmed.is_empty() {
        return fallback.to_string();
    }
    trimmed
        .rsplit(['/', '\\'])
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback)
        .to_string()
}

/// The folder holding the bundled `cirku-bundle.json`: either the installed archive folder
/// (`arduino-bundle/`, with `arduino-data.zip`, ADR-076) or, in dev, the loose `arduino-data`.
fn find_bundled_arduino_data(app: &AppHandle) -> Option<PathBuf> {
    let has_meta = |dir: &Path| dir.join(bundle_archive::BUNDLE_META).is_file();
    let dev_resources = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources");
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join(bundle_archive::BUNDLE_DIR));
        candidates.push(res_dir.join("arduino-data"));
    }
    // Dev fallbacks: `apps/desktop/src-tauri/resources/arduino-bundle` or `.../arduino-data`
    candidates.push(dev_resources.join(bundle_archive::BUNDLE_DIR));
    candidates.push(dev_resources.join("arduino-data"));
    candidates.into_iter().find(|dir| has_meta(dir))
}

/// Drop the Windows extended-length prefix (`\\?\C:\...`, `\\?\UNC\server\...`). Tauri's
/// `resource_dir()` returns it in release builds; arduino-cli accepts it but passes it on to gcc
/// as `-I\\?\...`, which gcc cannot read, so bundled libraries (`DHT.h`) were "not found".
pub(crate) fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = text.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    path
}

pub(crate) fn find_bundled_arduino_libraries(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = strip_verbatim_prefix(res_dir.join("arduino-libraries"));
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    let dev_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("arduino-libraries");
    if dev_candidate.is_dir() {
        return Some(dev_candidate);
    }
    None
}

fn read_bundle_meta(dir: &Path) -> Option<BundleMeta> {
    let content = fs::read_to_string(dir.join("cirku-bundle.json")).ok()?;
    serde_json::from_str(&content).ok()
}

fn count_files_recursive(dir: &Path) -> usize {
    let mut count = 0;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                count += count_files_recursive(&path);
            } else {
                count += 1;
            }
        }
    }
    count
}

fn copy_dir_recursive_with_progress(
    src: &Path,
    dst: &Path,
    skip: &Path,
    total_files: usize,
    copied: &mut usize,
    last_percent: &mut u8,
    app: &AppHandle,
) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("Failed to create {}: {e}", dst.display()))?;
    let entries =
        fs::read_dir(src).map_err(|e| format!("Failed to read {}: {e}", src.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Directory entry error: {e}"))?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if dst_path == skip {
            continue;
        }
        if src_path.is_dir() {
            copy_dir_recursive_with_progress(
                &src_path,
                &dst_path,
                skip,
                total_files,
                copied,
                last_percent,
                app,
            )?;
        } else {
            fs::copy(&src_path, &dst_path)
                .map_err(|e| format!("Failed to copy {}: {e}", src_path.display()))?;
            *copied += 1;
            if let Some(raw_pct) = (*copied * 100).checked_div(total_files) {
                let pct = raw_pct.min(99) as u8;
                if pct >= last_percent.saturating_add(5) || pct == 99 {
                    *last_percent = pct;
                    let _ = app.emit(
                        TOOLCHAIN_PROGRESS_EVENT,
                        ToolchainProgress {
                            stage: "copying".to_string(),
                            percent: pct,
                            message: format!("Setting up the Arduino compiler… {pct} %"),
                        },
                    );
                    super::splash::report_progress(
                        app,
                        "Preparing the Arduino compiler (first start only)…",
                        f64::from(pct) / 100.0,
                    );
                }
            }
        }
    }
    Ok(())
}

fn yaml_escape_path(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

fn write_arduino_cli_config(app: &AppHandle, data_dir: &Path) -> Result<PathBuf, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Unable to resolve app data dir: {e}"))?;
    let app_cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Unable to resolve app cache dir: {e}"))?;

    let toolchains_dir = app_data.join("toolchains");
    let user_dir = toolchains_dir.join("arduino-user");
    let downloads_dir = app_cache.join("arduino-downloads");

    fs::create_dir_all(&user_dir).map_err(|e| format!("Failed to create arduino-user dir: {e}"))?;
    fs::create_dir_all(&downloads_dir)
        .map_err(|e| format!("Failed to create arduino-downloads dir: {e}"))?;

    let urls_yaml = ADDITIONAL_BOARD_URLS
        .iter()
        .map(|u| format!("    - \"{u}\""))
        .collect::<Vec<_>>()
        .join("\n");

    let yaml = format!(
        "directories:\n  data: \"{}\"\n  downloads: \"{}\"\n  user: \"{}\"\nboard_manager:\n  additional_urls:\n{}\nnetwork:\n  connection_timeout: 30s\n",
        yaml_escape_path(data_dir),
        yaml_escape_path(&downloads_dir),
        yaml_escape_path(&user_dir),
        urls_yaml
    );

    let cfg_path = toolchains_dir.join("arduino-cli.yaml");
    fs::write(&cfg_path, yaml).map_err(|e| format!("Failed to write arduino-cli.yaml: {e}"))?;
    Ok(cfg_path)
}

pub(crate) fn ensure_avr_toolchain_sync(
    app: &AppHandle,
) -> Result<(ToolchainStatus, PathBuf), String> {
    let target_data = toolchain_dirs::arduino_data_dir(app)?;

    let bundled_dir = find_bundled_arduino_data(app);
    let bundled_meta = bundled_dir.as_deref().and_then(read_bundle_meta);
    let installed_meta = read_bundle_meta(&target_data);

    let needs_copy = match (&bundled_meta, &installed_meta) {
        (Some(b), Some(i)) => {
            b.avr != i.avr || b.cli != i.cli || !bundle_archive::compiler_can_run(&target_data)
        }
        (Some(_), None) => true,
        (None, Some(_)) => false,
        (None, None) => {
            return Ok((
                ToolchainStatus {
                    ready: false,
                    avr_version: None,
                    cli_version: None,
                    offline: true,
                    error: Some(
                        "Bundled AVR toolchain not found. Run `node apps/desktop/scripts/prefetch-toolchains.mjs` or use Upload .hex…."
                            .to_string(),
                    ),
                },
                target_data,
            ));
        }
    };

    if needs_copy {
        if let Some(src_dir) = bundled_dir.as_deref() {
            let _ = app.emit(
                TOOLCHAIN_PROGRESS_EVENT,
                ToolchainProgress {
                    stage: "copying".to_string(),
                    percent: 1,
                    message: "Setting up the Arduino compiler… 1 %".to_string(),
                },
            );
            // The bundle meta is what marks the copy as done, so it goes last: a copy cut off
            // half-way has no meta and is done again on the next start.
            let meta_target = target_data.join("cirku-bundle.json");
            let _ = fs::remove_file(&meta_target);
            let archive = src_dir.join(bundle_archive::BUNDLE_ZIP);
            if archive.is_file() {
                // Installed build: one zip, unpacked with progress (ADR-076).
                bundle_archive::unpack(&archive, &target_data, &mut |pct| {
                    emit_progress(
                        app,
                        "copying",
                        pct,
                        format!("Setting up the Arduino compiler… {pct} %"),
                    );
                })?;
            } else {
                // Dev build: the loose `arduino-data` folder.
                let total = count_files_recursive(src_dir);
                let mut copied = 0usize;
                let mut last_percent = 0u8;
                copy_dir_recursive_with_progress(
                    src_dir,
                    &target_data,
                    &meta_target,
                    total,
                    &mut copied,
                    &mut last_percent,
                    app,
                )?;
            }
            fs::copy(src_dir.join("cirku-bundle.json"), &meta_target)
                .map_err(|e| format!("Failed to copy the AVR bundle meta: {e}"))?;
            let _ = app.emit(
                TOOLCHAIN_PROGRESS_EVENT,
                ToolchainProgress {
                    stage: "ready".to_string(),
                    percent: 100,
                    message: "AVR core ready · offline".to_string(),
                },
            );
        }
    }

    let cfg_path = write_arduino_cli_config(app, &target_data)?;
    let final_meta = read_bundle_meta(&target_data).or(bundled_meta);
    Ok((
        ToolchainStatus {
            ready: final_meta.is_some(),
            avr_version: final_meta.as_ref().map(|m| m.avr.clone()),
            cli_version: final_meta.as_ref().map(|m| m.cli.clone()),
            offline: true,
            error: None,
        },
        cfg_path,
    ))
}

#[tauri::command]
pub async fn get_toolchain_status(app: AppHandle) -> Result<ToolchainStatus, String> {
    let target_data = toolchain_dirs::arduino_data_dir(&app)?;
    if let Some(meta) = read_bundle_meta(&target_data) {
        return Ok(ToolchainStatus {
            ready: true,
            avr_version: Some(meta.avr),
            cli_version: Some(meta.cli),
            offline: true,
            error: None,
        });
    }
    if let Some(bundled) = find_bundled_arduino_data(&app).and_then(|d| read_bundle_meta(&d)) {
        return Ok(ToolchainStatus {
            ready: false,
            avr_version: Some(bundled.avr),
            cli_version: Some(bundled.cli),
            offline: true,
            error: None,
        });
    }
    Ok(ToolchainStatus {
        ready: false,
        avr_version: None,
        cli_version: None,
        offline: true,
        error: Some("AVR toolchain not bundled yet".to_string()),
    })
}

#[tauri::command]
pub async fn ensure_avr_toolchain(app: AppHandle) -> Result<ToolchainStatus, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || ensure_avr_toolchain_sync(&handle))
        .await
        .map_err(|e| format!("Toolchain setup task failed: {e}"))?
        .map(|(status, _)| status)
}

#[tauri::command]
pub async fn compile_arduino_sketch(
    app: AppHandle,
    request: CompileSketchRequest,
) -> Result<CompileSketchResult, String> {
    let started = Instant::now();
    let fqbn = validate_fqbn(&request.fqbn)?;
    if is_esp32_hal_fqbn(&fqbn) {
        // The bundled Zig builds the sketch against the Cirku HAL; arduino-cli is not involved.
        return compile_esp32_hal_sketch(app, fqbn, request.source, request.sketch_name).await;
    }
    let sketch_file = request
        .sketch_name
        .as_deref()
        .map(|s| extract_basename(s, "sketch.ino"))
        .filter(|s| s.ends_with(".ino"))
        .unwrap_or_else(|| "sketch.ino".to_string());

    let handle = app.clone();
    let (status, cfg_path) =
        tauri::async_runtime::spawn_blocking(move || ensure_avr_toolchain_sync(&handle))
            .await
            .map_err(|e| format!("Toolchain setup task failed: {e}"))??;

    if !status.ready {
        return Err(status
            .error
            .unwrap_or_else(|| "Arduino AVR toolchain is not ready.".to_string()));
    }

    // A downloaded core must be complete before arduino-cli sees it (a cut-off install would
    // otherwise fail with confusing errors). The UI checks first and offers the download; this
    // is the backstop.
    if let Some(spec) = core_for_fqbn(&fqbn).filter(|spec| !spec.bundled) {
        let data_dir = toolchain_dirs::arduino_data_dir(&app)?;
        if detect_installed_core_version(&data_dir, spec.vendor, spec.arch).is_none() {
            return Err(missing_core_error(spec.id, spec.name));
        }
    }

    let avr_version = status.avr_version.as_deref().unwrap_or("unknown");
    let source_hash = compute_source_hash(&fqbn, avr_version, &request.source);
    let build_root = toolchain_dirs::build_root(&app)?.join(short_hash(&source_hash));
    let cached_hex_path = build_root.join("cached.hex");
    let cached_uf2_path = build_root.join("cached.uf2");
    let wants_uf2 = fqbn_outputs_uf2(&fqbn);

    if wants_uf2 && cached_uf2_path.is_file() {
        if let Ok(uf2) = fs::read(&cached_uf2_path) {
            if !uf2.is_empty() {
                return Ok(CompileSketchResult {
                    success: true,
                    cached: true,
                    duration_ms: started.elapsed().as_millis() as u64,
                    hex: None,
                    uf2_base64: Some(encode_base64(&uf2)),
                    wasm_base64: None,
                    size_bytes: Some((uf2.len() / 512 * 256) as u64),
                    diagnostics: Vec::new(),
                    stdout: String::new(),
                    stderr: String::new(),
                });
            }
        }
    }

    if !wants_uf2 && cached_hex_path.is_file() {
        if let Ok(hex) = fs::read_to_string(&cached_hex_path) {
            if !hex.trim().is_empty() {
                let size_bytes = count_intel_hex_bytes(&hex);
                return Ok(CompileSketchResult {
                    success: true,
                    cached: true,
                    duration_ms: started.elapsed().as_millis() as u64,
                    hex: Some(hex),
                    uf2_base64: None,
                    wasm_base64: None,
                    size_bytes: Some(size_bytes),
                    diagnostics: Vec::new(),
                    stdout: String::new(),
                    stderr: String::new(),
                });
            }
        }
    }

    // arduino-cli requires the sketch folder name to match the .ino filename stem
    let sketch_stem = sketch_file.strip_suffix(".ino").unwrap_or("sketch");
    let sketch_dir = build_root.join(sketch_stem);
    let build_out = build_root.join("out");
    fs::create_dir_all(&sketch_dir)
        .map_err(|e| format!("Failed to create sketch build dir: {e}"))?;
    fs::create_dir_all(&build_out)
        .map_err(|e| format!("Failed to create compile output dir: {e}"))?;

    let sketch_path = sketch_dir.join(&sketch_file);
    fs::write(&sketch_path, &request.source)
        .map_err(|e| format!("Failed to write temporary sketch file: {e}"))?;

    let mut cli_args: Vec<String> = vec![
        "--config-file".to_string(),
        cfg_path.to_string_lossy().to_string(),
        "compile".to_string(),
        "--fqbn".to_string(),
        fqbn,
        "--build-path".to_string(),
        build_out.to_string_lossy().to_string(),
        "--format".to_string(),
        "json".to_string(),
    ];
    if let Some(libs_dir) = find_bundled_arduino_libraries(&app) {
        cli_args.push("--libraries".to_string());
        cli_args.push(libs_dir.to_string_lossy().to_string());
    }
    cli_args.push(sketch_dir.to_string_lossy().to_string());

    let output = app
        .shell()
        .sidecar("arduino-cli")
        .map_err(|e| format!("Failed to locate arduino-cli sidecar: {e}"))?
        .args(cli_args)
        .output()
        .await
        .map_err(|e| format!("Failed to run arduino-cli: {e}"))?;

    let stdout_str = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr_str = String::from_utf8_lossy(&output.stderr).to_string();

    // Extract compiler stderr text from JSON output when present
    let mut combined_err = stderr_str.clone();
    if let Ok(json_val) = serde_json::from_str::<serde_json::Value>(&stdout_str) {
        if let Some(compiler_err) = json_val
            .get("builder_result")
            .and_then(|br| br.get("compiler_err"))
            .and_then(|v| v.as_str())
        {
            if !compiler_err.is_empty() {
                if !combined_err.is_empty() {
                    combined_err.push('\n');
                }
                combined_err.push_str(compiler_err);
            }
        } else if let Some(compiler_err) = json_val.get("compiler_err").and_then(|v| v.as_str()) {
            if !compiler_err.is_empty() {
                if !combined_err.is_empty() {
                    combined_err.push('\n');
                }
                combined_err.push_str(compiler_err);
            }
        }
        if let Some(top_err) = json_val.get("error").and_then(|v| v.as_str()) {
            if !top_err.is_empty() && !combined_err.contains(top_err) {
                if !combined_err.is_empty() {
                    combined_err.push('\n');
                }
                combined_err.push_str(top_err);
            }
        }
    }

    let mut diagnostics = parse_gcc_diagnostics(&combined_err, &sketch_file);

    if output.status.success() && wants_uf2 {
        let uf2_path = build_out.join(format!("{sketch_file}.uf2"));
        let uf2 = fs::read(&uf2_path).map_err(|e| {
            format!(
                "Compile succeeded but UF2 file was not found at {}: {e}",
                uf2_path.display()
            )
        })?;
        let _ = fs::write(&cached_uf2_path, &uf2);
        return Ok(CompileSketchResult {
            success: true,
            cached: false,
            duration_ms: started.elapsed().as_millis() as u64,
            hex: None,
            uf2_base64: Some(encode_base64(&uf2)),
            wasm_base64: None,
            // Each 512-byte UF2 block carries 256 payload bytes.
            size_bytes: Some((uf2.len() / 512 * 256) as u64),
            diagnostics,
            stdout: stdout_str,
            stderr: combined_err,
        });
    }

    if output.status.success() {
        let hex_path = build_out.join(format!("{sketch_file}.hex"));
        let hex = fs::read_to_string(&hex_path).map_err(|e| {
            format!(
                "Compile succeeded but HEX file was not found at {}: {e}",
                hex_path.display()
            )
        })?;
        let size_bytes = count_intel_hex_bytes(&hex);
        let _ = fs::write(&cached_hex_path, &hex);
        return Ok(CompileSketchResult {
            success: true,
            cached: false,
            duration_ms: started.elapsed().as_millis() as u64,
            hex: Some(hex),
            uf2_base64: None,
            wasm_base64: None,
            size_bytes: Some(size_bytes),
            diagnostics,
            stdout: stdout_str,
            stderr: combined_err,
        });
    }

    if diagnostics.is_empty() {
        let fallback_msg = combined_err
            .lines()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("Compilation failed")
            .trim()
            .to_string();
        diagnostics.push(CompileDiagnostic {
            file: sketch_file,
            line: 1,
            column: 1,
            severity: "error".to_string(),
            message: fallback_msg,
        });
    }

    Ok(CompileSketchResult {
        success: false,
        cached: false,
        duration_ms: started.elapsed().as_millis() as u64,
        hex: None,
        uf2_base64: None,
        wasm_base64: None,
        size_bytes: None,
        diagnostics,
        stdout: stdout_str,
        stderr: combined_err,
    })
}

fn resolve_arduino_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    toolchain_dirs::arduino_data_dir(app)
}

fn arduino_downloads_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Unable to resolve app cache dir: {e}"))?
        .join("arduino-downloads"))
}

fn emit_progress(app: &AppHandle, stage: &str, percent: u8, message: String) {
    let _ = app.emit(
        TOOLCHAIN_PROGRESS_EVENT,
        ToolchainProgress {
            stage: stage.to_string(),
            percent,
            message,
        },
    );
}

async fn run_arduino_cli(
    app: &AppHandle,
    cfg_path: &Path,
    args: &[&str],
) -> Result<(bool, String), String> {
    let cfg = cfg_path.to_string_lossy().to_string();
    let mut all: Vec<&str> = vec!["--config-file", &cfg];
    all.extend_from_slice(args);
    let out = app
        .shell()
        .sidecar("arduino-cli")
        .map_err(|e| format!("Failed to locate arduino-cli sidecar: {e}"))?
        .args(all)
        .output()
        .await
        .map_err(|e| format!("Failed to run arduino-cli: {e}"))?;
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let text = if stderr.is_empty() { stdout } else { stderr };
    Ok((out.status.success(), text))
}

/// Cleans up after a cut-off `core install` (marker left, or a version folder without
/// platform.txt/boards.txt) so the core shows as not installed and can be downloaded again.
async fn clean_interrupted_cores(app: &AppHandle, data_dir: &Path) -> Result<(), String> {
    for spec in KNOWN_CORES.iter().filter(|spec| !spec.bundled) {
        if toolchain_dirs::is_installing(spec.id)
            || core_state(data_dir, spec.vendor, spec.arch) != CoreState::Interrupted
        {
            continue;
        }
        let cfg_path = write_arduino_cli_config(app, data_dir)?;
        let _ = run_arduino_cli(app, &cfg_path, &["core", "uninstall", spec.id]).await;
        clean_interrupted_core(data_dir, spec.vendor, spec.arch)
            .map_err(|e| format!("Failed to clean up the cut-off {} install: {e}", spec.name))?;
        // arduino-cli checks archive checksums, but a half-written archive is no use either.
        if let Ok(dir) = arduino_downloads_dir(app) {
            let _ = fs::remove_dir_all(dir.join("packages"));
        }
    }
    Ok(())
}

fn zig_root_and_pin(app: &AppHandle) -> Result<(PathBuf, zig_toolchain::ZigPin), String> {
    Ok((toolchain_dirs::zig_root(app)?, zig_toolchain::zig_pin()?))
}

/// Settings → Compilers entry for Zig (the ESP32 compiler).
fn inspect_zig_info(app: &AppHandle) -> Result<InstalledCoreInfo, String> {
    let (root, pin) = zig_root_and_pin(app)?;
    let installed =
        zig_toolchain::zig_installed(&root, &pin, toolchain_dirs::is_installing(ZIG_CORE_ID));
    Ok(InstalledCoreInfo {
        id: ZIG_CORE_ID.to_string(),
        name: format!("ESP32 compiler (Zig {})", pin.version),
        version: installed.then(|| pin.version.clone()),
        installed,
        size_bytes: if installed {
            compute_dir_size_bytes(&root)
        } else {
            0
        },
        bundled: false,
        approx_download_mb: zig_toolchain::approx_download_mb(&pin),
    })
}

#[tauri::command]
pub async fn list_installed_cores(app: AppHandle) -> Result<Vec<InstalledCoreInfo>, String> {
    let data_dir = resolve_arduino_data_dir(&app)?;
    clean_interrupted_cores(&app, &data_dir).await?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cores: Vec<InstalledCoreInfo> = KNOWN_CORES
            .iter()
            .map(|spec| inspect_core_info(&data_dir, spec))
            .collect();
        cores.push(inspect_zig_info(&handle)?);
        Ok(cores)
    })
    .await
    .map_err(|e| format!("Core inspection task failed: {e}"))?
}

async fn install_zig(app: AppHandle) -> Result<InstalledCoreInfo, String> {
    let guard = InstallGuard::acquire(ZIG_CORE_ID)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let (root, pin) = zig_root_and_pin(&handle)?;
        if zig_toolchain::zig_installed(&root, &pin, true) {
            return Ok(());
        }
        let progress_app = handle.clone();
        zig_toolchain::install_zig(&root, &pin, &mut |percent, message| {
            let stage = if percent >= 100 {
                "ready"
            } else {
                "downloading"
            };
            emit_progress(&progress_app, stage, percent, message);
        })
        .map(|_| ())
    })
    .await
    .map_err(|e| format!("ESP32 compiler install task failed: {e}"))??;
    inspect_zig_info(&app)
}

#[tauri::command]
pub async fn install_board_core(
    app: AppHandle,
    core_id: String,
) -> Result<InstalledCoreInfo, String> {
    if core_id.trim() == ZIG_CORE_ID {
        return install_zig(app).await;
    }
    let spec = validate_core_id(&core_id)?;
    let _guard = InstallGuard::acquire(spec.id)?;
    let data_dir = resolve_arduino_data_dir(&app)?;
    fs::create_dir_all(&data_dir).map_err(|e| format!("Failed to create arduino-data dir: {e}"))?;
    let cfg_path = write_arduino_cli_config(&app, &data_dir)?;

    emit_progress(
        &app,
        "downloading",
        10,
        format!("Updating board index for {}…", spec.name),
    );
    let (ok, msg) = run_arduino_cli(&app, &cfg_path, &["core", "update-index"]).await?;
    if !ok {
        return Err(format!("Failed to update board index: {msg}"));
    }

    emit_progress(
        &app,
        "downloading",
        35,
        format!(
            "Downloading {} (~{} MB)…",
            spec.name, spec.approx_download_mb
        ),
    );
    let core_ref = match spec.pinned_version {
        Some(version) => format!("{}@{version}", spec.id),
        None => spec.id.to_string(),
    };
    // The marker stays if the app or the computer stops mid-install; the next check then
    // cleans up and offers the download again (toolchain_dirs::core_state).
    let marker = installing_marker(&data_dir, spec.vendor, spec.arch);
    fs::write(&marker, spec.id).map_err(|e| format!("Failed to start the install: {e}"))?;
    let (ok, msg) = run_arduino_cli(&app, &cfg_path, &["core", "install", &core_ref]).await?;
    if !ok {
        let _ = run_arduino_cli(&app, &cfg_path, &["core", "uninstall", spec.id]).await;
        let _ = clean_interrupted_core(&data_dir, spec.vendor, spec.arch);
        return Err(format!("Failed to install {}: {msg}", spec.name));
    }
    fs::remove_file(&marker).map_err(|e| format!("Failed to finish the install: {e}"))?;

    let info = inspect_core_info(&data_dir, spec);
    if !info.installed {
        return Err(format!(
            "{} was installed but its files are incomplete. Remove it and download it again.",
            spec.name
        ));
    }
    emit_progress(&app, "ready", 100, format!("{} installed", spec.name));
    Ok(info)
}

#[tauri::command]
pub async fn update_board_core(
    app: AppHandle,
    core_id: String,
) -> Result<InstalledCoreInfo, String> {
    if core_id.trim() == ZIG_CORE_ID {
        // Zig is pinned: "update" just makes sure the pinned version is there.
        return install_zig(app).await;
    }
    let spec = validate_core_id(&core_id)?;
    let _guard = InstallGuard::acquire(spec.id)?;
    let data_dir = resolve_arduino_data_dir(&app)?;
    let cfg_path = write_arduino_cli_config(&app, &data_dir)?;

    emit_progress(
        &app,
        "downloading",
        25,
        format!("Checking updates for {}…", spec.name),
    );
    let _ = run_arduino_cli(&app, &cfg_path, &["core", "update-index"]).await?;
    let marker = installing_marker(&data_dir, spec.vendor, spec.arch);
    fs::write(&marker, spec.id).map_err(|e| format!("Failed to start the update: {e}"))?;
    let (ok, msg) = run_arduino_cli(&app, &cfg_path, &["core", "upgrade", spec.id]).await?;
    if !ok {
        // arduino-cli leaves the old version in place when an upgrade fails.
        let _ = fs::remove_file(&marker);
        return Err(format!("Failed to update {}: {msg}", spec.name));
    }
    let _ = fs::remove_file(&marker);
    emit_progress(&app, "ready", 100, format!("{} up to date", spec.name));
    Ok(inspect_core_info(&data_dir, spec))
}

#[tauri::command]
pub async fn remove_board_core(app: AppHandle, core_id: String) -> Result<(), String> {
    if core_id.trim() == ZIG_CORE_ID {
        let _guard = InstallGuard::acquire(ZIG_CORE_ID)?;
        let root = toolchain_dirs::zig_root(&app)?;
        return tauri::async_runtime::spawn_blocking(move || zig_toolchain::remove_zig(&root))
            .await
            .map_err(|e| format!("Remove task failed: {e}"))?;
    }
    let spec = validate_core_id(&core_id)?;
    let _guard = InstallGuard::acquire(spec.id)?;
    let data_dir = resolve_arduino_data_dir(&app)?;
    let cfg_path = write_arduino_cli_config(&app, &data_dir)?;
    let (ok, msg) = run_arduino_cli(&app, &cfg_path, &["core", "uninstall", spec.id]).await?;
    if !ok {
        return Err(format!("Failed to remove {}: {msg}", spec.name));
    }
    // Tools a downloaded vendor brought along (its gcc) go too, to free the disk space.
    if !spec.bundled {
        let _ = clean_interrupted_core(&data_dir, spec.vendor, spec.arch);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(encode_base64(&[0xff, 0xfe, 0x00]), "//4A");
    }

    #[test]
    fn only_rp2040_fqbns_output_uf2() {
        assert!(fqbn_outputs_uf2("rp2040:rp2040:rpipico"));
        assert!(!fqbn_outputs_uf2("arduino:avr:uno"));
        assert!(!fqbn_outputs_uf2("esp32:esp32:esp32"));
    }

    #[test]
    fn strips_windows_verbatim_prefix() {
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(
                r"\\?\C:\Program Files\Cirku\arduino-libraries"
            )),
            PathBuf::from(r"C:\Program Files\Cirku\arduino-libraries")
        );
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from(r"\\?\UNC\server\share\libs")),
            PathBuf::from(r"\\server\share\libs")
        );
        assert_eq!(
            strip_verbatim_prefix(PathBuf::from("/opt/cirku/libs")),
            PathBuf::from("/opt/cirku/libs")
        );
    }

    #[test]
    fn validates_fqbn_strictly() {
        assert_eq!(validate_fqbn("arduino:avr:uno").unwrap(), "arduino:avr:uno");
        assert_eq!(
            validate_fqbn("arduino:avr:nano:cpu=atmega328old").unwrap(),
            "arduino:avr:nano:cpu=atmega328old"
        );
        assert!(validate_fqbn("--help").is_err());
        assert!(validate_fqbn("arduino:avr:uno; rm -rf /").is_err());
        assert!(validate_fqbn("arduino:avr").is_err());
        assert!(validate_fqbn("").is_err());
    }

    #[test]
    fn hashes_source_deterministically() {
        let h1 = compute_source_hash("arduino:avr:uno", "1.8.6", "void setup() {}");
        let h2 = compute_source_hash("arduino:avr:uno", "1.8.6", "void setup() {}");
        let h3 = compute_source_hash("arduino:avr:nano", "1.8.6", "void setup() {}");
        assert_eq!(h1, h2);
        assert_ne!(h1, h3);
        assert_eq!(h1.len(), 64);
    }

    #[test]
    fn parses_windows_and_unix_gcc_diagnostics() {
        let err = concat!(
            "C:\\Users\\dev\\AppData\\Local\\Cirku\\builds\\abc\\sketch\\sketch.ino: In function 'void loop()':\n",
            "C:\\Users\\dev\\AppData\\Local\\Cirku\\builds\\abc\\sketch\\sketch.ino:8:3: error: 'digitalWrit' was not declared in this scope\n",
            "/tmp/sketch/sketch.ino:12:5: warning: unused variable 'x' [-Wunused-variable]\n"
        );
        let diags = parse_gcc_diagnostics(err, "sketch.ino");
        assert_eq!(diags.len(), 2);
        assert_eq!(
            diags[0],
            CompileDiagnostic {
                file: "sketch.ino".to_string(),
                line: 8,
                column: 3,
                severity: "error".to_string(),
                message: "'digitalWrit' was not declared in this scope".to_string(),
            }
        );
        assert_eq!(diags[1].severity, "warning");
        assert_eq!(diags[1].line, 12);
        assert_eq!(diags[1].column, 5);
    }

    #[test]
    fn counts_intel_hex_program_bytes() {
        let hex = ":100000000C9434000C943E000C943E000C943E0082\n:040010001122334442\n:00000001FF\n";
        assert_eq!(count_intel_hex_bytes(hex), 20);
    }

    #[test]
    fn maps_fqbns_to_their_core_and_shortens_build_hashes() {
        assert_eq!(
            core_for_fqbn("rp2040:rp2040:rpipico").unwrap().id,
            "rp2040:rp2040"
        );
        assert!(core_for_fqbn("arduino:avr:uno").unwrap().bundled);
        assert!(core_for_fqbn("cirku:esp32hal:devkit").is_none());
        assert!(missing_core_error("cirku:zig", "Zig").starts_with("CORE_NOT_INSTALLED:cirku:zig:"));
        assert_eq!(short_hash(&"a".repeat(64)).len(), 16);
    }

    #[test]
    fn validates_known_core_ids_strictly() {
        assert_eq!(validate_core_id("arduino:avr").unwrap().vendor, "arduino");
        assert_eq!(
            validate_core_id("esp32:esp32").unwrap().approx_download_mb,
            300
        );
        assert_eq!(
            validate_core_id("rp2040:rp2040")
                .unwrap()
                .approx_download_mb,
            210
        );
        assert!(validate_core_id("arduino:avr --all").is_err());
        assert!(validate_core_id("evil:core").is_err());
    }

    #[test]
    fn inspects_installed_core_version_and_size() {
        let tmp = std::env::temp_dir().join(format!("cirku-core-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let ver_dir = tmp
            .join("packages")
            .join("arduino")
            .join("hardware")
            .join("avr")
            .join("1.8.6");
        fs::create_dir_all(&ver_dir).unwrap();
        fs::write(ver_dir.join("boards.txt"), b"uno.name=Arduino Uno\n").unwrap();
        fs::write(ver_dir.join("platform.txt"), b"name=Arduino AVR Boards\n").unwrap();

        let info = inspect_core_info(&tmp, validate_core_id("arduino:avr").unwrap());
        assert!(info.installed);
        assert_eq!(info.version.as_deref(), Some("1.8.6"));
        assert!(info.size_bytes >= 20);

        let esp = inspect_core_info(&tmp, validate_core_id("esp32:esp32").unwrap());
        assert!(!esp.installed);
        assert_eq!(esp.version, None);
        assert_eq!(esp.size_bytes, 0);

        let _ = fs::remove_dir_all(&tmp);
    }
}
