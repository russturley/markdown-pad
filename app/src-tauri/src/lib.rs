use std::fs;

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Could not read {}: {}", path, e))
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    if let Some(parent) = std::path::Path::new(&path).parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return Err(format!("Could not create {}: {}", parent.display(), e));
        }
    }
    fs::write(&path, contents).map_err(|e| format!("Could not write {}: {}", path, e))
}

#[tauri::command]
fn copy_file(src: String, dest: String) -> Result<(), String> {
    if let Some(parent) = std::path::Path::new(&dest).parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return Err(format!("Could not create {}: {}", parent.display(), e));
        }
    }
    fs::copy(&src, &dest)
        .map(|_| ())
        .map_err(|e| format!("Could not copy {} -> {}: {}", src, dest, e))
}

#[tauri::command]
fn write_image_file(path: String, contents: Vec<u8>) -> Result<(), String> {
    if let Some(parent) = std::path::Path::new(&path).parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return Err(format!("Could not create {}: {}", parent.display(), e));
        }
    }
    fs::write(&path, contents).map_err(|e| format!("Could not write {}: {}", path, e))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            write_text_file,
            copy_file,
            write_image_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
