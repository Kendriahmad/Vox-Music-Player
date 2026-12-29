use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use super::{DownloadEvent, DOWNLOAD_EVENT_NAME};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolBinaryInfo {
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub source: String, // "managed" | "system" | "missing"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloaderToolsStatus {
    pub ytdlp: ToolBinaryInfo,
    pub ffmpeg: ToolBinaryInfo,
    pub js_runtime: ToolBinaryInfo,
    pub js_runtime_kind: Option<String>,
    pub ready: bool,
    pub bin_dir: String,
    pub default_output_dir: String,
}

#[derive(Debug, Clone)]
pub struct ResolvedToolPaths {
    pub ytdlp: PathBuf,
    pub ffmpeg: PathBuf,
    pub js_runtime: Option<(String, PathBuf)>,
}

pub fn managed_bin_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("bin")
}

pub fn default_downloads_dir(app: &AppHandle, data_dir: &Path) -> PathBuf {
    if let Ok(audio_dir) = app.path().audio_dir() {
        return audio_dir.join("VOX Downloads");
    }
    data_dir.join("downloads")
}

#[cfg(target_os = "windows")]
pub fn configure_std_command(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(target_os = "windows"))]
pub fn configure_std_command(_cmd: &mut Command) {}

#[cfg(target_os = "windows")]
pub fn configure_tokio_command(cmd: &mut tokio::process::Command) {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(target_os = "windows"))]
pub fn configure_tokio_command(_cmd: &mut tokio::process::Command) {}

fn exe_name(base: &str) -> String {
    if cfg!(target_os = "windows") {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

fn find_in_path(binary_name: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(binary_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn probe_version(path: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(path);
    cmd.args(args);
    configure_std_command(&mut cmd);
    let output = cmd.output().ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let first = stdout.lines().next().unwrap_or("").trim();
    if !first.is_empty() {
        return Some(first.chars().take(80).collect());
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let first_err = stderr.lines().next().unwrap_or("").trim();
    if !first_err.is_empty() {
        return Some(first_err.chars().take(80).collect());
    }
    None
}

fn locate_binary(bin_dir: &Path, base: &str, version_args: &[&str]) -> ToolBinaryInfo {
    let name = exe_name(base);
    let managed = bin_dir.join(&name);
    if managed.is_file() {
        let version = probe_version(&managed, version_args);
        return ToolBinaryInfo {
            available: true,
            path: Some(managed.to_string_lossy().into_owned()),
            version,
            source: "managed".to_string(),
        };
    }

    if let Some(sys) = find_in_path(&name) {
        let version = probe_version(&sys, version_args);
        return ToolBinaryInfo {
            available: true,
            path: Some(sys.to_string_lossy().into_owned()),
            version,
            source: "system".to_string(),
        };
    }

    ToolBinaryInfo {
        available: false,
        path: None,
        version: None,
        source: "missing".to_string(),
    }
}

pub fn check_tools(app: &AppHandle, data_dir: &Path) -> DownloaderToolsStatus {
    let bin_dir = managed_bin_dir(data_dir);
    let default_output_dir = default_downloads_dir(app, data_dir);

    let ytdlp = locate_binary(&bin_dir, "yt-dlp", &["--version"]);
    let ffmpeg = locate_binary(&bin_dir, "ffmpeg", &["-version"]);

    let deno = locate_binary(&bin_dir, "deno", &["--version"]);
    let (js_runtime, js_runtime_kind) = if deno.available {
        (deno, Some("deno".to_string()))
    } else {
        let node = locate_binary(&bin_dir, "node", &["--version"]);
        if node.available {
            (node, Some("node".to_string()))
        } else {
            (
                ToolBinaryInfo {
                    available: false,
                    path: None,
                    version: None,
                    source: "missing".to_string(),
                },
                None,
            )
        }
    };

    let ready = ytdlp.available && ffmpeg.available;

    DownloaderToolsStatus {
        ytdlp,
        ffmpeg,
        js_runtime,
        js_runtime_kind,
        ready,
        bin_dir: bin_dir.to_string_lossy().into_owned(),
        default_output_dir: default_output_dir.to_string_lossy().into_owned(),
    }
}

pub fn resolve_tool_paths(app: &AppHandle, data_dir: &Path) -> Result<ResolvedToolPaths, String> {
    let status = check_tools(app, data_dir);
    let ytdlp = status
        .ytdlp
        .path
        .map(PathBuf::from)
        .ok_or_else(|| "yt-dlp is not installed. Click 'Install Engine' to set it up.".to_string())?;
    let ffmpeg = status
        .ffmpeg
        .path
        .map(PathBuf::from)
        .ok_or_else(|| "ffmpeg is not installed. Click 'Install Engine' to set it up.".to_string())?;
    let js_runtime = match (status.js_runtime_kind, status.js_runtime.path) {
        (Some(kind), Some(path)) => Some((kind, PathBuf::from(path))),
        _ => None,
    };

    Ok(ResolvedToolPaths {
        ytdlp,
        ffmpeg,
        js_runtime,
    })
}

fn emit_tool_progress(app: &AppHandle, tool: &str, stage: &str, percent: f32, message: &str) {
    let _ = app.emit(
        DOWNLOAD_EVENT_NAME,
        DownloadEvent::ToolInstallProgress {
            tool: tool.to_string(),
            stage: stage.to_string(),
            percent,
            message: message.to_string(),
        },
    );
}

async fn download_to_file(
    app: &AppHandle,
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    tool_label: &str,
) -> Result<(), String> {
    emit_tool_progress(
        app,
        tool_label,
        "downloading",
        0.0,
        &format!("Downloading {tool_label}…"),
    );

    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to reach download server for {tool_label}: {e}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "Download server returned HTTP {} for {tool_label}",
            response.status()
        ));
    }

    let total_bytes = response.content_length().unwrap_or(0);
    let tmp_path = dest.with_extension("part");
    let mut file = tokio::fs::File::create(&tmp_path)
        .await
        .map_err(|e| format!("Failed to create temp file for {tool_label}: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emitted_pct: f32 = -5.0;
    let mut stream = response.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Stream interrupted for {tool_label}: {e}"))?;
        tokio::io::AsyncWriteExt::write_all(&mut file, &chunk)
            .await
            .map_err(|e| format!("Failed writing {tool_label}: {e}"))?;
        downloaded += chunk.len() as u64;
        if total_bytes > 0 {
            let pct = ((downloaded as f64 / total_bytes as f64) * 100.0).min(100.0) as f32;
            if pct - last_emitted_pct >= 2.0 || pct >= 99.9 {
                last_emitted_pct = pct;
                let mb_done = downloaded as f64 / 1_048_576.0;
                let mb_total = total_bytes as f64 / 1_048_576.0;
                emit_tool_progress(
                    app,
                    tool_label,
                    "downloading",
                    pct,
                    &format!("Downloading {tool_label} ({mb_done:.1} / {mb_total:.1} MB)…"),
                );
            }
        }
    }

    tokio::io::AsyncWriteExt::flush(&mut file)
        .await
        .map_err(|e| format!("Failed flushing {tool_label}: {e}"))?;
    drop(file);

    if dest.exists() {
        let _ = fs::remove_file(dest);
    }
    fs::rename(&tmp_path, dest)
        .map_err(|e| format!("Failed finalizing {tool_label} binary: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(dest) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = fs::set_permissions(dest, perms);
        }
    }

    Ok(())
}

fn extract_binaries_from_zip(
    zip_path: &Path,
    bin_dir: &Path,
    wanted_names: &[&str],
) -> Result<usize, String> {
    let file = File::open(zip_path).map_err(|e| format!("Failed opening archive: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Invalid zip archive: {e}"))?;

    let mut extracted = 0usize;
    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|e| format!("Failed reading zip entry: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let Some(file_name) = Path::new(entry.name())
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string)
        else {
            continue;
        };
        let matched = wanted_names
            .iter()
            .any(|wanted| file_name.eq_ignore_ascii_case(wanted));
        if !matched {
            continue;
        }

        let target_path = bin_dir.join(&file_name);
        let tmp_path = target_path.with_extension("part");
        let mut out = File::create(&tmp_path)
            .map_err(|e| format!("Failed creating extracted binary {file_name}: {e}"))?;
        io::copy(&mut entry, &mut out)
            .map_err(|e| format!("Failed extracting {file_name}: {e}"))?;
        drop(out);

        if target_path.exists() {
            let _ = fs::remove_file(&target_path);
        }
        fs::rename(&tmp_path, &target_path)
            .map_err(|e| format!("Failed placing {file_name}: {e}"))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&target_path) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = fs::set_permissions(&target_path, perms);
            }
        }

        extracted += 1;
    }

    Ok(extracted)
}

fn ytdlp_download_url() -> &'static str {
    if cfg!(target_os = "windows") {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    } else if cfg!(target_os = "macos") {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos"
    } else {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux"
    }
}

fn deno_download_url() -> Option<&'static str> {
    if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip")
    } else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-aarch64-apple-darwin.zip")
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-x86_64-apple-darwin.zip")
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip")
    } else {
        None
    }
}

pub async fn install_or_update_tools(
    app: &AppHandle,
    data_dir: &Path,
    force_update_ytdlp: bool,
) -> Result<DownloaderToolsStatus, String> {
    let bin_dir = managed_bin_dir(data_dir);
    fs::create_dir_all(&bin_dir)
        .map_err(|e| format!("Could not create managed engine folder: {e}"))?;

    let client = reqwest::Client::builder()
        .user_agent("VOX-Music-Player/1.0")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let current = check_tools(app, data_dir);

    // 1. yt-dlp
    if !current.ytdlp.available || force_update_ytdlp {
        let dest = bin_dir.join(exe_name("yt-dlp"));
        download_to_file(app, &client, ytdlp_download_url(), &dest, "yt-dlp").await?;
        emit_tool_progress(app, "yt-dlp", "done", 100.0, "yt-dlp ready");
    }

    // 2. ffmpeg (only if missing)
    if !current.ffmpeg.available {
        if cfg!(target_os = "windows") {
            let archive_path = bin_dir.join("ffmpeg-essentials.zip");
            download_to_file(
                app,
                &client,
                "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
                &archive_path,
                "ffmpeg",
            )
            .await?;
            emit_tool_progress(app, "ffmpeg", "extracting", 96.0, "Extracting ffmpeg…");
            let extracted = tokio::task::spawn_blocking({
                let archive_path = archive_path.clone();
                let bin_dir = bin_dir.clone();
                move || extract_binaries_from_zip(&archive_path, &bin_dir, &["ffmpeg.exe", "ffprobe.exe"])
            })
            .await
            .map_err(|e| format!("Extraction task failed: {e}"))??;
            let _ = fs::remove_file(&archive_path);
            if extracted == 0 {
                return Err("Downloaded ffmpeg archive did not contain ffmpeg.exe".to_string());
            }
            emit_tool_progress(app, "ffmpeg", "done", 100.0, "ffmpeg ready");
        } else {
            return Err(
                "ffmpeg was not found in PATH. Please install ffmpeg (e.g. brew install ffmpeg or apt install ffmpeg)."
                    .to_string(),
            );
        }
    }

    // 3. JS runtime (Deno — only if neither deno nor node is available)
    if !current.js_runtime.available {
        if let Some(deno_url) = deno_download_url() {
            let archive_path = bin_dir.join("deno.zip");
            if download_to_file(app, &client, deno_url, &archive_path, "deno").await.is_ok() {
                emit_tool_progress(app, "deno", "extracting", 96.0, "Extracting Deno JS runtime…");
                let bin_name = exe_name("deno");
                let _ = tokio::task::spawn_blocking({
                    let archive_path = archive_path.clone();
                    let bin_dir = bin_dir.clone();
                    move || extract_binaries_from_zip(&archive_path, &bin_dir, &[bin_name.as_str()])
                })
                .await;
                let _ = fs::remove_file(&archive_path);
                emit_tool_progress(app, "deno", "done", 100.0, "Deno JS runtime ready");
            }
        }
    }

    Ok(check_tools(app, data_dir))
}
