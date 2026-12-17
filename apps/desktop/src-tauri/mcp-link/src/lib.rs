//! The local MCP link (ADR-060).
//!
//! * [`bridge`]: what `cirku mcp` runs. Speaks MCP over stdio (one JSON message per line) and relays
//!   to the running Cirku app over a loopback socket, after proving it knows the session token.
//! * [`server`]: the app side of that socket. Accepts only connections that present the token.
//! * [`discovery`]: the file the app writes (port + token), readable only by the user.
//!
//! The MCP tools themselves live in the app (TypeScript, `packages/project-api/src/mcp.ts`), so they
//! are exactly the project-api commands. This crate only moves lines and answers "Open Cirku first".

pub mod bridge;
pub mod discovery;
pub mod server;

/// Protocol versions the app-side handler speaks (newest first). Keep in sync with `mcp.ts`.
pub const SUPPORTED_VERSIONS: &[&str] = &[
    "2026-07-28",
    "2025-11-25",
    "2025-06-18",
    "2025-03-26",
    "2024-11-05",
];
/// Versions that use the `initialize` handshake.
pub const LEGACY_VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// Longest line accepted on the socket or stdin (a screenshot reply is a few MB of base64).
pub const MAX_LINE_BYTES: usize = 32 * 1024 * 1024;

/// Reads one `\n`-terminated line of at most `max` bytes. `Ok(None)` at end of input.
pub fn read_limited_line<R: std::io::BufRead>(
    reader: &mut R,
    max: usize,
) -> std::io::Result<Option<String>> {
    let mut buf: Vec<u8> = Vec::new();
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            if buf.is_empty() {
                return Ok(None);
            }
            break;
        }
        match available.iter().position(|b| *b == b'\n') {
            Some(i) => {
                buf.extend_from_slice(&available[..i]);
                reader.consume(i + 1);
                break;
            }
            None => {
                let n = available.len();
                buf.extend_from_slice(available);
                reader.consume(n);
            }
        }
        if buf.len() > max {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "line too long",
            ));
        }
    }
    if buf.len() > max {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "line too long",
        ));
    }
    if buf.last() == Some(&b'\r') {
        buf.pop();
    }
    Ok(Some(String::from_utf8_lossy(&buf).into_owned()))
}
