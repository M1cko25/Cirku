//! The bundled `arduino-data` ships as ONE zip resource (`arduino-bundle/arduino-data.zip`) and is
//! unpacked on first launch (ADR-076). Thousands of loose AVR files made linuxdeploy (AppImage)
//! crash and slowed the installers; one archive avoids both. `cirku-bundle.json` stays next to the
//! zip as a plain file, so versions can be compared without unpacking.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter};
use std::path::Path;

/// Folder name of the bundled resource (see `bundle.resources` in `tauri.conf.json`).
pub const BUNDLE_DIR: &str = "arduino-bundle";
/// The archive inside [`BUNDLE_DIR`].
pub const BUNDLE_ZIP: &str = "arduino-data.zip";
/// The meta file that marks a finished unpack (written last by the caller).
pub const BUNDLE_META: &str = "cirku-bundle.json";

/// Unpacks `archive` into `dest`, calling `progress(percent)` (0-99) as entries are written.
/// Entries that would leave `dest` are refused; unix permission bits are restored so the bundled
/// compiler binaries stay executable. The meta file is skipped (the caller copies it last).
pub fn unpack(
    archive: &Path,
    dest: &Path,
    progress: &mut dyn FnMut(u8),
) -> Result<(), String> {
    let file = File::open(archive).map_err(|e| format!("Failed to open the AVR bundle: {e}"))?;
    let mut zip = zip::ZipArchive::new(BufReader::new(file))
        .map_err(|e| format!("The AVR bundle is damaged: {e}"))?;
    let total = zip.len().max(1);
    let mut last = 0u8;
    for i in 0..zip.len() {
        let mut entry = zip
            .by_index(i)
            .map_err(|e| format!("The AVR bundle is damaged: {e}"))?;
        let Some(rel) = entry.enclosed_name() else {
            return Err(format!("Unsafe path in the AVR bundle: {}", entry.name()));
        };
        if !entry.is_dir() && rel != Path::new(BUNDLE_META) {
            let out = dest.join(&rel);
            if let Some(parent) = out.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("Unpack failed: {e}"))?;
            }
            let mut writer =
                BufWriter::new(File::create(&out).map_err(|e| format!("Unpack failed: {e}"))?);
            io::copy(&mut entry, &mut writer).map_err(|e| format!("Unpack failed: {e}"))?;
            #[cfg(unix)]
            if let Some(mode) = entry.unix_mode() {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&out, fs::Permissions::from_mode(mode & 0o777));
            }
        }
        let pct = ((i + 1) * 100 / total).min(99) as u8;
        if pct >= last.saturating_add(2) || pct == 99 {
            last = pct;
            progress(pct);
        }
    }
    Ok(())
}

/// False when an `avr-g++` in `data_dir` is not executable. Releases up to v1.0.5 unpacked the
/// compiler like that on Linux and macOS, with the same versions in the meta file, so only this
/// tells that it must be unpacked again.
#[cfg(unix)]
pub fn compiler_can_run(data_dir: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    let Ok(versions) = fs::read_dir(data_dir.join("packages/arduino/tools/avr-gcc")) else {
        return true;
    };
    versions
        .flatten()
        .filter_map(|version| fs::metadata(version.path().join("bin/avr-g++")).ok())
        .all(|file| file.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
pub fn compiler_can_run(_data_dir: &Path) -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("cirku-bz-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn make_zip(path: &Path, files: &[(&str, &[u8])]) {
        let mut zip = zip::ZipWriter::new(File::create(path).unwrap());
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, bytes) in files {
            zip.start_file(*name, opts).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn unpacks_nested_files_reports_progress_and_skips_the_meta() {
        let root = temp_dir("ok");
        let archive = root.join("a.zip");
        make_zip(
            &archive,
            &[
                ("packages/arduino/hardware/avr/1.8.6/boards.txt", b"uno"),
                ("packages/arduino/tools/avr-gcc/bin/avr-gcc", b"bin"),
                (BUNDLE_META, b"{}"),
            ],
        );
        let dest = root.join("out");
        let mut seen: Vec<u8> = Vec::new();
        unpack(&archive, &dest, &mut |p| seen.push(p)).unwrap();
        assert_eq!(
            fs::read(dest.join("packages/arduino/hardware/avr/1.8.6/boards.txt")).unwrap(),
            b"uno"
        );
        assert!(dest.join("packages/arduino/tools/avr-gcc/bin/avr-gcc").is_file());
        assert!(!dest.join(BUNDLE_META).exists(), "the meta is the caller's last step");
        assert_eq!(seen.last(), Some(&99));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_a_path_that_leaves_the_destination() {
        let root = temp_dir("slip");
        let archive = root.join("a.zip");
        make_zip(&archive, &[("../evil.txt", b"x")]);
        let dest = root.join("out");
        assert!(unpack(&archive, &dest, &mut |_| {}).is_err());
        assert!(!root.join("evil.txt").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_missing_or_damaged_archive_is_an_error() {
        let root = temp_dir("bad");
        assert!(unpack(&root.join("none.zip"), &root.join("o"), &mut |_| {}).is_err());
        fs::write(root.join("junk.zip"), b"not a zip").unwrap();
        assert!(unpack(&root.join("junk.zip"), &root.join("o"), &mut |_| {}).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn a_compiler_without_the_executable_bit_is_found() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir("exec-bit");
        assert!(compiler_can_run(&dir), "nothing unpacked yet");
        let bin = dir.join("packages/arduino/tools/avr-gcc/7.3.0/bin");
        fs::create_dir_all(&bin).unwrap();
        let gpp = bin.join("avr-g++");
        fs::write(&gpp, b"x").unwrap();
        fs::set_permissions(&gpp, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(!compiler_can_run(&dir));
        fs::set_permissions(&gpp, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(compiler_can_run(&dir));
        let _ = fs::remove_dir_all(&dir);
    }
}
