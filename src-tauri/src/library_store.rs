use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::media_protocol::MediaRegistry;

const LIBRARY_FILE: &str = "library_v2.json";
const LIBRARY_TMP_FILE: &str = "library_v2.json.tmp";
const LIBRARY_BAK_FILE: &str = "library_v2.json.bak";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeTrackRecord {
    pub id: String,
    pub file_path: String,
    pub fingerprint: String,
    pub original_filename: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64,
    pub format: String,
    pub spec_label: String,
    pub cover_filename: Option<String>,
    pub cover_data_url: Option<String>,
    pub has_embedded_cover: bool,
    pub track_number: Option<u32>,
    pub file_size: u64,
    pub waveform_peaks: Vec<f32>,
    pub imported_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativePlaylistRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub track_ids: Vec<String>,
    pub custom_cover_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeLibrarySnapshot {
    pub tracks: Vec<NativeTrackRecord>,
    pub playlists: Vec<NativePlaylistRecord>,
    pub favorite_ids: Vec<String>,
    pub updated_at: u64,
}

pub fn load_snapshot(
    data_dir: &Path,
    registry: &MediaRegistry,
) -> Result<NativeLibrarySnapshot, String> {
    let target = data_dir.join(LIBRARY_FILE);
    if !target.exists() {
        return Ok(NativeLibrarySnapshot::default());
    }

    let raw = fs::read_to_string(&target)
        .map_err(|e| format!("Failed to read native library store: {e}"))?;
    let mut snapshot: NativeLibrarySnapshot = serde_json::from_str(&raw)
        .map_err(|e| format!("Failed to parse native library store: {e}"))?;

    snapshot.tracks.retain(|track| {
        if track.file_path.starts_with("content://") {
            registry.register_content_uri(
                track.id.clone(),
                track.file_path.clone(),
                track.format.to_ascii_lowercase(),
            );
            return true;
        }
        let p = PathBuf::from(&track.file_path);
        if p.is_file() {
            registry.register_audio(track.id.clone(), p);
            true
        } else {
            false
        }
    });

    Ok(snapshot)
}

pub fn save_snapshot(data_dir: &Path, snapshot: &NativeLibrarySnapshot) -> Result<(), String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("Failed to create app data directory: {e}"))?;

    let target = data_dir.join(LIBRARY_FILE);
    let tmp = data_dir.join(LIBRARY_TMP_FILE);
    let bak = data_dir.join(LIBRARY_BAK_FILE);

    let json = serde_json::to_vec_pretty(snapshot)
        .map_err(|e| format!("Failed to serialize native library snapshot: {e}"))?;

    {
        let mut file =
            File::create(&tmp).map_err(|e| format!("Failed to create temp library file: {e}"))?;
        file.write_all(&json)
            .map_err(|e| format!("Failed to write temp library file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Failed to sync temp library file: {e}"))?;
    }

    // Atomic-safe replace that handles Windows rename semantics cleanly
    if target.exists() {
        let _ = fs::remove_file(&bak);
        fs::rename(&target, &bak)
            .map_err(|e| format!("Failed to rotate previous library file: {e}"))?;
        if let Err(err) = fs::rename(&tmp, &target) {
            let _ = fs::rename(&bak, &target);
            return Err(format!("Failed to commit updated library file: {err}"));
        }
        let _ = fs::remove_file(&bak);
    } else {
        fs::rename(&tmp, &target)
            .map_err(|e| format!("Failed to move temp library file into place: {e}"))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("vox_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn save_and_load_round_trip() {
        let dir = unique_temp_dir("roundtrip");
        let audio_file = dir.join("sample.mp3");
        fs::write(&audio_file, b"fake mp3").expect("write audio stub");

        let registry = MediaRegistry::new(dir.join("covers"));
        let snapshot = NativeLibrarySnapshot {
            tracks: vec![NativeTrackRecord {
                id: "trk-1".to_string(),
                file_path: audio_file.to_string_lossy().into_owned(),
                fingerprint: "sample.mp3::8".to_string(),
                original_filename: "sample.mp3".to_string(),
                title: "Sample".to_string(),
                artist: "Artist".to_string(),
                album: "Album".to_string(),
                duration: 123.4,
                format: "MP3".to_string(),
                spec_label: "MP3 · 320 kbps".to_string(),
                cover_filename: None,
                cover_data_url: None,
                has_embedded_cover: false,
                track_number: Some(1),
                file_size: 8,
                waveform_peaks: vec![0.2, 0.8],
                imported_at: 42,
            }],
            playlists: vec![NativePlaylistRecord {
                id: "pl-1".to_string(),
                name: "Favorites".to_string(),
                description: "Custom".to_string(),
                track_ids: vec!["trk-1".to_string()],
                custom_cover_url: None,
            }],
            favorite_ids: vec!["trk-1".to_string()],
            updated_at: 99,
        };

        save_snapshot(&dir, &snapshot).expect("save first");
        save_snapshot(&dir, &snapshot).expect("overwrite save");

        let loaded = load_snapshot(&dir, &registry).expect("load");
        assert_eq!(loaded, snapshot);
        assert_eq!(registry.audio_count(), 1);

        // Removing the audio file should filter it out on next load
        fs::remove_file(&audio_file).expect("remove audio stub");
        let registry2 = MediaRegistry::new(dir.join("covers"));
        let loaded2 = load_snapshot(&dir, &registry2).expect("load missing");
        assert!(loaded2.tracks.is_empty());
        assert_eq!(registry2.audio_count(), 0);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn content_uri_tracks_survive_load_snapshot() {
        let dir = unique_temp_dir("content_uri");
        let uri = "content://media/external/audio/media/777".to_string();
        let snapshot = NativeLibrarySnapshot {
            tracks: vec![NativeTrackRecord {
                id: "nat-uri-777".to_string(),
                file_path: uri.clone(),
                fingerprint: "track.flac::1234".to_string(),
                original_filename: "track.flac".to_string(),
                title: "Mobile Track".to_string(),
                artist: "Artist".to_string(),
                album: "Album".to_string(),
                duration: 210.0,
                format: "FLAC".to_string(),
                spec_label: "FLAC · 16-bit · 44.1 kHz".to_string(),
                cover_filename: None,
                cover_data_url: None,
                has_embedded_cover: false,
                track_number: Some(1),
                file_size: 1234,
                waveform_peaks: vec![0.4, 0.7],
                imported_at: 100,
            }],
            playlists: Vec::new(),
            favorite_ids: Vec::new(),
            updated_at: 100,
        };

        save_snapshot(&dir, &snapshot).expect("save content uri snapshot");
        let registry = MediaRegistry::new(dir.join("covers"));
        let loaded = load_snapshot(&dir, &registry).expect("load content uri snapshot");
        assert_eq!(loaded.tracks.len(), 1);
        assert_eq!(loaded.tracks[0].file_path, uri);
        assert_eq!(registry.audio_count(), 1);

        let _ = fs::remove_dir_all(&dir);
    }
}
