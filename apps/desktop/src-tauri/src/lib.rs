// Native commands go in src/commands/<area>.rs and are registered here (vault skill: tauri-command).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Cirku");
}
