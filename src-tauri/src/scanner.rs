use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::MimeType;
use lofty::read_from;
use lofty::tag::Accessor;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use walkdir::WalkDir;

use crate::media_protocol::MediaRegistry;

const SUPPORTED_EXTENSIONS: &[&str] = &["mp3", "flac", "wav", "m4a", "ogg"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeScannedTrack {
    pub id: String,
    pub file_path: String,
    pub fingerprint: String,
    pub original_filename: String,
    pub folder_hint: Option<String>,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64,
    pub format: String,
    pub spec_label: String,
    pub cover_filename: Option<String>,
    pub has_embedded_cover: bool,
    pub track_number: Option<u32>,
    pub file_size: u64,
    pub waveform_peaks: Vec<f32>,
    pub imported_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeScanResult {
    pub tracks: Vec<NativeScannedTrack>,
    pub skipped_count: usize,
}

pub fn is_content_uri(raw: &str) -> bool {
    raw.starts_with("content://")
}

fn is_hidden_name(name: &str) -> bool {
    name.starts_with('.')
}

fn is_supported_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            let lower = ext.to_ascii_lowercase();
            SUPPORTED_EXTENSIONS.contains(&lower.as_str())
        })
        .unwrap_or(false)
}

fn detect_format_label_from_ext(ext: &str) -> &'static str {
    match ext.trim_start_matches('.').to_ascii_lowercase().as_str() {
        "flac" => "FLAC",
        "wav" => "WAV",
        "m4a" => "M4A",
        "ogg" => "OGG",
        _ => "MP3",
    }
}

fn detect_format_label(path: &Path) -> &'static str {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or_default();
    detect_format_label_from_ext(ext)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn format_khz(sample_rate_hz: u32) -> String {
    let khz = (sample_rate_hz as f64) / 1000.0;
    if (khz.fract()).abs() < 0.05 {
        format!("{}", khz.round() as u32)
    } else {
        format!("{khz:.1}")
    }
}

fn build_spec_label(
    format: &str,
    bit_depth: Option<u8>,
    sample_rate: Option<u32>,
    bitrate_kbps: Option<u32>,
    file_size: u64,
    duration_sec: f64,
) -> String {
    let mut parts = vec![format.to_string()];

    if matches!(format, "FLAC" | "WAV") {
        if let Some(bd) = bit_depth {
            if bd > 0 {
                parts.push(format!("{bd}-bit"));
            }
        }
        if let Some(sr) = sample_rate {
            if sr > 0 {
                parts.push(format!("{} kHz", format_khz(sr)));
            }
        }
    } else if let Some(kbps) = bitrate_kbps.filter(|&b| b > 0) {
        parts.push(format!("{kbps} kbps"));
    } else if duration_sec > 0.0 && file_size > 0 {
        let est = ((file_size as f64 * 8.0) / duration_sec / 1000.0).round() as u32;
        let clamped = est.clamp(64, 512);
        parts.push(format!("{clamped} kbps"));
    } else if let Some(sr) = sample_rate.filter(|&s| s > 0) {
        parts.push(format!("{} kHz", format_khz(sr)));
    }

    parts.join(" · ")
}

fn save_dedup_cover(covers_dir: &Path, data: &[u8], mime: Option<&MimeType>) -> Option<String> {
    if data.len() < 32 {
        return None;
    }
    let ext = match mime {
        Some(MimeType::Png) => "png",
        Some(MimeType::Jpeg) => "jpg",
        Some(MimeType::Bmp) => "bmp",
        Some(MimeType::Gif) => "gif",
        Some(MimeType::Tiff) => "tif",
        _ => {
            // Detect basic magic bytes for webp/png/jpg
            if data.starts_with(b"\x89PNG\r\n\x1a\n") {
                "png"
            } else if data.len() >= 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP" {
                "webp"
            } else {
                "jpg"
            }
        }
    };

    if fs::create_dir_all(covers_dir).is_err() {
        return None;
    }
    let digest = sha256_hex(data);
    let filename = format!("{}.{}", &digest[..32], ext);
    let dest = covers_dir.join(&filename);
    if !dest.exists() && fs::write(&dest, data).is_err() {
        return None;
    }
    Some(filename)
}

/// Deterministic 68-bar waveform matching frontend `createDeterministicPeaks` aesthetic.
pub fn compute_deterministic_peaks(seed: &str, count: usize) -> Vec<f32> {
    let mut h: u32 = 2166136261;
    for b in seed.bytes() {
        h ^= b as u32;
        h = h.wrapping_mul(16777619);
    }

    let mut peaks = Vec::with_capacity(count);
    let denom = (count.max(1)) as f32;
    for i in 0..count {
        h ^= h << 13;
        h ^= h >> 17;
        h ^= h << 5;
        let rand = (h as f32) / (u32::MAX as f32);
        let t = (i as f32) / denom;
        let envelope = 0.32 + 0.68 * (t * std::f32::consts::PI).sin().powf(0.85);
        let wave = 0.55 + 0.45 * (t * 17.0 + rand * 2.2).sin().abs();
        let val = (0.14 + (0.24 + rand * 0.72) * envelope * wave).clamp(0.15, 0.95);
        peaks.push((val * 1000.0).round() / 1000.0);
    }
    peaks
}

fn stem_title_fallback(filename: &str) -> String {
    let path = Path::new(filename);
    path.file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.replace('_', " ").trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| filename.to_string())
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[allow(clippy::too_many_arguments)]
fn parse_audio_from_file(
    file: &mut File,
    file_path_str: String,
    canonical_seed: &str,
    original_filename: String,
    folder_hint: Option<String>,
    file_size: u64,
    format_hint: Option<&str>,
    covers_dir: &Path,
    imported_at: u64,
) -> Option<NativeScannedTrack> {
    let format = format_hint
        .map(detect_format_label_from_ext)
        .unwrap_or_else(|| detect_format_label(Path::new(&original_filename)))
        .to_string();

    let id_hash = sha256_hex(canonical_seed.as_bytes());
    let id = format!("nat-{}", &id_hash[..20]);
    let fingerprint = format!("{}::{}", original_filename.to_lowercase(), file_size);

    let mut title = String::new();
    let mut artist = String::new();
    let mut album = String::new();
    let mut track_number: Option<u32> = None;
    let mut duration_sec: f64 = 0.0;
    let mut bit_depth: Option<u8> = None;
    let mut sample_rate: Option<u32> = None;
    let mut bitrate_kbps: Option<u32> = None;
    let mut cover_filename: Option<String> = None;

    if let Ok(tagged) = read_from(file) {
        let props = tagged.properties();
        duration_sec = props.duration().as_secs_f64();
        bit_depth = props.bit_depth();
        sample_rate = props.sample_rate();
        bitrate_kbps = props.audio_bitrate();

        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(t) = tag.title() {
                title = t.trim().to_string();
            }
            if let Some(a) = tag.artist() {
                artist = a.trim().to_string();
            }
            if let Some(al) = tag.album() {
                album = al.trim().to_string();
            }
            track_number = tag.track();

            if let Some(pic) = tag.pictures().first() {
                cover_filename = save_dedup_cover(covers_dir, pic.data(), pic.mime_type());
            }
        }
    }

    if title.is_empty() {
        title = stem_title_fallback(&original_filename);
    }

    let spec_label = build_spec_label(
        &format,
        bit_depth,
        sample_rate,
        bitrate_kbps,
        file_size,
        duration_sec,
    );
    let has_embedded_cover = cover_filename.is_some();
    let waveform_peaks =
        compute_deterministic_peaks(&format!("{original_filename}|{file_size}|{title}"), 68);

    Some(NativeScannedTrack {
        id,
        file_path: file_path_str,
        fingerprint,
        original_filename,
        folder_hint,
        title,
        artist,
        album,
        duration: duration_sec,
        format,
        spec_label,
        cover_filename,
        has_embedded_cover,
        track_number,
        file_size,
        waveform_peaks,
        imported_at,
    })
}

fn parse_single_audio_file(
    path: &Path,
    covers_dir: &Path,
    imported_at: u64,
) -> Option<NativeScannedTrack> {
    let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let file_path_str = path.to_string_lossy().into_owned();
    let original_filename = path.file_name()?.to_string_lossy().into_owned();
    let folder_hint = path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty());

    let mut file = File::open(path).ok()?;
    let file_size = file.metadata().ok()?.len();
    let format = detect_format_label(path);

    parse_audio_from_file(
        &mut file,
        file_path_str,
        &canonical.to_string_lossy(),
        original_filename,
        folder_hint,
        file_size,
        Some(format),
        covers_dir,
        imported_at,
    )
}

pub fn default_device_music_dirs(app_audio_dir: Option<PathBuf>) -> Vec<String> {
    let mut dirs: Vec<String> = Vec::new();

    #[cfg(target_os = "android")]
    {
        for candidate in [
            "/storage/emulated/0/Music",
            "/storage/emulated/0/Download",
            "/storage/emulated/0/Audiobooks",
            "/storage/emulated/0/Podcasts",
        ] {
            let p = PathBuf::from(candidate);
            if p.is_dir() {
                dirs.push(candidate.to_string());
            }
        }
    }

    if let Some(audio_dir) = app_audio_dir {
        if audio_dir.is_dir() {
            let raw = audio_dir.to_string_lossy().into_owned();
            if !dirs.contains(&raw) {
                dirs.push(raw);
            }
        }
    }

    dirs
}

pub fn scan_paths_with_uri_opener<F>(
    raw_paths: &[String],
    covers_dir: &Path,
    registry: &MediaRegistry,
    open_uri: F,
) -> NativeScanResult
where
    F: Fn(&str) -> Option<(File, String, Option<String>)> + Sync,
{
    let mut audio_files: Vec<PathBuf> = Vec::new();
    let mut content_uris: Vec<String> = Vec::new();
    let mut skipped_count: usize = 0;

    for raw in raw_paths {
        if is_content_uri(raw) {
            content_uris.push(raw.clone());
            continue;
        }

        let p = PathBuf::from(raw);
        if !p.exists() {
            skipped_count += 1;
            continue;
        }
        if p.is_file() {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default();
            if is_hidden_name(name) {
                continue;
            }
            if is_supported_audio(&p) {
                audio_files.push(p);
            } else {
                skipped_count += 1;
            }
        } else if p.is_dir() {
            let walker = WalkDir::new(&p)
                .follow_links(false)
                .into_iter()
                .filter_entry(|entry| {
                    if entry.depth() == 0 {
                        return true;
                    }
                    let name = entry.file_name().to_str().unwrap_or_default();
                    !is_hidden_name(name)
                });

            for entry in walker.flatten() {
                let entry_path = entry.path();
                if entry_path.is_file() {
                    if is_supported_audio(entry_path) {
                        audio_files.push(entry_path.to_path_buf());
                    } else {
                        skipped_count += 1;
                    }
                }
            }
        }
    }

    audio_files.sort_by(|a, b| a.to_string_lossy().cmp(&b.to_string_lossy()));
    audio_files.dedup();
    content_uris.sort();
    content_uris.dedup();

    let imported_at = now_epoch_ms();
    let mut tracks: Vec<NativeScannedTrack> = audio_files
        .par_iter()
        .filter_map(|p| parse_single_audio_file(p, covers_dir, imported_at))
        .collect();

    for uri in content_uris {
        let Some((mut file, filename, folder_hint)) = open_uri(&uri) else {
            skipped_count += 1;
            continue;
        };
        if !is_supported_audio(Path::new(&filename)) {
            skipped_count += 1;
            continue;
        }
        let file_size = match file.metadata() {
            Ok(m) => m.len(),
            Err(_) => {
                skipped_count += 1;
                continue;
            }
        };
        let ext = Path::new(&filename)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("mp3")
            .to_string();
        if let Some(track) = parse_audio_from_file(
            &mut file,
            uri.clone(),
            &uri,
            filename,
            folder_hint,
            file_size,
            Some(&ext),
            covers_dir,
            imported_at,
        ) {
            registry.register_content_uri(
                track.id.clone(),
                uri,
                track.format.to_ascii_lowercase(),
            );
            tracks.push(track);
        } else {
            skipped_count += 1;
        }
    }

    for track in &tracks {
        if !is_content_uri(&track.file_path) {
            registry.register_audio(track.id.clone(), PathBuf::from(&track.file_path));
        }
    }

    NativeScanResult {
        tracks,
        skipped_count,
    }
}

#[allow(dead_code)]
pub fn scan_paths(
    raw_paths: &[String],
    covers_dir: &Path,
    registry: &MediaRegistry,
) -> NativeScanResult {
    scan_paths_with_uri_opener(raw_paths, covers_dir, registry, |_| None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_bundled_mp3_asset_with_lofty() {
        let sample_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("src")
            .join("assets")
            .join("sfx")
            .join("analog-swell.mp3");
        assert!(
            sample_path.is_file(),
            "Expected sample mp3 at {}",
            sample_path.display()
        );

        let covers_dir = std::env::temp_dir().join("vox_scanner_test_covers");
        let registry = MediaRegistry::new(covers_dir.clone());
        let result = scan_paths(
            &[sample_path.to_string_lossy().into_owned()],
            &covers_dir,
            &registry,
        );

        assert_eq!(result.tracks.len(), 1);
        assert_eq!(result.skipped_count, 0);
        let track = &result.tracks[0];
        assert_eq!(track.format, "MP3");
        assert!(track.duration > 0.0, "Expected duration > 0, got {}", track.duration);
        assert!(track.spec_label.starts_with("MP3"));
        assert_eq!(track.waveform_peaks.len(), 68);
        assert!(track.waveform_peaks.iter().all(|&p| (0.15..=0.95).contains(&p)));
        assert_eq!(registry.audio_count(), 1);

        let _ = fs::remove_dir_all(&covers_dir);
    }

    #[test]
    fn scans_content_uri_via_custom_opener() {
        let sample_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("src")
            .join("assets")
            .join("sfx")
            .join("analog-swell.mp3");
        let uri = "content://media/external/audio/media/99".to_string();
        let covers_dir = std::env::temp_dir().join("vox_scanner_uri_test_covers");
        let registry = MediaRegistry::new(covers_dir.clone());

        let result = scan_paths_with_uri_opener(
            std::slice::from_ref(&uri),
            &covers_dir,
            &registry,
            |req_uri| {
                if req_uri == uri {
                    let file = File::open(&sample_path).ok()?;
                    Some((file, "analog-swell.mp3".to_string(), Some("Music".to_string())))
                } else {
                    None
                }
            },
        );

        assert_eq!(result.tracks.len(), 1);
        assert_eq!(result.skipped_count, 0);
        assert_eq!(result.tracks[0].file_path, uri);
        assert_eq!(result.tracks[0].format, "MP3");
        assert_eq!(registry.audio_count(), 1);

        let _ = fs::remove_dir_all(&covers_dir);
    }
}
