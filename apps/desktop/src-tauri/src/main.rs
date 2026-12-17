// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `cirku mcp` is the MCP bridge for Claude Desktop / Claude Code: stdio only, no window.
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        std::process::exit(cirku_lib::run_mcp_bridge());
    }
    cirku_lib::run()
}
