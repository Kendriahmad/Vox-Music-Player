use std::collections::HashSet;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use lofty::config::WriteOptions;
use lofty::file::TaggedFileExt;
use lofty::picture::{Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, Tag, TagExt};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

use super::tools::{configure_tokio_command, ResolvedToolPaths};
use super::{DownloadAudioFormat, DownloadSourceKind, ResolvedPlaylist, ResolvedTrack};

pub fn is_youtube_url(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.contains("youtube.com/")
        || lower.contains("youtu.be/")
        || lower.contains("music.youtube.com/")
}

pub fn sanitize_filename(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let invalid = matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            || ch.is_control();
        if invalid {
            out.push(' ');
        } else {
            out.push(ch);
        }
    }
    let collapsed = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c| c == '.' || c == ' ');
    let limited: String = trimmed.chars().take(90).collect();
    let final_str = limited.trim_matches(|c| c == '.' || c == ' ');

    if final_str.is_empty() {
        return "Untitled".to_string();
    }

    // Avoid Windows reserved device names
    let upper = final_str.to_ascii_uppercase();
    let reserved = matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    );
    if reserved {
        format!("{final_str}_")
    } else {
        final_str.to_string()
    }
}

pub fn format_extension(format: DownloadAudioFormat) -> &'static str {
    match format {
        DownloadAudioFormat::Mp3 => "mp3",
        DownloadAudioFormat::M4a => "m4a",
        DownloadAudioFormat::Flac => "flac",
    }
}

pub fn build_track_output_path(
    output_dir: &Path,
    track: &ResolvedTrack,
    format: DownloadAudioFormat,
) -> PathBuf {
    let ext = format_extension(format);
    let prefix = track
        .track_number
        .map(|n| format!("{n:02} - "))
        .unwrap_or_default();
    let artist = sanitize_filename(&track.artist);
    let title = sanitize_filename(&track.title);
    let stem = format!("{prefix}{artist} - {title}");
    let safe_stem: String = stem.chars().take(130).collect();
    output_dir.join(format!("{}.{ext}", safe_stem.trim_end_matches(['.', ' '])))
}

#[derive(Debug, Clone, PartialEq)]
pub enum ProgressLine {
    Downloading(f32),
    PostProcessing,
}

pub fn parse_ytdlp_progress_line(line: &str) -> Option<ProgressLine> {
    let trimmed = line.trim();
    if trimmed.starts_with("[download]") {
        // Format: "[download]  42.3% of 4.12MiB at ..."
        if let Some(pct_idx) = trimmed.find('%') {
            let before = trimmed[..pct_idx].trim();
            let token = before.split_whitespace().last()?;
            if let Ok(val) = token.parse::<f32>() {
                return Some(ProgressLine::Downloading(val.clamp(0.0, 100.0)));
            }
        }
        return None;
    }
    if trimmed.starts_with("[ExtractAudio]")
        || trimmed.starts_with("[Metadata]")
        || trimmed.starts_with("[EmbedThumbnail]")
        || trimmed.starts_with("[ThumbnailsConvertor]")
    {
        return Some(ProgressLine::PostProcessing);
    }
    None
}

fn normalize_tokens(text: &str) -> HashSet<String> {
    text.to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .filter(|w| w.len() >= 2)
        .filter(|w| {
            !matches!(
                *w,
                "feat" | "ft" | "official" | "audio" | "video" | "music" | "the" | "and"
            )
        })
        .map(str::to_string)
        .collect()
}

pub fn score_youtube_candidate(
    target_title: &str,
    target_artist: &str,
    target_duration_sec: f64,
    cand_title: &str,
    cand_uploader: &str,
    cand_duration_sec: f64,
) -> f64 {
    let mut score = 0.0;

    let target_title_lower = target_title.to_ascii_lowercase();
    let cand_title_lower = cand_title.to_ascii_lowercase();
    let cand_uploader_lower = cand_uploader.to_ascii_lowercase();

    // Token overlap for title (high weight)
    let title_tokens = normalize_tokens(target_title);
    let cand_title_tokens = normalize_tokens(cand_title);
    if !title_tokens.is_empty() {
        let overlap = title_tokens.intersection(&cand_title_tokens).count() as f64;
        score += (overlap / title_tokens.len() as f64) * 50.0;
    }

    // Token overlap for artist against both uploader & candidate title
    let artist_tokens = normalize_tokens(target_artist);
    let cand_combined_tokens = normalize_tokens(&format!("{cand_title} {cand_uploader}"));
    if !artist_tokens.is_empty() {
        let overlap = artist_tokens.intersection(&cand_combined_tokens).count() as f64;
        score += (overlap / artist_tokens.len() as f64) * 30.0;
    }

    // Strong signal for official YouTube Music auto-generated Topic channels
    if cand_uploader_lower.ends_with("- topic") || cand_uploader_lower.contains("vevo") {
        score += 18.0;
    }
    if cand_title_lower.contains("official audio") || cand_title_lower.contains("audio") {
        score += 8.0;
    }

    // Duration proximity
    if target_duration_sec > 5.0 && cand_duration_sec > 5.0 {
        let diff = (target_duration_sec - cand_duration_sec).abs();
        if diff <= 3.0 {
            score += 24.0;
        } else if diff <= 8.0 {
            score += 16.0;
        } else if diff <= 18.0 {
            score += 6.0;
        } else if diff > 45.0 {
            score -= 30.0;
        }
    }
    if cand_duration_sec > 900.0 && target_duration_sec < 600.0 {
        score -= 45.0; // Avoid full-album / 1-hour mixes
    }

    // Penalize unwanted variants unless explicitly part of the requested track title
    const UNWANTED_MODIFIERS: &[&str] = &[
        "live",
        "cover",
        "karaoke",
        "instrumental",
        "sped up",
        "slowed",
        "reverb",
        "nightcore",
        "8d audio",
        "reaction",
        "tutorial",
        "piano version",
        "remix",
        "acoustic",
        "lyrics video",
        "1 hour",
    ];
    for modifier in UNWANTED_MODIFIERS {
        if cand_title_lower.contains(modifier) && !target_title_lower.contains(modifier) {
            score -= if *modifier == "lyrics video" {
                4.0
            } else {
                26.0
            };
        }
    }

    score
}

fn append_js_runtime_args(cmd: &mut Command, tools: &ResolvedToolPaths) {
    if let Some((kind, path)) = &tools.js_runtime {
        cmd.arg("--js-runtimes")
            .arg(format!("{kind}:{}", path.to_string_lossy()));
    }
}

fn pick_best_thumbnail(value: &Value) -> Option<String> {
    if let Some(arr) = value.get("thumbnails").and_then(|v| v.as_array()) {
        let mut best: Option<(i64, String)> = None;
        for thumb in arr {
            let Some(url) = thumb.get("url").and_then(|u| u.as_str()) else {
                continue;
            };
            let w = thumb.get("width").and_then(|v| v.as_i64()).unwrap_or(0);
            let h = thumb.get("height").and_then(|v| v.as_i64()).unwrap_or(0);
            // Prefer square thumbnails (YouTube Music) and high resolution
            let square_bonus = if w > 0 && w == h { 10_000 } else { 0 };
            let rank = square_bonus + w.max(h);
            match &best {
                Some((best_rank, _)) if rank <= *best_rank => {}
                _ => best = Some((rank, url.to_string())),
            }
        }
        if let Some((_, url)) = best {
            return Some(url);
        }
    }
    value
        .get("thumbnail")
        .and_then(|v| v.as_str())
        .map(str::to_string)
}

fn clean_uploader_name(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(stripped) = trimmed.strip_suffix(" - Topic") {
        stripped.trim().to_string()
    } else {
        trimmed.to_string()
    }
}

pub async fn resolve_youtube_url(
    tools: &ResolvedToolPaths,
    raw_url: &str,
) -> Result<ResolvedPlaylist, String> {
    let trimmed = raw_url.trim();
    let is_yt_music = trimmed.to_ascii_lowercase().contains("music.youtube.com");

    let mut cmd = Command::new(&tools.ytdlp);
    configure_tokio_command(&mut cmd);
    append_js_runtime_args(&mut cmd, tools);
    cmd.args([
        "--flat-playlist",
        "--dump-single-json",
        "--no-warnings",
        "--ignore-errors",
        trimmed,
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed launching yt-dlp: {e}"))?;

    if !output.status.success() && output.stdout.is_empty() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let msg = stderr
            .lines()
            .last()
            .unwrap_or("yt-dlp failed to resolve URL")
            .trim();
        return Err(format!("Could not read playlist: {msg}"));
    }

    let root: Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Failed parsing yt-dlp playlist metadata: {e}"))?;

    let playlist_title = root
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("YouTube Import")
        .trim()
        .to_string();
    let playlist_cover = pick_best_thumbnail(&root);
    let uploader = root
        .get("uploader")
        .or_else(|| root.get("channel"))
        .and_then(|v| v.as_str())
        .map(clean_uploader_name)
        .filter(|s| !s.is_empty());

    let mut tracks: Vec<ResolvedTrack> = Vec::new();

    if let Some(entries) = root.get("entries").and_then(|v| v.as_array()) {
        for entry in entries {
            if entry.is_null() {
                continue;
            }
            let title = entry
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if title.is_empty()
                || title.eq_ignore_ascii_case("[Deleted video]")
                || title.eq_ignore_ascii_case("[Private video]")
            {
                continue;
            }
            let id_raw = entry
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            let entry_url = entry
                .get("webpage_url")
                .or_else(|| entry.get("url"))
                .and_then(|v| v.as_str())
                .map(|u| {
                    if u.starts_with("http://") || u.starts_with("https://") {
                        u.to_string()
                    } else if is_yt_music {
                        format!("https://music.youtube.com/watch?v={u}")
                    } else {
                        format!("https://www.youtube.com/watch?v={u}")
                    }
                })
                .or_else(|| {
                    if id_raw.is_empty() {
                        None
                    } else if is_yt_music {
                        Some(format!("https://music.youtube.com/watch?v={id_raw}"))
                    } else {
                        Some(format!("https://www.youtube.com/watch?v={id_raw}"))
                    }
                });

            let Some(source_url) = entry_url else {
                continue;
            };

            let artist = entry
                .get("artist")
                .or_else(|| entry.get("creator"))
                .or_else(|| entry.get("uploader"))
                .or_else(|| entry.get("channel"))
                .and_then(|v| v.as_str())
                .map(clean_uploader_name)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Unknown Artist".to_string());

            let album = entry
                .get("album")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| playlist_title.clone());

            let duration_sec = entry
                .get("duration")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0)
                .max(0.0);

            let cover_url = pick_best_thumbnail(entry).or_else(|| playlist_cover.clone());
            let track_id = if id_raw.is_empty() {
                format!("yt:{}", tracks.len() + 1)
            } else {
                format!("yt:{id_raw}")
            };

            tracks.push(ResolvedTrack {
                id: track_id,
                title,
                artist,
                album,
                duration_sec,
                cover_url,
                source_url: Some(source_url),
                track_number: Some((tracks.len() + 1) as u32),
            });
        }
    } else {
        // Single video/track URL
        let id_raw = root.get("id").and_then(|v| v.as_str()).unwrap_or("single");
        let artist = root
            .get("artist")
            .or_else(|| root.get("creator"))
            .or_else(|| root.get("uploader"))
            .or_else(|| root.get("channel"))
            .and_then(|v| v.as_str())
            .map(clean_uploader_name)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown Artist".to_string());
        let album = root
            .get("album")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| playlist_title.clone());
        let duration_sec = root
            .get("duration")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0)
            .max(0.0);

        tracks.push(ResolvedTrack {
            id: format!("yt:{id_raw}"),
            title: playlist_title.clone(),
            artist,
            album,
            duration_sec,
            cover_url: playlist_cover.clone(),
            source_url: Some(trimmed.to_string()),
            track_number: Some(1),
        });
    }

    if tracks.is_empty() {
        return Err("No playable tracks were found at this YouTube URL.".to_string());
    }

    let source_kind = if is_yt_music {
        DownloadSourceKind::YouTubeMusic
    } else {
        DownloadSourceKind::YouTube
    };

    let source_label = if is_yt_music {
        "YouTube Music"
    } else {
        "YouTube"
    };
    let description = match uploader {
        Some(owner) => format!("Imported from {source_label} · {owner}"),
        None => format!("Imported from {source_label}"),
    };

    Ok(ResolvedPlaylist {
        source_kind,
        source_url: trimmed.to_string(),
        title: playlist_title,
        description,
        cover_url: playlist_cover.or_else(|| tracks.first().and_then(|t| t.cover_url.clone())),
        truncated_note: None,
        tracks,
    })
}

pub async fn find_best_youtube_match(
    tools: &ResolvedToolPaths,
    track: &ResolvedTrack,
) -> Result<String, String> {
    let query = format!("ytsearch5:{} - {} audio", track.artist, track.title);

    let mut cmd = Command::new(&tools.ytdlp);
    configure_tokio_command(&mut cmd);
    append_js_runtime_args(&mut cmd, tools);
    cmd.args([
        "--flat-playlist",
        "--dump-single-json",
        "--no-warnings",
        "--ignore-errors",
        &query,
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Search launch failed: {e}"))?;

    if let Ok(root) = serde_json::from_slice::<Value>(&output.stdout) {
        if let Some(entries) = root.get("entries").and_then(|v| v.as_array()) {
            let mut best: Option<(f64, String)> = None;
            for entry in entries {
                let Some(id) = entry.get("id").and_then(|v| v.as_str()) else {
                    continue;
                };
                let cand_title = entry.get("title").and_then(|v| v.as_str()).unwrap_or("");
                let cand_uploader = entry
                    .get("uploader")
                    .or_else(|| entry.get("channel"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let cand_duration = entry.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);

                let score = score_youtube_candidate(
                    &track.title,
                    &track.artist,
                    track.duration_sec,
                    cand_title,
                    cand_uploader,
                    cand_duration,
                );
                let url = format!("https://www.youtube.com/watch?v={id}");
                match &best {
                    Some((best_score, _)) if score <= *best_score => {}
                    _ => best = Some((score, url)),
                }
            }
            if let Some((_, url)) = best {
                return Ok(url);
            }
        }
    }

    // Fallback to direct ytsearch1 query if flat search yielded nothing
    Ok(format!("ytsearch1:{} - {}", track.artist, track.title))
}

async fn apply_official_tags_with_lofty(
    file_path: &Path,
    track: &ResolvedTrack,
    cover_bytes: Option<Vec<u8>>,
) {
    let path_owned = file_path.to_path_buf();
    let title = track.title.clone();
    let artist = track.artist.clone();
    let album = track.album.clone();
    let track_number = track.track_number;

    let _ = tokio::task::spawn_blocking(move || {
        let Ok(probe) = Probe::open(&path_owned) else {
            return;
        };
        let Ok(mut tagged_file) = probe.read() else {
            return;
        };

        let tag_type = tagged_file.primary_tag_type();
        let tag = match tagged_file.primary_tag_mut() {
            Some(existing) => existing,
            None => {
                tagged_file.insert_tag(Tag::new(tag_type));
                match tagged_file.primary_tag_mut() {
                    Some(created) => created,
                    None => return,
                }
            }
        };

        tag.set_title(title);
        tag.set_artist(artist);
        if !album.is_empty() {
            tag.set_album(album);
        }
        if let Some(num) = track_number {
            tag.set_track(num);
        }

        if let Some(bytes) = cover_bytes {
            let mut cursor = Cursor::new(bytes);
            if let Ok(mut pic) = Picture::from_reader(&mut cursor) {
                pic.set_pic_type(PictureType::CoverFront);
                tag.remove_picture_type(PictureType::CoverFront);
                tag.push_picture(pic);
            }
        }

        let _ = tag.save_to_path(&path_owned, WriteOptions::default());
    })
    .await;
}

pub async fn download_track_audio<F>(
    tools: &ResolvedToolPaths,
    client: &reqwest::Client,
    track: &ResolvedTrack,
    source_url: &str,
    output_dir: &Path,
    format: DownloadAudioFormat,
    overwrite_metadata_with_track: bool,
    cancel_flag: Arc<AtomicBool>,
    mut on_progress: F,
) -> Result<(PathBuf, bool), String>
where
    F: FnMut(&str, f32),
{
    let target_path = build_track_output_path(output_dir, track, format);

    // Skip downloading if file already exists and is non-empty
    if let Ok(meta) = tokio::fs::metadata(&target_path).await {
        if meta.is_file() && meta.len() > 16_384 {
            return Ok((target_path, true));
        }
    }

    let stem_template = target_path.with_extension("%(ext)s");
    let ffmpeg_dir = tools
        .ffmpeg
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .to_string_lossy()
        .into_owned();

    let mut cmd = Command::new(&tools.ytdlp);
    configure_tokio_command(&mut cmd);
    append_js_runtime_args(&mut cmd, tools);

    cmd.args([
        "-f",
        "bestaudio/best",
        "-x",
        "--audio-format",
        format_extension(format),
        "--ffmpeg-location",
        &ffmpeg_dir,
        "--newline",
        "--progress",
        "--no-warnings",
        "--no-playlist",
        "--embed-metadata",
    ]);

    match format {
        DownloadAudioFormat::Mp3 => {
            cmd.args(["--audio-quality", "320K"]);
        }
        DownloadAudioFormat::M4a => {
            cmd.args(["--audio-quality", "0"]);
        }
        DownloadAudioFormat::Flac => {}
    }

    if !overwrite_metadata_with_track {
        cmd.args([
            "--embed-thumbnail",
            "--convert-thumbnails",
            "jpg",
            "--ppa",
            "ThumbnailsConvertor+ffmpeg_o:-c:v mjpeg -vf crop='min(iw,ih):min(iw,ih)'",
        ]);
    }

    cmd.arg("-o")
        .arg(stem_template.to_string_lossy().into_owned())
        .arg(source_url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed starting yt-dlp process: {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let stderr_handle = tokio::spawn(async move {
        let mut collected = Vec::new();
        if let Some(err_stream) = stderr {
            let mut reader = BufReader::new(err_stream).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if !line.trim().is_empty() {
                    collected.push(line);
                }
            }
        }
        collected
    });

    if let Some(out_stream) = stdout {
        let mut reader = BufReader::new(out_stream).lines();
        loop {
            if cancel_flag.load(Ordering::Relaxed) {
                let _ = child.kill().await;
                return Err("Cancelled".to_string());
            }
            match tokio::time::timeout(
                std::time::Duration::from_millis(250),
                reader.next_line(),
            )
            .await
            {
                Ok(Ok(Some(line))) => {
                    if let Some(parsed) = parse_ytdlp_progress_line(&line) {
                        match parsed {
                            ProgressLine::Downloading(pct) => {
                                on_progress("downloading", pct * 0.85);
                            }
                            ProgressLine::PostProcessing => {
                                on_progress("tagging", 90.0);
                            }
                        }
                    }
                }
                Ok(Ok(None)) => break,
                Ok(Err(_)) => break,
                Err(_) => {
                    // Timeout tick solely to re-check cancel_flag promptly
                    continue;
                }
            }
        }
    }

    if cancel_flag.load(Ordering::Relaxed) {
        let _ = child.kill().await;
        return Err("Cancelled".to_string());
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("yt-dlp process error: {e}"))?;
    let stderr_lines = stderr_handle.await.unwrap_or_default();

    if !status.success() {
        let reason = stderr_lines
            .iter()
            .rev()
            .find(|l| l.contains("ERROR:"))
            .or_else(|| stderr_lines.last())
            .cloned()
            .unwrap_or_else(|| format!("yt-dlp exited with status {status}"));
        return Err(reason);
    }

    if !target_path.is_file() {
        return Err(format!(
            "Expected downloaded audio file not found at {}",
            target_path.display()
        ));
    }

    if overwrite_metadata_with_track {
        on_progress("tagging", 94.0);
        let cover_bytes = if let Some(url) = &track.cover_url {
            match client.get(url).send().await {
                Ok(resp) if resp.status().is_success() => {
                    resp.bytes().await.ok().map(|b| b.to_vec())
                }
                _ => None,
            }
        } else {
            None
        };
        apply_official_tags_with_lofty(&target_path, track, cover_bytes).await;
    }

    Ok((target_path, false))
}
