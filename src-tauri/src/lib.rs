#[cfg(desktop)]
mod downloader;
mod library_store;
mod media_protocol;
mod scanner;
#[cfg(desktop)]
mod tray;

use std::fs::{self, File};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
#[cfg(desktop)]
use tauri::Emitter;
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

#[cfg(desktop)]
use downloader::{
    resolve_exportify_csv, resolve_url, start_download_job,
    tools::{check_tools, install_or_update_tools, DownloaderToolsStatus},
    DownloadJobRequest, DownloadManager, ResolvedPlaylist,
};
use library_store::{load_snapshot, save_snapshot, NativeLibrarySnapshot};
use media_protocol::{handle_voxmedia_request_with_opener, MediaRegistry};
use scanner::{default_device_music_dirs, scan_paths_with_uri_opener, NativeScanResult};

#[cfg(desktop)]
pub const OPEN_PATHS_EVENT: &str = "vox://open-paths";

pub struct AppState {
    registry: Arc<MediaRegistry>,
    data_dir: PathBuf,
    covers_dir: PathBuf,
    startup_paths: Mutex<Vec<String>>,
    #[cfg(desktop)]
    download_manager: Arc<DownloadManager>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppDiagnostics {
    version: String,
    data_dir: String,
    registered_audio_count: usize,
    platform: String,
    is_mobile: bool,
}

fn open_content_uri_file(app: &AppHandle, raw_uri: &str) -> Option<File> {
    let url = tauri::Url::parse(raw_uri).ok()?;
    let file_path = FilePath::Url(url);
    let mut options = OpenOptions::new();
    options.read(true);
    app.fs().open(file_path, options).ok()
}

fn derive_filename_from_uri(raw_uri: &str) -> (String, Option<String>) {
    let tail = raw_uri
        .rsplit('/')
        .next()
        .unwrap_or("audio.mp3")
        .split('?')
        .next()
        .unwrap_or("audio.mp3");
    let safe_name = if tail.contains('.') {
        tail.to_string()
    } else {
        format!("{tail}.mp3")
    };
    (safe_name, Some("Device".to_string()))
}

#[tauri::command]
async fn scan_audio_paths(
    app: AppHandle,
    paths: Vec<String>,
    state: State<'_, AppState>,
) -> Result<NativeScanResult, String> {
    let covers_dir = state.covers_dir.clone();
    let registry = Arc::clone(&state.registry);
    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        scan_paths_with_uri_opener(&paths, &covers_dir, &registry, |uri| {
            let file = open_content_uri_file(&app_handle, uri)?;
            let (filename, folder_hint) = derive_filename_from_uri(uri);
            Some((file, filename, folder_hint))
        })
    })
    .await
    .map_err(|e| format!("Audio scan task failed: {e}"))
}

#[tauri::command]
async fn scan_device_music(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<NativeScanResult, String> {
    let covers_dir = state.covers_dir.clone();
    let registry = Arc::clone(&state.registry);
    let audio_dir = app.path().audio_dir().ok();
    let dirs = default_device_music_dirs(audio_dir);
    if dirs.is_empty() {
        return Ok(NativeScanResult {
            tracks: Vec::new(),
            skipped_count: 0,
        });
    }
    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        scan_paths_with_uri_opener(&dirs, &covers_dir, &registry, |uri| {
            let file = open_content_uri_file(&app_handle, uri)?;
            let (filename, folder_hint) = derive_filename_from_uri(uri);
            Some((file, filename, folder_hint))
        })
    })
    .await
    .map_err(|e| format!("Device music scan task failed: {e}"))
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
        is_mobile: cfg!(mobile),
    }
}

#[cfg(desktop)]
#[tauri::command]
async fn check_downloader_tools(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DownloaderToolsStatus, String> {
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || check_tools(&app, &data_dir))
        .await
        .map_err(|e| format!("Tool check failed: {e}"))
}

#[cfg(desktop)]
#[tauri::command]
async fn install_downloader_tools(
    app: AppHandle,
    force_update_ytdlp: Option<bool>,
    state: State<'_, AppState>,
) -> Result<DownloaderToolsStatus, String> {
    let data_dir = state.data_dir.clone();
    install_or_update_tools(&app, &data_dir, force_update_ytdlp.unwrap_or(false)).await
}

#[cfg(desktop)]
#[tauri::command]
async fn resolve_playlist_url(
    app: AppHandle,
    url: String,
    state: State<'_, AppState>,
) -> Result<ResolvedPlaylist, String> {
    let data_dir = state.data_dir.clone();
    resolve_url(&app, &data_dir, &url).await
}

#[cfg(desktop)]
#[tauri::command]
fn parse_exportify_csv_text(
    csv_text: String,
    playlist_name: String,
) -> Result<ResolvedPlaylist, String> {
    resolve_exportify_csv(&csv_text, &playlist_name)
}

#[cfg(desktop)]
#[tauri::command]
async fn start_playlist_download(
    app: AppHandle,
    request: DownloadJobRequest,
    state: State<'_, AppState>,
) -> Result<String, String> {
    start_download_job(
        app,
        state.data_dir.clone(),
        state.covers_dir.clone(),
        Arc::clone(&state.registry),
        Arc::clone(&state.download_manager),
        request,
    )
    .await
}

#[cfg(desktop)]
#[tauri::command]
fn cancel_download_job(job_id: String, state: State<'_, AppState>) -> bool {
    state.download_manager.cancel_job(&job_id)
}

#[cfg(desktop)]
fn collect_existing_paths(args: impl IntoIterator<Item = String>) -> Vec<String> {
    args.into_iter()
        .filter(|arg| !arg.starts_with('-'))
        .filter(|arg| PathBuf::from(arg).exists())
        .collect()
}

#[cfg(desktop)]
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
    #[cfg(desktop)]
    let initial_cli_paths = collect_existing_paths(std::env::args().skip(1));
    #[cfg(not(desktop))]
    let initial_cli_paths: Vec<String> = Vec::new();

    let builder = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        tray::show_main_window(app);
        let paths = collect_existing_paths(argv.into_iter().skip(1));
        emit_open_paths(app, paths);
    }));

    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .register_asynchronous_uri_scheme_protocol("voxmedia", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            let registry = Arc::clone(&app_handle.state::<AppState>().registry);
            std::thread::spawn(move || {
                let response = handle_voxmedia_request_with_opener(registry, request, |uri| {
                    open_content_uri_file(&app_handle, uri)
                });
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
                #[cfg(desktop)]
                download_manager: Arc::new(DownloadManager::new()),
            });

            #[cfg(desktop)]
            if let Err(err) = tray::build_tray(app.handle()) {
                eprintln!("VOX tray icon initialization warning: {err}");
            }

            Ok(())
        });

    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        scan_audio_paths,
        scan_device_music,
        load_native_library,
        save_native_library,
        remove_native_track,
        take_startup_paths,
        get_app_diagnostics,
        check_downloader_tools,
        install_downloader_tools,
        resolve_playlist_url,
        parse_exportify_csv_text,
        start_playlist_download,
        cancel_download_job,
    ]);

    #[cfg(not(desktop))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        scan_audio_paths,
        scan_device_music,
        load_native_library,
        save_native_library,
        remove_native_track,
        take_startup_paths,
        get_app_diagnostics,
    ]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running VOX application");
}
