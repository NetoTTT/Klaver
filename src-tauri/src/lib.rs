mod synth;
use tauri::Manager;
use std::fs;
use std::io::Read;
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};

#[tauri::command]
fn list_midi_files(path: String) -> Vec<String> {
    let mut files = Vec::new();
    let Ok(entries) = fs::read_dir(&path) else { return files; };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(".mid") || name.ends_with(".midi") {
            files.push(name);
        }
    }
    files.sort();
    files
}

#[tauri::command]
fn read_midi_file(path: String) -> Result<String, String> {
    let mut file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(BASE64.encode(&buf))
}

// ── Synth commands ────────────────────────────────────────────────────────────

#[tauri::command]
fn synth_load_sf2(path: String) -> Result<(), String> {
    synth::load_sf2(&path)
}

#[tauri::command]
fn synth_note_on(channel: i32, key: i32, velocity: i32) {
    synth::note_on(channel, key, velocity);
}

#[tauri::command]
fn synth_note_off(channel: i32, key: i32) {
    synth::note_off(channel, key);
}

#[tauri::command]
fn synth_set_volume(volume: f32) {
    synth::set_volume(volume);
}

#[tauri::command]
fn synth_set_sustain(on: bool) {
    synth::set_sustain(on);
}

#[tauri::command]
fn synth_is_loaded() -> bool {
    synth::is_loaded()
}

#[tauri::command]
fn synth_list_bundled(app: tauri::AppHandle) -> Vec<(String, String)> {
    let Ok(res_dir) = app.path().resource_dir() else { return vec![]; };
    let sf2_dir = res_dir.join("sf2");
    let Ok(entries) = fs::read_dir(&sf2_dir) else { return vec![]; };
    let mut list: Vec<(String, String)> = entries
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let ext  = path.extension()?.to_str()?.to_lowercase();
            if ext == "sf2" {
                let name = path.file_name()?.to_string_lossy().to_string();
                let full = path.to_string_lossy().to_string();
                Some((name, full))
            } else {
                None
            }
        })
        .collect();
    list.sort_by(|a, b| a.0.cmp(&b.0));
    list
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            list_midi_files,
            read_midi_file,
            synth_load_sf2, synth_note_on, synth_note_off,
            synth_set_volume, synth_set_sustain, synth_is_loaded, synth_list_bundled,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
