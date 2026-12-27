use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use tauri::http::{header, Method, Request, Response, StatusCode};

const MAX_STREAM_CHUNK: u64 = 1024 * 1024; // 1 MiB cap for open-ended Range requests

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MediaSource {
    LocalPath(PathBuf),
    ContentUri { uri: String, ext_hint: String },
}

pub struct MediaRegistry {
    audio_map: RwLock<HashMap<String, MediaSource>>,
    covers_dir: PathBuf,
}

impl MediaRegistry {
    pub fn new(covers_dir: PathBuf) -> Self {
        Self {
            audio_map: RwLock::new(HashMap::new()),
            covers_dir,
        }
    }

    pub fn register_audio(&self, id: String, path: PathBuf) {
        self.register_audio_source(id, MediaSource::LocalPath(path));
    }

    pub fn register_content_uri(&self, id: String, uri: String, ext_hint: String) {
        self.register_audio_source(id, MediaSource::ContentUri { uri, ext_hint });
    }

    pub fn register_audio_source(&self, id: String, source: MediaSource) {
        if let Ok(mut map) = self.audio_map.write() {
            map.insert(id, source);
        }
    }

    pub fn unregister_audio(&self, id: &str) {
        if let Ok(mut map) = self.audio_map.write() {
            map.remove(id);
        }
    }

    pub fn resolve_audio_source(&self, id: &str) -> Option<MediaSource> {
        let map = self.audio_map.read().ok()?;
        map.get(id).cloned()
    }

    #[allow(dead_code)]
    pub fn resolve_audio(&self, id: &str) -> Option<PathBuf> {
        match self.resolve_audio_source(id)? {
            MediaSource::LocalPath(path) => Some(path),
            MediaSource::ContentUri { .. } => None,
        }
    }

    pub fn resolve_cover(&self, filename: &str) -> Option<PathBuf> {
        if filename.is_empty()
            || filename.contains("..")
            || filename.contains('/')
            || filename.contains('\\')
            || filename.contains('\0')
        {
            return None;
        }
        let candidate = self.covers_dir.join(filename);
        if candidate.is_file() {
            Some(candidate)
        } else {
            None
        }
    }

    pub fn audio_count(&self) -> usize {
        self.audio_map.read().map(|m| m.len()).unwrap_or(0)
    }
}

pub fn mime_type_for_ext(ext: &str) -> &'static str {
    match ext.trim_start_matches('.').to_ascii_lowercase().as_str() {
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "ogg" => "audio/ogg",
        "png" => "image/png",
        "webp" => "image/webp",
        "jpg" | "jpeg" => "image/jpeg",
        _ => "application/octet-stream",
    }
}

pub fn mime_type_for_path(path: &Path) -> &'static str {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or_default();
    mime_type_for_ext(ext)
}

pub fn parse_range(range_header: &str, file_size: u64, max_chunk: u64) -> Option<(u64, u64)> {
    if file_size == 0 {
        return None;
    }
    let trimmed = range_header.trim();
    let spec = trimmed.strip_prefix("bytes=")?;
    // Support single range (ignore anything after comma if multi-range)
    let first_range = spec.split(',').next()?.trim();
    let (start_str, end_str) = first_range.split_once('-')?;

    if start_str.is_empty() {
        // Suffix range: bytes=-N
        let suffix_len = end_str.parse::<u64>().ok()?;
        if suffix_len == 0 {
            return None;
        }
        let start = file_size.saturating_sub(suffix_len);
        let end = file_size - 1;
        return Some((start, end));
    }

    let start = start_str.parse::<u64>().ok()?;
    if start >= file_size {
        return None;
    }

    let end = if end_str.is_empty() {
        let cap = if max_chunk > 0 { max_chunk } else { file_size };
        start.saturating_add(cap - 1).min(file_size - 1)
    } else {
        let requested_end = end_str.parse::<u64>().ok()?;
        if requested_end < start {
            return None;
        }
        requested_end.min(file_size - 1)
    };

    Some((start, end))
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn base_response(status: StatusCode) -> tauri::http::response::Builder {
    Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Range, Content-Length, Accept-Ranges",
        )
}

fn empty_response(status: StatusCode) -> Response<Vec<u8>> {
    base_response(status)
        .header(header::CONTENT_LENGTH, "0")
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn handle_voxmedia_request_with_opener<F>(
    registry: Arc<MediaRegistry>,
    request: Request<Vec<u8>>,
    open_uri: F,
) -> Response<Vec<u8>>
where
    F: Fn(&str) -> Option<File>,
{
    let method = request.method().clone();
    if method == Method::OPTIONS {
        return empty_response(StatusCode::NO_CONTENT);
    }
    if method != Method::GET && method != Method::HEAD {
        return empty_response(StatusCode::METHOD_NOT_ALLOWED);
    }

    let is_head = method == Method::HEAD;
    let raw_path = request.uri().path();
    let decoded_path = percent_decode(raw_path);

    if let Some(track_id) = decoded_path.strip_prefix("/audio/") {
        let Some(source) = registry.resolve_audio_source(track_id) else {
            return empty_response(StatusCode::NOT_FOUND);
        };

        let (file, mime) = match source {
            MediaSource::LocalPath(file_path) => match File::open(&file_path) {
                Ok(f) => (f, mime_type_for_path(&file_path)),
                Err(_) => return empty_response(StatusCode::NOT_FOUND),
            },
            MediaSource::ContentUri { uri, ext_hint } => match open_uri(&uri) {
                Some(f) => (f, mime_type_for_ext(&ext_hint)),
                None => return empty_response(StatusCode::NOT_FOUND),
            },
        };

        return serve_audio_file(file, mime, &request, is_head);
    }

    if let Some(cover_filename) = decoded_path.strip_prefix("/cover/") {
        let Some(file_path) = registry.resolve_cover(cover_filename) else {
            return empty_response(StatusCode::NOT_FOUND);
        };
        return serve_cover_file(&file_path, is_head);
    }

    empty_response(StatusCode::NOT_FOUND)
}

#[allow(dead_code)]
pub fn handle_voxmedia_request(
    registry: Arc<MediaRegistry>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    handle_voxmedia_request_with_opener(registry, request, |_| None)
}

fn serve_audio_file(
    mut file: File,
    mime: &'static str,
    request: &Request<Vec<u8>>,
    is_head: bool,
) -> Response<Vec<u8>> {
    let file_size = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR),
    };

    if let Some(range_header) = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
    {
        let Some((start, end)) = parse_range(range_header, file_size, MAX_STREAM_CHUNK) else {
            return base_response(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{file_size}"))
                .header(header::CONTENT_LENGTH, "0")
                .body(Vec::new())
                .unwrap_or_else(|_| Response::new(Vec::new()));
        };

        let length = end - start + 1;
        let body = if is_head {
            Vec::new()
        } else {
            let mut buf = vec![0u8; length as usize];
            if file.seek(SeekFrom::Start(start)).is_err() {
                return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
            }
            if file.read_exact(&mut buf).is_err() {
                return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
            }
            buf
        };

        return base_response(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{file_size}"),
            )
            .header(header::CONTENT_LENGTH, length.to_string())
            .body(body)
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    let body = if is_head {
        Vec::new()
    } else {
        let mut buf = Vec::with_capacity(file_size.min(64 * 1024 * 1024) as usize);
        if file.read_to_end(&mut buf).is_err() {
            return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
        }
        buf
    };

    base_response(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, file_size.to_string())
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn serve_cover_file(file_path: &Path, is_head: bool) -> Response<Vec<u8>> {
    let mut file = match File::open(file_path) {
        Ok(f) => f,
        Err(_) => return empty_response(StatusCode::NOT_FOUND),
    };
    let file_size = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR),
    };
    let mime = mime_type_for_path(file_path);

    let body = if is_head {
        Vec::new()
    } else {
        let mut buf = Vec::with_capacity(file_size as usize);
        if file.read_to_end(&mut buf).is_err() {
            return empty_response(StatusCode::INTERNAL_SERVER_ERROR);
        }
        buf
    };

    base_response(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, file_size.to_string())
        .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn parse_range_open_ended_caps_chunk() {
        let chunk = 1024 * 1024;
        let res = parse_range("bytes=0-", 10 * 1024 * 1024, chunk);
        assert_eq!(res, Some((0, chunk - 1)));
    }

    #[test]
    fn parse_range_open_ended_clamps_to_eof() {
        let res = parse_range("bytes=900-", 1000, 1024);
        assert_eq!(res, Some((900, 999)));
    }

    #[test]
    fn parse_range_explicit_bounds() {
        assert_eq!(parse_range("bytes=10-25", 100, 1024), Some((10, 25)));
        assert_eq!(parse_range("bytes=10-500", 100, 1024), Some((10, 99)));
        assert_eq!(parse_range("bytes=50-20", 100, 1024), None);
        assert_eq!(parse_range("bytes=100-110", 100, 1024), None);
    }

    #[test]
    fn parse_range_suffix() {
        assert_eq!(parse_range("bytes=-250", 1000, 1024), Some((750, 999)));
        assert_eq!(parse_range("bytes=-5000", 1000, 1024), Some((0, 999)));
        assert_eq!(parse_range("bytes=-0", 1000, 1024), None);
    }

    #[test]
    fn mime_types_match_audio_and_images() {
        assert_eq!(mime_type_for_path(Path::new("song.FLAC")), "audio/flac");
        assert_eq!(mime_type_for_path(Path::new("song.mp3")), "audio/mpeg");
        assert_eq!(mime_type_for_path(Path::new("song.wav")), "audio/wav");
        assert_eq!(mime_type_for_path(Path::new("song.m4a")), "audio/mp4");
        assert_eq!(mime_type_for_path(Path::new("song.ogg")), "audio/ogg");
        assert_eq!(mime_type_for_ext("flac"), "audio/flac");
        assert_eq!(mime_type_for_ext(".MP3"), "audio/mpeg");
        assert_eq!(mime_type_for_path(Path::new("cover.png")), "image/png");
        assert_eq!(mime_type_for_path(Path::new("cover.webp")), "image/webp");
        assert_eq!(mime_type_for_path(Path::new("cover.jpeg")), "image/jpeg");
    }

    #[test]
    fn resolve_cover_rejects_path_traversal() {
        let registry = MediaRegistry::new(std::env::temp_dir());
        assert!(registry.resolve_cover("../secret.txt").is_none());
        assert!(registry.resolve_cover("sub/cover.jpg").is_none());
        assert!(registry.resolve_cover("sub\\cover.jpg").is_none());
        assert!(registry.resolve_cover("").is_none());
        assert!(registry.resolve_cover("bad\0name.jpg").is_none());
    }

    #[test]
    fn streams_content_uri_with_range_via_opener() {
        let temp_file = std::env::temp_dir().join("vox_content_uri_stream_test.mp3");
        {
            let mut f = File::create(&temp_file).expect("create temp file");
            f.write_all(b"0123456789ABCDEF").expect("write test bytes");
        }

        let registry = Arc::new(MediaRegistry::new(std::env::temp_dir()));
        registry.register_content_uri(
            "nat-uri-1".to_string(),
            "content://media/external/audio/media/42".to_string(),
            "mp3".to_string(),
        );

        let request = Request::builder()
            .method(Method::GET)
            .uri("http://voxmedia.localhost/audio/nat-uri-1")
            .header(header::RANGE, "bytes=4-9")
            .body(Vec::new())
            .expect("build request");

        let response = handle_voxmedia_request_with_opener(registry, request, |uri| {
            if uri == "content://media/external/audio/media/42" {
                File::open(&temp_file).ok()
            } else {
                None
            }
        });

        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(
            response
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok()),
            Some("audio/mpeg")
        );
        assert_eq!(
            response
                .headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok()),
            Some("bytes 4-9/16")
        );
        assert_eq!(response.body().as_slice(), b"456789");

        let _ = std::fs::remove_file(&temp_file);
    }
}
