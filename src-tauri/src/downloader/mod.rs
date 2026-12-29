pub mod spotify;
pub mod tools;
pub mod ytdlp;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;

use crate::media_protocol::MediaRegistry;
use crate::scanner::{scan_paths, NativeScannedTrack};

use self::spotify::{is_spotify_url, parse_exportify_csv, resolve_spotify_url};
use self::tools::{default_downloads_dir, resolve_tool_paths};
use self::ytdlp::{
    download_track_audio, find_best_youtube_match, is_youtube_url, resolve_youtube_url,
    sanitize_filename,
};

pub const DOWNLOAD_EVENT_NAME: &str = "vox://download-event";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DownloadSourceKind {
    YouTubeMusic,
    YouTube,
    Spotify,
    ExportifyCsv,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DownloadAudioFormat {
    Mp3,
    M4a,
    Flac,
}

impl Default for DownloadAudioFormat {
    fn default() -> Self {
        Self::Mp3
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_sec: f64,
    pub cover_url: Option<String>,
    pub source_url: Option<String>,
    pub track_number: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedPlaylist {
    pub source_kind: DownloadSourceKind,
    pub source_url: String,
    pub title: String,
    pub description: String,
    pub cover_url: Option<String>,
    pub truncated_note: Option<String>,
    pub tracks: Vec<ResolvedTrack>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadJobRequest {
    pub job_id: String,
    pub playlist_name: String,
    pub source_kind: DownloadSourceKind,
    #[serde(default)]
    pub format: DownloadAudioFormat,
    pub output_dir: Option<String>,
    pub concurrency: Option<u8>,
    pub tracks: Vec<ResolvedTrack>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DownloadEvent {
    ToolInstallProgress {
        tool: String,
        stage: String,
        percent: f32,
        message: String,
    },
    JobStarted {
        #[serde(rename = "jobId")]
        job_id: String,
        total: usize,
        #[serde(rename = "outputDir")]
        output_dir: String,
    },
    TrackStatus {
        #[serde(rename = "jobId")]
        job_id: String,
        #[serde(rename = "trackId")]
        track_id: String,
        phase: String,
        percent: f32,
        message: Option<String>,
    },
    TrackImported {
        #[serde(rename = "jobId")]
        job_id: String,
        #[serde(rename = "trackId")]
        track_id: String,
        #[serde(rename = "skippedExisting")]
        skipped_existing: bool,
        #[serde(rename = "scannedTrack")]
        scanned_track: NativeScannedTrack,
    },
    JobFinished {
        #[serde(rename = "jobId")]
        job_id: String,
        completed: usize,
        skipped: usize,
        failed: usize,
        cancelled: bool,
        #[serde(rename = "outputDir")]
        output_dir: String,
    },
}

pub struct DownloadManager {
    active_jobs: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl DownloadManager {
    pub fn new() -> Self {
        Self {
            active_jobs: Mutex::new(HashMap::new()),
        }
    }

    pub fn register_job(&self, job_id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = self.active_jobs.lock() {
            map.insert(job_id.to_string(), Arc::clone(&flag));
        }
        flag
    }

    pub fn cancel_job(&self, job_id: &str) -> bool {
        if let Ok(map) = self.active_jobs.lock() {
            if let Some(flag) = map.get(job_id) {
                flag.store(true, Ordering::Relaxed);
                return true;
            }
        }
        false
    }

    pub fn finish_job(&self, job_id: &str) {
        if let Ok(mut map) = self.active_jobs.lock() {
            map.remove(job_id);
        }
    }
}

pub async fn resolve_url(
    app: &AppHandle,
    data_dir: &Path,
    raw_url: &str,
) -> Result<ResolvedPlaylist, String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err("Please paste a Spotify or YouTube Music URL.".to_string());
    }

    if is_spotify_url(trimmed) {
        return resolve_spotify_url(trimmed).await;
    }

    if is_youtube_url(trimmed) {
        let tools = resolve_tool_paths(app, data_dir)?;
        return resolve_youtube_url(&tools, trimmed).await;
    }

    Err(
        "Unsupported URL. Paste a Spotify playlist/album/track link or a YouTube / YouTube Music URL."
            .to_string(),
    )
}

pub fn resolve_exportify_csv(
    csv_text: &str,
    playlist_name: &str,
) -> Result<ResolvedPlaylist, String> {
    parse_exportify_csv(csv_text, playlist_name)
}

fn emit_event(app: &AppHandle, event: DownloadEvent) {
    let _ = app.emit(DOWNLOAD_EVENT_NAME, event);
}

pub async fn start_download_job(
    app: AppHandle,
    data_dir: PathBuf,
    covers_dir: PathBuf,
    registry: Arc<MediaRegistry>,
    manager: Arc<DownloadManager>,
    request: DownloadJobRequest,
) -> Result<String, String> {
    if request.tracks.is_empty() {
        return Err("Select at least one track to download.".to_string());
    }

    let tools = resolve_tool_paths(&app, &data_dir)?;

    let base_dir = request
        .output_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| default_downloads_dir(&app, &data_dir));

    let folder_name = sanitize_filename(&request.playlist_name);
    let playlist_dir = base_dir.join(&folder_name);
    fs::create_dir_all(&playlist_dir)
        .map_err(|e| format!("Failed creating download folder {}: {e}", playlist_dir.display()))?;

    let job_id = request.job_id.clone();
    let cancel_flag = manager.register_job(&job_id);
    let concurrency = usize::from(request.concurrency.unwrap_or(2).clamp(1, 4));
    let output_dir_str = playlist_dir.to_string_lossy().into_owned();
    let output_dir_return = output_dir_str.clone();
    let total = request.tracks.len();

    emit_event(
        &app,
        DownloadEvent::JobStarted {
            job_id: job_id.clone(),
            total,
            output_dir: output_dir_str.clone(),
        },
    );

    let overwrite_meta = matches!(
        request.source_kind,
        DownloadSourceKind::Spotify | DownloadSourceKind::ExportifyCsv
    );

    tauri::async_runtime::spawn(async move {
        let client = reqwest::Client::builder()
            .user_agent("VOX-Music-Player/1.0")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let semaphore = Arc::new(Semaphore::new(concurrency));
        let completed_count = Arc::new(AtomicUsize::new(0));
        let skipped_count = Arc::new(AtomicUsize::new(0));
        let failed_count = Arc::new(AtomicUsize::new(0));

        let mut handles = Vec::with_capacity(request.tracks.len());

        for track in request.tracks {
            let permit_sem = Arc::clone(&semaphore);
            let app_clone = app.clone();
            let tools_clone = tools.clone();
            let client_clone = client.clone();
            let playlist_dir_clone = playlist_dir.clone();
            let covers_dir_clone = covers_dir.clone();
            let registry_clone = Arc::clone(&registry);
            let cancel_clone = Arc::clone(&cancel_flag);
            let job_id_clone = job_id.clone();
            let completed_clone = Arc::clone(&completed_count);
            let skipped_clone = Arc::clone(&skipped_count);
            let failed_clone = Arc::clone(&failed_count);
            let format = request.format;

            let handle = tauri::async_runtime::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return;
                };

                if cancel_clone.load(Ordering::Relaxed) {
                    emit_event(
                        &app_clone,
                        DownloadEvent::TrackStatus {
                            job_id: job_id_clone,
                            track_id: track.id,
                            phase: "cancelled".to_string(),
                            percent: 0.0,
                            message: None,
                        },
                    );
                    return;
                }

                // Resolve audio source URL (direct for YT/YTM, smart match for Spotify/CSV)
                let resolved_url = match &track.source_url {
                    Some(url) if !url.trim().is_empty() => url.clone(),
                    _ => {
                        emit_event(
                            &app_clone,
                            DownloadEvent::TrackStatus {
                                job_id: job_id_clone.clone(),
                                track_id: track.id.clone(),
                                phase: "matching".to_string(),
                                percent: 6.0,
                                message: Some("Finding best audio match…".to_string()),
                            },
                        );
                        match find_best_youtube_match(&tools_clone, &track).await {
                            Ok(url) => url,
                            Err(err) => {
                                failed_clone.fetch_add(1, Ordering::Relaxed);
                                emit_event(
                                    &app_clone,
                                    DownloadEvent::TrackStatus {
                                        job_id: job_id_clone,
                                        track_id: track.id,
                                        phase: "failed".to_string(),
                                        percent: 0.0,
                                        message: Some(err),
                                    },
                                );
                                return;
                            }
                        }
                    }
                };

                if cancel_clone.load(Ordering::Relaxed) {
                    emit_event(
                        &app_clone,
                        DownloadEvent::TrackStatus {
                            job_id: job_id_clone,
                            track_id: track.id,
                            phase: "cancelled".to_string(),
                            percent: 0.0,
                            message: None,
                        },
                    );
                    return;
                }

                emit_event(
                    &app_clone,
                    DownloadEvent::TrackStatus {
                        job_id: job_id_clone.clone(),
                        track_id: track.id.clone(),
                        phase: "downloading".to_string(),
                        percent: 10.0,
                        message: None,
                    },
                );

                let mut last_pct: f32 = 10.0;
                let download_res = download_track_audio(
                    &tools_clone,
                    &client_clone,
                    &track,
                    &resolved_url,
                    &playlist_dir_clone,
                    format,
                    overwrite_meta,
                    Arc::clone(&cancel_clone),
                    |phase, pct| {
                        let mapped = (10.0 + pct * 0.85).min(95.0);
                        if mapped - last_pct >= 2.0 || phase == "tagging" {
                            last_pct = mapped;
                            emit_event(
                                &app_clone,
                                DownloadEvent::TrackStatus {
                                    job_id: job_id_clone.clone(),
                                    track_id: track.id.clone(),
                                    phase: phase.to_string(),
                                    percent: mapped,
                                    message: None,
                                },
                            );
                        }
                    },
                )
                .await;

                match download_res {
                    Ok((file_path, skipped_existing)) => {
                        emit_event(
                            &app_clone,
                            DownloadEvent::TrackStatus {
                                job_id: job_id_clone.clone(),
                                track_id: track.id.clone(),
                                phase: "importing".to_string(),
                                percent: 97.0,
                                message: None,
                            },
                        );

                        let path_str = file_path.to_string_lossy().into_owned();
                        let scan_res = tokio::task::spawn_blocking(move || {
                            scan_paths(&[path_str], &covers_dir_clone, &registry_clone)
                        })
                        .await;

                        match scan_res {
                            Ok(result) if !result.tracks.is_empty() => {
                                let scanned_track = result.tracks.into_iter().next().unwrap();
                                if skipped_existing {
                                    skipped_clone.fetch_add(1, Ordering::Relaxed);
                                } else {
                                    completed_clone.fetch_add(1, Ordering::Relaxed);
                                }
                                emit_event(
                                    &app_clone,
                                    DownloadEvent::TrackImported {
                                        job_id: job_id_clone.clone(),
                                        track_id: track.id.clone(),
                                        skipped_existing,
                                        scanned_track,
                                    },
                                );
                                emit_event(
                                    &app_clone,
                                    DownloadEvent::TrackStatus {
                                        job_id: job_id_clone,
                                        track_id: track.id,
                                        phase: if skipped_existing {
                                            "skipped".to_string()
                                        } else {
                                            "done".to_string()
                                        },
                                        percent: 100.0,
                                        message: if skipped_existing {
                                            Some("Already downloaded — imported".to_string())
                                        } else {
                                            None
                                        },
                                    },
                                );
                            }
                            _ => {
                                failed_clone.fetch_add(1, Ordering::Relaxed);
                                emit_event(
                                    &app_clone,
                                    DownloadEvent::TrackStatus {
                                        job_id: job_id_clone,
                                        track_id: track.id,
                                        phase: "failed".to_string(),
                                        percent: 0.0,
                                        message: Some(
                                            "Downloaded file could not be scanned by VOX".to_string(),
                                        ),
                                    },
                                );
                            }
                        }
                    }
                    Err(err) => {
                        if cancel_clone.load(Ordering::Relaxed) || err == "Cancelled" {
                            emit_event(
                                &app_clone,
                                DownloadEvent::TrackStatus {
                                    job_id: job_id_clone,
                                    track_id: track.id,
                                    phase: "cancelled".to_string(),
                                    percent: 0.0,
                                    message: None,
                                },
                            );
                        } else {
                            failed_clone.fetch_add(1, Ordering::Relaxed);
                            emit_event(
                                &app_clone,
                                DownloadEvent::TrackStatus {
                                    job_id: job_id_clone,
                                    track_id: track.id,
                                    phase: "failed".to_string(),
                                    percent: 0.0,
                                    message: Some(err),
                                },
                            );
                        }
                    }
                }
            });

            handles.push(handle);
        }

        for h in handles {
            let _ = h.await;
        }

        let was_cancelled = cancel_flag.load(Ordering::Relaxed);
        manager.finish_job(&job_id);

        emit_event(
            &app,
            DownloadEvent::JobFinished {
                job_id,
                completed: completed_count.load(Ordering::Relaxed),
                skipped: skipped_count.load(Ordering::Relaxed),
                failed: failed_count.load(Ordering::Relaxed),
                cancelled: was_cancelled,
                output_dir: output_dir_str,
            },
        );
    });

    Ok(output_dir_return)
}

#[cfg(test)]
mod tests {
    use super::spotify::{
        is_spotify_url, parse_exportify_csv, parse_spotify_embed_html, parse_spotify_target,
        SpotifyEntityKind,
    };
    use super::ytdlp::{
        is_youtube_url, parse_ytdlp_progress_line, sanitize_filename, score_youtube_candidate,
        ProgressLine,
    };

    #[test]
    fn parses_spotify_urls_and_uris() {
        assert!(is_spotify_url(
            "https://open.spotify.com/playlist/37i9dQZEVXbNG2KDcFcKOF?si=abc123"
        ));
        let pl = parse_spotify_target(
            "https://open.spotify.com/playlist/37i9dQZEVXbNG2KDcFcKOF?si=abc123",
        )
        .expect("should parse playlist");
        assert_eq!(pl.kind, SpotifyEntityKind::Playlist);
        assert_eq!(pl.id, "37i9dQZEVXbNG2KDcFcKOF");

        let intl = parse_spotify_target(
            "https://open.spotify.com/intl-id/album/4aawyAB9vmqN3uQ7FjRGTy",
        )
        .expect("should parse localized album url");
        assert_eq!(intl.kind, SpotifyEntityKind::Album);
        assert_eq!(intl.id, "4aawyAB9vmqN3uQ7FjRGTy");

        let uri = parse_spotify_target("spotify:track:4cOdK2wGLETKBW3PvgPWqT")
            .expect("should parse spotify uri");
        assert_eq!(uri.kind, SpotifyEntityKind::Track);
        assert_eq!(uri.id, "4cOdK2wGLETKBW3PvgPWqT");
    }

    #[test]
    fn parses_spotify_embed_next_data_fixture() {
        let html = r#"<!doctype html><html><body><script id="__NEXT_DATA__" type="application/json">{
            "props": { "pageProps": { "state": { "data": { "entity": {
                "name": "Late Night Drives",
                "subtitle": "Corvus",
                "coverArt": { "sources": [
                    { "url": "https://i.scdn.co/image/small", "maxWidth": 300 },
                    { "url": "https://i.scdn.co/image/large", "maxWidth": 640 }
                ]},
                "trackList": [
                    { "uri": "spotify:track:abc12345678", "title": "Nightcall", "subtitle": "Kavinsky", "duration": 258000 },
                    { "uri": "spotify:track:def98765432", "title": "Midnight City", "subtitle": "M83", "duration": 243000 }
                ]
            }}}}}
        }</script></body></html>"#;

        let target = parse_spotify_target("https://open.spotify.com/playlist/37i9dQZEVXbNG2KDcFcKOF").unwrap();
        let parsed = parse_spotify_embed_html(html, &target, "https://open.spotify.com/playlist/37i9dQZEVXbNG2KDcFcKOF")
            .expect("should parse embed json");

        assert_eq!(parsed.title, "Late Night Drives");
        assert_eq!(parsed.cover_url.as_deref(), Some("https://i.scdn.co/image/large"));
        assert_eq!(parsed.tracks.len(), 2);
        assert_eq!(parsed.tracks[0].title, "Nightcall");
        assert_eq!(parsed.tracks[0].artist, "Kavinsky");
        assert_eq!(parsed.tracks[0].duration_sec, 258.0);
        assert_eq!(parsed.tracks[1].track_number, Some(2));
    }

    #[test]
    fn parses_exportify_csv_with_quotes_and_semicolons() {
        let csv = "\u{feff}Track URI,Track Name,Artist Name(s),Album Name,Duration (ms)\r\n\
spotify:track:111,\"Hello, World\",Daft Punk;Pharrell Williams,\"Random Access Memories\",369626\r\n\
spotify:track:222,\"Quote \"\"Test\"\"\",Tame Impala,Currents,240000\r\n";

        let res = parse_exportify_csv(csv, "my_favorites.csv").expect("should parse csv");
        assert_eq!(res.title, "my favorites");
        assert_eq!(res.tracks.len(), 2);
        assert_eq!(res.tracks[0].title, "Hello, World");
        assert_eq!(res.tracks[0].artist, "Daft Punk, Pharrell Williams");
        assert_eq!(res.tracks[0].album, "Random Access Memories");
        assert!((res.tracks[0].duration_sec - 369.626).abs() < 0.01);
        assert_eq!(res.tracks[1].title, "Quote \"Test\"");
    }

    #[test]
    fn scores_official_audio_higher_than_live_or_sped_up() {
        let official = score_youtube_candidate(
            "Nightcall",
            "Kavinsky",
            258.0,
            "Nightcall",
            "Kavinsky - Topic",
            258.0,
        );
        let sped_up = score_youtube_candidate(
            "Nightcall",
            "Kavinsky",
            258.0,
            "Kavinsky - Nightcall (Sped Up + Reverb)",
            "Random Edits",
            210.0,
        );
        let live_cover = score_youtube_candidate(
            "Nightcall",
            "Kavinsky",
            258.0,
            "Nightcall (Live Acoustic Cover)",
            "Bedroom Singer",
            262.0,
        );

        assert!(official > sped_up + 30.0, "official={official}, sped_up={sped_up}");
        assert!(official > live_cover + 30.0, "official={official}, live_cover={live_cover}");
    }

    #[test]
    fn sanitizes_windows_filenames_and_parses_progress() {
        assert!(is_youtube_url("https://music.youtube.com/playlist?list=PL123"));
        assert_eq!(sanitize_filename("AC/DC: Back *In* Black?..."), "AC DC Back In Black");
        assert_eq!(sanitize_filename("CON"), "CON_");
        assert_eq!(
            parse_ytdlp_progress_line("[download]  64.7% of 5.20MiB at 2.1MiB/s ETA 00:01"),
            Some(ProgressLine::Downloading(64.7))
        );
        assert_eq!(
            parse_ytdlp_progress_line("[ExtractAudio] Destination: track.mp3"),
            Some(ProgressLine::PostProcessing)
        );
    }
}
