//! Zig for ESP32 HAL builds, downloaded on first use (ADR-052). It is no longer bundled.
//!
//! The pinned release (version, archive, sha256, size) comes from `apps/desktop/toolchains.json`.
//! Install steps:
//! 1. Download to `<root>/<archive>.partial`. A partial left by an earlier cut-off download is
//!    resumed with an HTTP Range request.
//! 2. Check the sha256.
//! 3. Unpack only what `zig c++ -target wasm32-wasi` needs into `<root>/.<version>.staging`.
//! 4. Rename it to `<root>/<version>` and write `.cirku-complete` last.
//!
//! A version folder without the stamp, or a leftover staging folder, means "not installed". It
//! is deleted the next time the state is checked.

use super::toolchain_dirs::COMPLETE_STAMP;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

/// Core id the UI uses for Zig in Settings → Compilers and in the download prompt.
pub const ZIG_CORE_ID: &str = "cirku:zig";

const TOOLCHAINS_JSON: &str = include_str!("../../../toolchains.json");

/// What `zig c++ -target wasm32-wasi` reads. Paths are relative to the release root; the zig
/// binary is added on top. This list moved here from `prefetch-toolchains.mjs`; keep the two in
/// step.
pub const ZIG_KEEP: &[&str] = &[
    "LICENSE",
    "lib/std",
    "lib/c",
    "lib/c.zig",
    "lib/compiler_rt",
    "lib/compiler_rt.zig",
    "lib/ubsan_rt.zig",
    "lib/zig.h",
    "lib/include",
    "lib/libc/musl",
    "lib/libc/wasi",
    "lib/libc/include/generic-musl",
    "lib/libc/include/wasm-wasi-musl",
    "lib/libcxx",
    "lib/libcxxabi",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZigTarget {
    pub archive: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub root_dir: String,
    pub binary_name: String,
}

#[derive(Debug, Clone)]
pub struct ZigPin {
    pub version: String,
    pub url: String,
    pub target: ZigTarget,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ZigConfig {
    version: String,
    base_url: String,
    targets: std::collections::HashMap<String, ZigTarget>,
}

#[derive(Deserialize)]
struct ToolchainsFile {
    zig: ZigConfig,
}

fn host_triple() -> &'static str {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "aarch64") => "aarch64-pc-windows-msvc",
        ("windows", _) => "x86_64-pc-windows-msvc",
        ("macos", "aarch64") => "aarch64-apple-darwin",
        ("macos", _) => "x86_64-apple-darwin",
        (_, "aarch64") => "aarch64-unknown-linux-gnu",
        _ => "x86_64-unknown-linux-gnu",
    }
}

/// The pinned Zig release for this computer.
pub fn zig_pin() -> Result<ZigPin, String> {
    let file: ToolchainsFile = serde_json::from_str(TOOLCHAINS_JSON)
        .map_err(|e| format!("toolchains.json is invalid: {e}"))?;
    let triple = host_triple();
    let target = file
        .zig
        .targets
        .get(triple)
        .cloned()
        .ok_or_else(|| format!("No ESP32 compiler (Zig) build for {triple}"))?;
    Ok(ZigPin {
        url: format!("{}/{}", file.zig.base_url, target.archive),
        version: file.zig.version,
        target,
    })
}

/// Rounded download size in MB (decimal), as shown in the UI.
pub fn approx_download_mb(pin: &ZigPin) -> u32 {
    ((pin.target.size_bytes + 500_000) / 1_000_000) as u32
}

pub fn version_dir(root: &Path, pin: &ZigPin) -> PathBuf {
    root.join(&pin.version)
}

fn staging_dir(root: &Path, pin: &ZigPin) -> PathBuf {
    root.join(format!(".{}.staging", pin.version))
}

fn partial_path(root: &Path, pin: &ZigPin) -> PathBuf {
    root.join(format!("{}.partial", pin.target.archive))
}

pub fn zig_exe(root: &Path, pin: &ZigPin) -> PathBuf {
    version_dir(root, pin).join(&pin.target.binary_name)
}

/// Zig's compile cache. It sits under the Zig root so that Remove frees it too.
pub fn zig_cache_dir(root: &Path) -> PathBuf {
    root.join("cache")
}

/// Whether the pinned Zig is installed. Unless an install is running (`installing`), this also
/// deletes leftovers: version folders without the stamp and staging folders. A `.partial`
/// download is kept so it can be resumed.
pub fn zig_installed(root: &Path, pin: &ZigPin, installing: bool) -> bool {
    let dir = version_dir(root, pin);
    let complete = dir.join(COMPLETE_STAMP).is_file() && zig_exe(root, pin).is_file();
    if installing {
        return complete;
    }
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if !path.is_dir() || name == "cache" {
                continue;
            }
            let stale = name.ends_with(".staging") || !path.join(COMPLETE_STAMP).is_file();
            if stale || (path == dir && !complete) {
                let _ = fs::remove_dir_all(&path);
            }
        }
    }
    complete
}

/// The relative path below the release root that should be unpacked, or `None` to skip.
/// Rejects anything outside the root (`..`, absolute paths).
pub fn keep_entry(entry_path: &str, pin_target: &ZigTarget) -> Option<PathBuf> {
    let normalized = entry_path.replace('\\', "/");
    let rel = normalized.strip_prefix(&format!("{}/", pin_target.root_dir))?;
    let rel = rel.trim_end_matches('/');
    if rel.is_empty() {
        return None;
    }
    let path = PathBuf::from(rel);
    if !path.components().all(|c| matches!(c, Component::Normal(_))) {
        return None;
    }
    let wanted = rel == pin_target.binary_name
        || ZIG_KEEP
            .iter()
            .any(|k| rel == *k || rel.starts_with(&format!("{k}/")));
    wanted.then_some(path)
}

fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = BufReader::new(File::open(path)?);
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

fn agent() -> Result<ureq::Agent, String> {
    let tls = native_tls::TlsConnector::new().map_err(|e| format!("TLS setup failed: {e}"))?;
    Ok(ureq::AgentBuilder::new()
        .tls_connector(Arc::new(tls))
        .timeout_connect(Duration::from_secs(30))
        .timeout_read(Duration::from_secs(60))
        .build())
}

/// Downloads `pin.url` to the `.partial` file, resuming when one exists. `progress(bytes, total)`.
fn download(
    root: &Path,
    pin: &ZigPin,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<PathBuf, String> {
    let partial = partial_path(root, pin);
    let total = pin.target.size_bytes;
    let mut have = fs::metadata(&partial).map(|m| m.len()).unwrap_or(0);
    if have > total {
        let _ = fs::remove_file(&partial);
        have = 0;
    }
    if have == total {
        return Ok(partial);
    }
    let agent = agent()?;
    let mut request = agent.get(&pin.url);
    if have > 0 {
        request = request.set("Range", &format!("bytes={have}-"));
    }
    let response = match request.call() {
        Ok(r) => r,
        Err(ureq::Error::Status(416, _)) => {
            // The server rejected the resume offset; start over once.
            let _ = fs::remove_file(&partial);
            agent
                .get(&pin.url)
                .call()
                .map_err(|e| format!("Download failed: {e}"))?
        }
        Err(e) => return Err(format!("Download failed: {e}")),
    };
    let resumed = response.status() == 206 && have > 0;
    let mut file = if resumed {
        OpenOptions::new().append(true).open(&partial)
    } else {
        have = 0;
        File::create(&partial)
    }
    .map_err(|e| format!("Failed to write the download: {e}"))?;

    let mut reader = response.into_reader();
    let mut buf = vec![0u8; 1 << 16];
    progress(have, total);
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Download interrupted: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n])
            .map_err(|e| format!("Failed to write the download: {e}"))?;
        have += n as u64;
        progress(have, total);
    }
    file.flush()
        .map_err(|e| format!("Failed to write the download: {e}"))?;
    Ok(partial)
}

fn unpack_zip(archive: &Path, target: &ZigTarget, dest: &Path) -> Result<(), String> {
    let file = File::open(archive).map_err(|e| format!("Failed to open the download: {e}"))?;
    let mut zip =
        zip::ZipArchive::new(BufReader::new(file)).map_err(|e| format!("Bad zip archive: {e}"))?;
    for i in 0..zip.len() {
        let mut entry = zip
            .by_index(i)
            .map_err(|e| format!("Bad zip archive: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let Some(rel) = keep_entry(entry.name(), target) else {
            continue;
        };
        let out = dest.join(rel);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Unpack failed: {e}"))?;
        }
        let mut writer =
            BufWriter::new(File::create(&out).map_err(|e| format!("Unpack failed: {e}"))?);
        io::copy(&mut entry, &mut writer).map_err(|e| format!("Unpack failed: {e}"))?;
    }
    Ok(())
}

fn unpack_tar_xz(
    archive: &Path,
    target: &ZigTarget,
    dest: &Path,
    scratch: &Path,
) -> Result<(), String> {
    // lzma-rs decodes into a writer; the .tar goes to a scratch file (not memory).
    let tar_path = scratch.join("zig.tar");
    {
        let mut input = BufReader::new(
            File::open(archive).map_err(|e| format!("Failed to open the download: {e}"))?,
        );
        let mut output =
            BufWriter::new(File::create(&tar_path).map_err(|e| format!("Unpack failed: {e}"))?);
        lzma_rs::xz_decompress(&mut input, &mut output)
            .map_err(|e| format!("Bad tar.xz archive: {e:?}"))?;
        output.flush().map_err(|e| format!("Unpack failed: {e}"))?;
    }
    let mut tar_file = File::open(&tar_path).map_err(|e| format!("Unpack failed: {e}"))?;
    tar_file
        .seek(SeekFrom::Start(0))
        .map_err(|e| format!("Unpack failed: {e}"))?;
    let mut tar = tar::Archive::new(BufReader::new(tar_file));
    for entry in tar.entries().map_err(|e| format!("Bad tar archive: {e}"))? {
        let mut entry = entry.map_err(|e| format!("Bad tar archive: {e}"))?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let name = entry
            .path()
            .map_err(|e| format!("Bad tar archive: {e}"))?
            .to_string_lossy()
            .to_string();
        let Some(rel) = keep_entry(&name, target) else {
            continue;
        };
        let out = dest.join(rel);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Unpack failed: {e}"))?;
        }
        // `unpack` keeps the file mode, so the zig binary stays executable.
        entry
            .unpack(&out)
            .map_err(|e| format!("Unpack failed: {e}"))?;
    }
    let _ = fs::remove_file(&tar_path);
    Ok(())
}

/// Progress of an install: `(percent, message)`.
pub type ProgressFn<'a> = &'a mut dyn FnMut(u8, String);

/// Downloads, verifies and unpacks the pinned Zig into `root` (see the module docs).
pub fn install_zig(root: &Path, pin: &ZigPin, progress: ProgressFn) -> Result<PathBuf, String> {
    fs::create_dir_all(root).map_err(|e| format!("Failed to create {}: {e}", root.display()))?;
    let mb = approx_download_mb(pin);
    let mut last = u8::MAX;
    let archive = download(root, pin, &mut |have, total| {
        let pct = (have.saturating_mul(90) / total.max(1)).min(90) as u8;
        if pct != last {
            last = pct;
            progress(
                pct,
                format!(
                    "Downloading the ESP32 compiler… {} of ~{mb} MB",
                    have / 1_000_000
                ),
            );
        }
    })?;
    install_from_archive(root, pin, &archive, progress)
}

/// Steps 2–4 for an archive already on disk (split out for tests).
pub fn install_from_archive(
    root: &Path,
    pin: &ZigPin,
    archive: &Path,
    progress: ProgressFn,
) -> Result<PathBuf, String> {
    progress(91, "Checking the download…".to_string());
    let digest = sha256_file(archive).map_err(|e| format!("Failed to read the download: {e}"))?;
    if !digest.eq_ignore_ascii_case(&pin.target.sha256) {
        let _ = fs::remove_file(archive);
        return Err(
            "The ESP32 compiler download was damaged (checksum mismatch). Try again.".to_string(),
        );
    }

    progress(93, "Unpacking the ESP32 compiler…".to_string());
    let staging = staging_dir(root, pin);
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(|e| format!("Unpack failed: {e}"))?;
    let unpacked = if pin.target.archive.ends_with(".zip") {
        unpack_zip(archive, &pin.target, &staging)
    } else {
        unpack_tar_xz(archive, &pin.target, &staging, root)
    };
    if let Err(e) = unpacked {
        let _ = fs::remove_dir_all(&staging);
        return Err(e);
    }
    if !staging.join(&pin.target.binary_name).is_file() {
        let _ = fs::remove_dir_all(&staging);
        return Err(format!("The download has no {}", pin.target.binary_name));
    }
    let meta = format!(
        "{{\n  \"bundle\": {{ \"version\": \"{}\", \"archive\": \"{}\", \"sha256\": \"{}\" }}\n}}\n",
        pin.version, pin.target.archive, pin.target.sha256
    );
    fs::write(staging.join("cirku-zig.json"), meta).map_err(|e| format!("Unpack failed: {e}"))?;

    let dest = version_dir(root, pin);
    let _ = fs::remove_dir_all(&dest);
    fs::rename(&staging, &dest).map_err(|e| format!("Failed to finish the install: {e}"))?;
    fs::write(dest.join(COMPLETE_STAMP), &pin.version)
        .map_err(|e| format!("Failed to finish the install: {e}"))?;
    let _ = fs::remove_file(archive);
    progress(
        100,
        format!("ESP32 compiler (Zig {}) installed", pin.version),
    );
    Ok(dest)
}

/// Deletes every installed Zig version, partial download and the compile cache.
pub fn remove_zig(root: &Path) -> Result<(), String> {
    if root.exists() {
        fs::remove_dir_all(root)
            .map_err(|e| format!("Failed to remove the ESP32 compiler: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("cirku-zig-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn test_pin(archive: &str, sha256: String) -> ZigPin {
        ZigPin {
            version: "0.17.1".into(),
            url: "https://example.invalid/zig".into(),
            target: ZigTarget {
                archive: archive.into(),
                sha256,
                size_bytes: 1,
                root_dir: "zig-x-0.17.1".into(),
                binary_name: "zig".into(),
            },
        }
    }

    fn sample_files() -> Vec<(&'static str, &'static [u8])> {
        vec![
            ("zig-x-0.17.1/zig", b"ELF"),
            ("zig-x-0.17.1/LICENSE", b"MIT"),
            ("zig-x-0.17.1/lib/std/std.zig", b"pub"),
            ("zig-x-0.17.1/lib/libc/glibc/huge.h", b"drop me"),
            ("zig-x-0.17.1/doc/langref.html", b"drop me"),
        ]
    }

    fn sha_hex(bytes: &[u8]) -> String {
        Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    fn assert_trimmed(dest: &Path) {
        assert!(dest.join("zig").is_file());
        assert!(dest.join("LICENSE").is_file());
        assert!(dest.join("lib/std/std.zig").is_file());
        assert!(!dest.join("lib/libc/glibc").exists());
        assert!(!dest.join("doc").exists());
        assert!(dest.join(COMPLETE_STAMP).is_file());
    }

    #[test]
    fn the_pin_for_this_computer_is_in_toolchains_json() {
        let pin = zig_pin().unwrap();
        assert_eq!(pin.version, "0.17.1");
        assert_eq!(pin.target.sha256.len(), 64);
        assert!(pin.url.ends_with(&pin.target.archive));
        assert!((50..=110).contains(&approx_download_mb(&pin)));
    }

    #[test]
    fn keeps_only_the_trim_list_inside_the_root() {
        let pin = test_pin("z.zip", String::new());
        let t = &pin.target;
        assert_eq!(
            keep_entry("zig-x-0.17.1/zig", t),
            Some(PathBuf::from("zig"))
        );
        assert!(keep_entry("zig-x-0.17.1/lib/std/a.zig", t).is_some());
        assert!(keep_entry("zig-x-0.17.1\\lib\\c.zig", t).is_some());
        assert!(keep_entry("zig-x-0.17.1/lib/stdx/a.zig", t).is_none());
        assert!(keep_entry("zig-x-0.17.1/doc/x", t).is_none());
        assert!(keep_entry("other/zig", t).is_none());
        assert!(keep_entry("zig-x-0.17.1/lib/std/../../../evil", t).is_none());
    }

    #[test]
    fn installs_a_zip_trimmed_and_stamped() {
        let root = temp_dir("zip");
        let archive = root.join("z.zip");
        {
            let mut zip = zip::ZipWriter::new(File::create(&archive).unwrap());
            let opts = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            for (name, bytes) in sample_files() {
                zip.start_file(name, opts).unwrap();
                zip.write_all(bytes).unwrap();
            }
            zip.finish().unwrap();
        }
        let pin = test_pin("z.zip", sha_hex(&fs::read(&archive).unwrap()));
        let dest = install_from_archive(&root, &pin, &archive, &mut |_, _| {}).unwrap();
        assert_trimmed(&dest);
        assert!(
            !archive.exists(),
            "the download is deleted after the install"
        );
        assert!(zig_installed(&root, &pin, false));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn installs_a_tar_xz_trimmed_and_stamped() {
        let root = temp_dir("txz");
        let mut tar_bytes = Vec::new();
        {
            let mut builder = tar::Builder::new(&mut tar_bytes);
            for (name, bytes) in sample_files() {
                let mut header = tar::Header::new_gnu();
                header.set_size(bytes.len() as u64);
                header.set_mode(0o755);
                header.set_cksum();
                builder.append_data(&mut header, name, bytes).unwrap();
            }
            builder.finish().unwrap();
        }
        let mut xz = Vec::new();
        lzma_rs::xz_compress(&mut &tar_bytes[..], &mut xz).unwrap();
        let archive = root.join("z.tar.xz");
        fs::write(&archive, &xz).unwrap();
        let pin = test_pin("z.tar.xz", sha_hex(&xz));
        let dest = install_from_archive(&root, &pin, &archive, &mut |_, _| {}).unwrap();
        assert_trimmed(&dest);
        assert!(!root.join("zig.tar").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_damaged_download_is_rejected_and_deleted() {
        let root = temp_dir("bad");
        let archive = root.join("z.zip");
        fs::write(&archive, b"not a zip").unwrap();
        let pin = test_pin("z.zip", "0".repeat(64));
        let err = install_from_archive(&root, &pin, &archive, &mut |_, _| {}).unwrap_err();
        assert!(err.contains("checksum"));
        assert!(!archive.exists());
        assert!(!version_dir(&root, &pin).exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn missing_stamp_is_not_installed_and_is_cleaned() {
        let root = temp_dir("stamp");
        let pin = test_pin("z.zip", String::new());
        let dir = version_dir(&root, &pin);
        fs::create_dir_all(dir.join("lib")).unwrap();
        fs::write(dir.join("zig"), b"ELF").unwrap();
        fs::create_dir_all(staging_dir(&root, &pin)).unwrap();
        fs::write(partial_path(&root, &pin), b"half").unwrap();
        fs::create_dir_all(zig_cache_dir(&root)).unwrap();

        // While an install runs nothing is touched.
        assert!(!zig_installed(&root, &pin, true));
        assert!(dir.exists());

        assert!(!zig_installed(&root, &pin, false));
        assert!(!dir.exists());
        assert!(!staging_dir(&root, &pin).exists());
        assert!(partial_path(&root, &pin).exists(), "partial kept to resume");
        assert!(zig_cache_dir(&root).exists());

        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("zig"), b"ELF").unwrap();
        fs::write(dir.join(COMPLETE_STAMP), b"0.17.1").unwrap();
        assert!(zig_installed(&root, &pin, false));
        let _ = fs::remove_dir_all(&root);
    }
}
