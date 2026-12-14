use std::fs;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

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

/* ------------- OS file-open (double-click / file association) ------------- */

#[derive(Default)]
struct PendingOpen(Mutex<Option<String>>);

/// The document path a second launch was asked to open, if not yet delivered.
#[tauri::command]
fn take_pending_open(state: tauri::State<PendingOpen>) -> Option<String> {
    state.0.lock().unwrap().take()
}

/// First existing .md/.markdown file among the launch arguments. argv[0] (the
/// exe) never matches the extension filter, so no index bookkeeping needed.
fn extract_file_path(args: &[String]) -> Option<String> {
    args.iter()
        .map(|a| a.trim().trim_matches('"').to_string())
        .find(|p| {
            let path = std::path::Path::new(p);
            path.is_file()
                && path
                    .extension()
                    .map(|e| e.to_string_lossy().to_lowercase())
                    .is_some_and(|e| e == "md" || e == "markdown")
        })
}

fn focus_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let pending = PendingOpen::default();
    let argv: Vec<String> = std::env::args().collect();
    if let Some(p) = extract_file_path(&argv) {
        *pending.0.lock().unwrap() = Some(p);
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // A second process was launched (e.g. double-click on a .md file
            // while Markdown Pad is already running). Forward its document to
            // this instance instead of opening a new window, and raise it.
            if let Some(p) = extract_file_path(&args) {
                let state = app.state::<PendingOpen>();
                *state.0.lock().unwrap() = Some(p.clone());
                let _ = app.emit("open-file", p);
            }
            focus_main(app);
        }))
        .manage(pending)
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            write_text_file,
            copy_file,
            write_image_file,
            take_pending_open
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
