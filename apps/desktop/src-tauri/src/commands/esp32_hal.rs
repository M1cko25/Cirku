//! ESP32 HAL builds (ADR-046): an Arduino sketch is compiled against the Cirku HAL into a
//! wasm32-wasi reactor module with Zig (`zig c++`; clang, wasm-ld, wasi-libc and libc++). Zig
//! is downloaded on first use (`zig_toolchain.rs`, ADR-052); the HAL sources are bundled. No arduino-cli is involved. This mirrors
//! `packages/esp32-hal/build.mjs` (prototype generation and flags); keep the two in step.

use super::compile::{
    encode_base64, extract_basename, missing_core_error, parse_gcc_diagnostics, short_hash,
    strip_verbatim_prefix, CompileDiagnostic, CompileSketchResult,
};
use super::toolchain_dirs;
use super::zig_toolchain::{self, ZIG_CORE_ID};
use regex::Regex;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::time::Instant;
use tauri::{AppHandle, Manager};

/// Cirku's own FQBN for the ESP32 DevKit in HAL mode (`ESP32_HAL_FQBN` in compilerService.ts).
pub const ESP32_HAL_FQBN: &str = "cirku:esp32hal:devkit";

/// Cirku's own FQBN for the ESP8266 (NodeMCU / ESP-01) in HAL mode (`ESP8266_HAL_FQBN`).
pub const ESP8266_HAL_FQBN: &str = "cirku:esp8266hal:nodemcu";

pub fn is_esp32_hal_fqbn(fqbn: &str) -> bool {
    fqbn == ESP32_HAL_FQBN || fqbn == ESP8266_HAL_FQBN
}

/// `-DCIRKU_ESP8266=1` selects the ESP8266 pin names, 10-bit ADC and ESP8266 headers' defaults.
fn is_esp8266_fqbn(fqbn: &str) -> bool {
    fqbn == ESP8266_HAL_FQBN
}

#[cfg(test)]
const ZIG_BINARY: &str = if cfg!(windows) { "zig.exe" } else { "zig" };

/// A sketch split where Arduino-style prototypes are inserted (after the last `#include`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedSketch {
    pub head: String,
    pub prototypes: Vec<String>,
    pub tail: String,
    /// 1-based line number of the first `tail` line in the original sketch.
    pub tail_line: usize,
}

fn prototype_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"(?m)^((?:static\s+|inline\s+)*(?:unsigned\s+|signed\s+|const\s+)*[A-Za-z_][A-Za-z0-9_:<>]*(?:\s*[*&]+\s*|\s+))([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{",
        )
        .expect("valid prototype regex")
    })
}

/// Arduino's builder adds prototypes for functions defined in the sketch so they can be used
/// before their definition. Same rules as `addPrototypes` in build.mjs: top-level definitions
/// starting at column 0, minus control keywords, type declarations, `setup` and `loop`.
pub fn add_prototypes(source: &str) -> PreparedSketch {
    static DECL: OnceLock<Regex> = OnceLock::new();
    static DEFAULT_ARG: OnceLock<Regex> = OnceLock::new();
    let decl = DECL.get_or_init(|| {
        Regex::new(r"^\s*(?:class|struct|enum|namespace|typedef|template)\b").expect("valid regex")
    });
    let default_arg = DEFAULT_ARG.get_or_init(|| Regex::new(r"=[^,)]*").expect("valid regex"));

    let mut prototypes = Vec::new();
    for caps in prototype_regex().captures_iter(source) {
        let ty = &caps[1];
        let name = &caps[2];
        let params = &caps[3];
        if ["if", "for", "while", "switch", "return", "else"].contains(&name) {
            continue;
        }
        if decl.is_match(ty) || name == "setup" || name == "loop" {
            continue;
        }
        let params = default_arg.replace_all(params, "");
        prototypes.push(format!("{} {}({});", ty.trim(), name, params.trim()));
    }

    let lines: Vec<&str> = source.split('\n').collect();
    let at = lines
        .iter()
        .rposition(|line| {
            let t = line.trim_start();
            t.strip_prefix('#')
                .map(|rest| rest.trim_start().starts_with("include"))
                .unwrap_or(false)
        })
        .map(|i| i + 1)
        .unwrap_or(0);
    PreparedSketch {
        head: lines[..at].join("\n"),
        prototypes,
        tail: lines[at..].join("\n"),
        tail_line: at + 1,
    }
}

/// File name used in `#line` directives (and therefore in clang diagnostics).
fn line_directive_name(sketch_name: &str) -> String {
    sketch_name.replace(['"', '\\', '\n', '\r'], "_")
}

/// The translation unit compiled next to the HAL: `Arduino.h`, the sketch with prototypes, and
/// `#line` directives so diagnostics point at the sketch's own lines.
pub fn assemble_sketch_cpp(source: &str, sketch_name: &str) -> String {
    let prepared = add_prototypes(source);
    let name = line_directive_name(sketch_name);
    let mut parts = vec![
        "#include <Arduino.h>".to_string(),
        format!("#line 1 \"{name}\""),
        prepared.head,
    ];
    parts.extend(prepared.prototypes);
    parts.push(format!("#line {} \"{name}\"", prepared.tail_line));
    parts.push(prepared.tail);
    parts.join("\n")
}

/// Arguments for `zig <args>` (same flags as build.mjs).
pub fn zig_compile_args(
    hal_dir: &Path,
    sketch_cpp: &Path,
    out_wasm: &Path,
    esp8266: bool,
) -> Vec<String> {
    let p = |path: &Path| path.to_string_lossy().to_string();
    let mut args: Vec<String> = [
        "c++",
        "-target",
        "wasm32-wasi",
        "-mexec-model=reactor",
        "-Os",
        "-std=gnu++17",
        "-fno-exceptions",
        "-fno-rtti",
        "-Wall",
        "-Wno-unused-function",
        "-fno-color-diagnostics",
        "-I",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    // `-I` above takes the next argument, so the include dir must follow it directly.
    args.push(p(&hal_dir.join("include")));
    if esp8266 {
        args.push("-DCIRKU_ESP8266=1".to_string());
    }
    args.push(p(&hal_dir.join("src").join("cirku_hal.cpp")));
    args.push(p(sketch_cpp));
    args.push("-Wl,--strip-all".to_string());
    args.push("-o".to_string());
    args.push(p(out_wasm));
    args
}

/// Bundled resource `name` (`esp32-hal`) in the app's resource dir, or in
/// `src-tauri/resources/` during development. The ESP32 HAL is bundled straight from
/// `packages/esp32-hal` (no copy step), so in development it is read from there.
fn find_resource_dir(app: &AppHandle, name: &str, marker: &str) -> Option<PathBuf> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = strip_verbatim_prefix(res_dir.join(name));
        if candidate.join(marker).is_file() {
            return Some(candidate);
        }
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dev = manifest.join("resources").join(name);
    if dev.join(marker).is_file() {
        return Some(dev);
    }
    let package = manifest.join("../../../packages").join(name);
    package.join(marker).is_file().then_some(package)
}

/// SHA-256 over everything that decides the output: compiler version, HAL sources, sketch.
fn hal_build_hash(
    fqbn: &str,
    zig_version: &str,
    hal_dir: &Path,
    sketch_name: &str,
    source: &str,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(fqbn.as_bytes());
    hasher.update(b"\0zig ");
    hasher.update(zig_version.as_bytes());
    for sub in ["include", "src"] {
        let mut files: Vec<PathBuf> = fs::read_dir(hal_dir.join(sub))
            .map(|rd| rd.flatten().map(|e| e.path()).collect())
            .unwrap_or_default();
        files.sort();
        for file in files {
            hasher.update(b"\0");
            hasher.update(
                file.file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .as_bytes(),
            );
            hasher.update(b"\0");
            hasher.update(fs::read(&file).unwrap_or_default());
        }
    }
    hasher.update(b"\0");
    hasher.update(sketch_name.as_bytes());
    hasher.update(b"\0");
    hasher.update(source.as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn wasm_result(
    wasm: &[u8],
    cached: bool,
    started: Instant,
    diagnostics: Vec<CompileDiagnostic>,
    stdout: String,
    stderr: String,
) -> CompileSketchResult {
    CompileSketchResult {
        success: true,
        cached,
        duration_ms: started.elapsed().as_millis() as u64,
        hex: None,
        uf2_base64: None,
        wasm_base64: Some(encode_base64(wasm)),
        size_bytes: Some(wasm.len() as u64),
        diagnostics,
        stdout,
        stderr,
    }
}

/// Compile `source` for the ESP32 DevKit or the ESP8266 (HAL mode, chosen by `fqbn`). Called from `compile_arduino_sketch`.
pub async fn compile_esp32_hal_sketch(
    app: AppHandle,
    fqbn: String,
    source: String,
    sketch_name: Option<String>,
) -> Result<CompileSketchResult, String> {
    let started = Instant::now();
    let sketch_file = sketch_name
        .as_deref()
        .map(|s| extract_basename(s, "sketch.ino"))
        .filter(|s| s.ends_with(".ino"))
        .unwrap_or_else(|| "sketch.ino".to_string());

    let hal_dir = find_resource_dir(&app, "esp32-hal", "src/cirku_hal.cpp").ok_or(
        "The ESP32 HAL sources are missing from the app (expected in packages/esp32-hal). Reinstall Cirku, or check out the full repository.",
    )?;
    let zig_root = toolchain_dirs::zig_root(&app)?;
    let pin = zig_toolchain::zig_pin()?;
    if !zig_toolchain::zig_installed(&zig_root, &pin, toolchain_dirs::is_installing(ZIG_CORE_ID)) {
        return Err(missing_core_error(
            ZIG_CORE_ID,
            &format!("The ESP32 compiler (Zig {})", pin.version),
        ));
    }
    let zig_exe = zig_toolchain::zig_exe(&zig_root, &pin);
    let zig_version = pin.version.clone();

    let hash = hal_build_hash(&fqbn, &zig_version, &hal_dir, &sketch_file, &source);
    let build_root = toolchain_dirs::build_root(&app)?.join(short_hash(&hash));
    let cached_wasm_path = build_root.join("cached.wasm");
    if let Ok(wasm) = fs::read(&cached_wasm_path) {
        if wasm.starts_with(b"\0asm") {
            return Ok(wasm_result(
                &wasm,
                true,
                started,
                Vec::new(),
                String::new(),
                String::new(),
            ));
        }
    }

    fs::create_dir_all(&build_root).map_err(|e| format!("Failed to create build dir: {e}"))?;
    // Zig builds wasi-libc, libc++ and compiler_rt into this cache on the first compile (slow);
    // later compiles reuse them.
    let zig_cache = zig_toolchain::zig_cache_dir(&zig_root);
    fs::create_dir_all(&zig_cache).map_err(|e| format!("Failed to create Zig cache dir: {e}"))?;

    let sketch_cpp = build_root.join("sketch.cpp");
    let out_wasm = build_root.join("sketch.wasm");
    let _ = fs::remove_file(&out_wasm);
    fs::write(&sketch_cpp, assemble_sketch_cpp(&source, &sketch_file))
        .map_err(|e| format!("Failed to write the sketch: {e}"))?;

    let args = zig_compile_args(&hal_dir, &sketch_cpp, &out_wasm, is_esp8266_fqbn(&fqbn));
    let cwd = build_root.clone();
    let output = tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&zig_exe);
        cmd.args(&args)
            .current_dir(&cwd)
            .env("ZIG_GLOBAL_CACHE_DIR", &zig_cache)
            .env("ZIG_LOCAL_CACHE_DIR", &zig_cache)
            .env_remove("CIRKU_WASM_CXX");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        cmd.output()
    })
    .await
    .map_err(|e| format!("ESP32 compile task failed: {e}"))?
    .map_err(|e| format!("Failed to run the ESP32 compiler (zig): {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let mut diagnostics = parse_gcc_diagnostics(&stderr, &sketch_file);

    if output.status.success() {
        let wasm = fs::read(&out_wasm).map_err(|e| {
            format!(
                "Compile succeeded but {} was not written: {e}",
                out_wasm.display()
            )
        })?;
        let _ = fs::write(&cached_wasm_path, &wasm);
        return Ok(wasm_result(
            &wasm,
            false,
            started,
            diagnostics,
            stdout,
            stderr,
        ));
    }

    if !diagnostics.iter().any(|d| d.severity == "error") {
        let message = stderr
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .unwrap_or("Compilation failed")
            .to_string();
        diagnostics.push(CompileDiagnostic {
            file: sketch_file,
            line: 1,
            column: 1,
            severity: "error".to_string(),
            message,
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
        stdout,
        stderr,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_only_the_hal_fqbn() {
        assert!(is_esp32_hal_fqbn("cirku:esp32hal:devkit"));
        assert!(!is_esp32_hal_fqbn("esp32:esp32:esp32"));
        assert!(super::super::compile::validate_fqbn(ESP32_HAL_FQBN).is_ok());
        assert!(is_esp32_hal_fqbn(ESP8266_HAL_FQBN));
        assert!(super::super::compile::validate_fqbn(ESP8266_HAL_FQBN).is_ok());
    }

    #[test]
    fn esp8266_builds_define_cirku_esp8266() {
        assert!(is_esp8266_fqbn(ESP8266_HAL_FQBN));
        assert!(!is_esp8266_fqbn(ESP32_HAL_FQBN));
        let hal = Path::new("/res/esp32-hal");
        let (cpp, wasm) = (Path::new("/b/sketch.cpp"), Path::new("/b/sketch.wasm"));
        assert!(zig_compile_args(hal, cpp, wasm, true).contains(&"-DCIRKU_ESP8266=1".to_string()));
        assert!(!zig_compile_args(hal, cpp, wasm, false).contains(&"-DCIRKU_ESP8266=1".to_string()));
        for esp8266 in [true, false] {
            let args = zig_compile_args(hal, cpp, wasm, esp8266);
            let i = args.iter().position(|a| a == "-I").unwrap();
            assert_eq!(args[i + 1], hal.join("include").to_string_lossy());
        }
    }

    #[test]
    fn generates_prototypes_like_build_mjs() {
        let src = "#include <WiFi.h>\n#include <PubSubClient.h>\n\nint counter = 0;\n\nvoid setup() {\n  report(1);\n}\n\nvoid loop() {}\n\nstatic void report(int n, bool verbose = false) {\n}\n\nconst char *label(unsigned v) {\n  if (v) {\n    return \"x\";\n  }\n  return \"y\";\n}\n\nunsigned long elapsed() { return 0; }\n\nstruct Foo {\n  int a;\n};\n";
        let p = add_prototypes(src);
        assert_eq!(
            p.prototypes,
            vec![
                "static void report(int n, bool verbose);".to_string(),
                "const char * label(unsigned v);".to_string(),
                "unsigned long elapsed();".to_string(),
            ]
        );
        assert_eq!(p.head, "#include <WiFi.h>\n#include <PubSubClient.h>");
        assert_eq!(p.tail_line, 3);
        assert!(p.tail.starts_with("\nint counter = 0;"));
    }

    #[test]
    fn sketch_without_includes_keeps_line_numbers() {
        let cpp = assemble_sketch_cpp(
            "void loop() {}\nvoid setup() { go(); }\nvoid go() {}\n",
            "My \"Sketch\".ino",
        );
        assert_eq!(
            cpp,
            "#include <Arduino.h>\n#line 1 \"My _Sketch_.ino\"\n\nvoid go();\n#line 1 \"My _Sketch_.ino\"\nvoid loop() {}\nvoid setup() { go(); }\nvoid go() {}\n"
        );
    }

    #[test]
    fn builds_zig_arguments() {
        let hal = Path::new("/res/esp32-hal");
        let args = zig_compile_args(
            hal,
            Path::new("/b/sketch.cpp"),
            Path::new("/b/sketch.wasm"),
            false,
        );
        assert_eq!(&args[..3], &["c++", "-target", "wasm32-wasi"]);
        assert!(args.contains(&"-mexec-model=reactor".to_string()));
        assert!(args.contains(&"-fno-exceptions".to_string()));
        let inc = args.iter().position(|a| a == "-I").unwrap();
        assert_eq!(Path::new(&args[inc + 1]), hal.join("include"));
        assert_eq!(
            Path::new(&args[inc + 2]),
            hal.join("src").join("cirku_hal.cpp")
        );
        assert_eq!(args[inc + 3], Path::new("/b/sketch.cpp").to_string_lossy());
        assert_eq!(
            &args[args.len() - 3..args.len() - 1],
            &["-Wl,--strip-all", "-o"]
        );
    }

    #[test]
    fn maps_clang_diagnostics_to_the_sketch() {
        let stderr = "hal-mqtt.ino:12:5: error: use of undeclared identifier 'foo'\n   12 |     foo();\n      |     ^\nhal-mqtt.ino:3:7: warning: unused variable 'x' [-Wunused-variable]\nerror: sub-compilation failed\n";
        let diags = parse_gcc_diagnostics(stderr, "hal-mqtt.ino");
        assert_eq!(diags.len(), 2);
        assert_eq!(diags[0].file, "hal-mqtt.ino");
        assert_eq!((diags[0].line, diags[0].column), (12, 5));
        assert_eq!(diags[0].message, "use of undeclared identifier 'foo'");
        assert_eq!(diags[1].severity, "warning");
    }

    /// Builds the hal-mqtt fixture with the dev copy of Zig (`prefetch-toolchains.mjs --only=zig`) and
    /// checks it equals the committed fixture wasm. Slow on a cold cache: `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn bundled_zig_builds_the_hal_fixture() {
        let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let zig = manifest.join("resources").join("zig").join(ZIG_BINARY);
        let hal = manifest.join("../../../packages/esp32-hal");
        let fixtures = manifest.join("../../../packages/emulators/src/fixtures/esp32");
        let source = fs::read_to_string(fixtures.join("hal-mqtt/hal-mqtt.ino")).unwrap();
        let expected = fs::read(fixtures.join("hal-mqtt.wasm")).unwrap();

        let work = std::env::temp_dir().join("cirku-esp32-hal-test");
        fs::create_dir_all(&work).unwrap();
        let cpp = work.join("sketch.cpp");
        let out = work.join("sketch.wasm");
        let _ = fs::remove_file(&out);
        fs::write(&cpp, assemble_sketch_cpp(&source, "hal-mqtt.ino")).unwrap();
        let status = Command::new(zig)
            .args(zig_compile_args(&hal, &cpp, &out, false))
            .env("ZIG_GLOBAL_CACHE_DIR", work.join("zig-cache"))
            .env("ZIG_LOCAL_CACHE_DIR", work.join("zig-cache"))
            .status()
            .unwrap();
        assert!(status.success());
        assert_eq!(fs::read(&out).unwrap(), expected);
    }
}
