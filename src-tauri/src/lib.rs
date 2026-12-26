mod library_store;
mod media_protocol;
mod scanner;
mod tray;

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use library_store::{load_snapshot, save_snapshot, NativeLibrarySnapshot};
use media_protocol::{handle_voxmedia_request, MediaRegistry};
use scanner::{scan_paths, NativeScanResult};

pub const OPEN_PATHS_EVENT: &str = "vox://open-paths";

pub struct AppState {
    registry: Arc<MediaRegistry>,
    data_dir: PathBuf,
    covers_dir: PathBuf,
    startup_paths: Mutex<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppDiagnostics {
    version: String,
    data_dir: String,
    registered_audio_count: usize,
    platform: String,
}

#[tauri::command]
async fn scan_audio_paths(
    paths: Vec<String>,
    state: State<'_, AppState>,
) -> Result<NativeScanResult, String> {
    let covers_dir = state.covers_dir.clone();
    let registry = Arc::clone(&state.registry);
    tauri::async_runtime::spawn_blocking(move || scan_paths(&paths, &covers_dir, &registry))
        .await
        .map_err(|e| format!("Audio scan task failed: {e}"))
}

#[tauri::command]
fn load_native_library(state: State<'_, AppState>) -> Result<NativeLibrarySnapshot, String> {
    load_snapshot(&state.data_dir, &state.registry)
}

#[tauri::command]
fn save_native_library(
    snapshot: NativeLibrarySnapshot,
    state: State<'_, AppState>,
) -> Result<(), String> {
    save_snapshot(&state.data_dir, &snapshot)
}

#[tauri::command]
fn remove_native_track(track_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.registry.unregister_audio(&track_id);
    Ok(())
}

#[tauri::command]
fn take_startup_paths(state: State<'_, AppState>) -> Vec<String> {
    match state.startup_paths.lock() {
        Ok(mut paths) => std::mem::take(&mut *paths),
        Err(_) => Vec::new(),
    }
}

#[tauri::command]
fn get_app_diagnostics(state: State<'_, AppState>) -> AppDiagnostics {
    AppDiagnostics {
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: state.data_dir.to_string_lossy().into_owned(),
        registered_audio_count: state.registry.audio_count(),
        platform: std::env::consts::OS.to_string(),
    }
}

fn collect_existing_paths(args: impl IntoIterator<Item = String>) -> Vec<String> {
    args.into_iter()
        .filter(|arg| !arg.starts_with('-'))
        .filter(|arg| PathBuf::from(arg).exists())
        .collect()
}

fn emit_open_paths(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit(OPEN_PATHS_EVENT, paths);
    } else {
        let _ = app.emit(OPEN_PATHS_EVENT, paths);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_cli_paths = collect_existing_paths(std::env::args().skip(1));

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            tray::show_main_window(app);
            let paths = collect_existing_paths(argv.into_iter().skip(1));
            emit_open_paths(app, paths);
        }))
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("voxmedia", |ctx, request, responder| {
            let registry = Arc::clone(&ctx.app_handle().state::<AppState>().registry);
            std::thread::spawn(move || {
                let response = handle_voxmedia_request(registry, request);
                responder.respond(response);
            });
        })
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("vox"));
            let covers_dir = data_dir.join("covers");
            let _ = fs::create_dir_all(&covers_dir);

            let registry = Arc::new(MediaRegistry::new(covers_dir.clone()));

            app.manage(AppState {
                registry,
                data_dir,
                covers_dir,
                startup_paths: Mutex::new(initial_cli_paths.clone()),
            });

            if let Err(err) = tray::build_tray(app.handle()) {
                eprintln!("VOX tray icon initialization warning: {err}");
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_audio_paths,
            load_native_library,
            save_native_library,
            remove_native_track,
            take_startup_paths,
            get_app_diagnostics,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VOX desktop application");
}
