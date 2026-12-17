//! The file the running app writes so the bridge can find it: `{port, token, pid}`.
//! The token is random per app session. The file is created with mode 0600 on Unix; on Windows
//! it lives under the user's own `%LOCALAPPDATA%`, whose ACL already limits it to the user.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub const DIR_ENV: &str = "CIRKU_MCP_DIR";
pub const FILE_NAME: &str = "session.json";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Endpoint {
    pub port: u16,
    pub token: String,
    pub pid: u32,
}

pub fn default_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os(DIR_ENV).filter(|d| !d.is_empty()) {
        return PathBuf::from(dir);
    }
    let var = |k: &str| std::env::var_os(k).map(PathBuf::from);
    #[cfg(windows)]
    {
        var("LOCALAPPDATA")
            .unwrap_or_else(std::env::temp_dir)
            .join("Cirku")
            .join("mcp")
    }
    #[cfg(target_os = "macos")]
    {
        var("HOME")
            .unwrap_or_else(std::env::temp_dir)
            .join("Library/Application Support/Cirku/mcp")
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        var("XDG_DATA_HOME")
            .or_else(|| var("HOME").map(|h| h.join(".local/share")))
            .unwrap_or_else(std::env::temp_dir)
            .join("cirku/mcp")
    }
}

pub fn file_path(dir: &Path) -> PathBuf {
    dir.join(FILE_NAME)
}

pub fn write_endpoint(dir: &Path, endpoint: &Endpoint) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)?;
    }
    #[cfg(not(unix))]
    fs::create_dir_all(dir)?;

    let json = serde_json::json!({
        "port": endpoint.port,
        "token": endpoint.token,
        "pid": endpoint.pid,
    })
    .to_string();
    let tmp = dir.join(format!("{FILE_NAME}.{}.tmp", endpoint.pid));
    {
        use io::Write;
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp, file_path(dir))
}

pub fn read_endpoint(dir: &Path) -> Option<Endpoint> {
    let text = fs::read_to_string(file_path(dir)).ok()?;
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    Some(Endpoint {
        port: u16::try_from(v.get("port")?.as_u64()?).ok()?,
        token: v.get("token")?.as_str()?.to_string(),
        pid: u32::try_from(v.get("pid")?.as_u64()?).unwrap_or(0),
    })
}

pub fn remove_endpoint(dir: &Path) {
    let _ = fs::remove_file(file_path(dir));
}

/// 256-bit random token as hex.
pub fn new_token() -> io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| io::Error::other(e.to_string()))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Compares two tokens without stopping at the first difference.
pub fn tokens_match(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}
