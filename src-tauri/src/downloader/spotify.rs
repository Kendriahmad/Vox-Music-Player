use serde_json::Value;

use super::{DownloadSourceKind, ResolvedPlaylist, ResolvedTrack};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SpotifyEntityKind {
    Playlist,
    Album,
    Track,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpotifyTarget {
    pub kind: SpotifyEntityKind,
    pub id: String,
}

pub fn is_spotify_url(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.contains("open.spotify.com/")
        || lower.contains("spotify.link/")
        || lower.contains("spoti.fi/")
        || lower.starts_with("spotify:")
}

pub fn parse_spotify_target(raw: &str) -> Option<SpotifyTarget> {
    let trimmed = raw.trim();

    // Handle spotify:playlist:<id> URI format
    if let Some(rest) = trimmed.strip_prefix("spotify:") {
        let parts: Vec<&str> = rest.split(':').collect();
        if parts.len() >= 2 {
            let kind = match parts[parts.len() - 2] {
                "playlist" => SpotifyEntityKind::Playlist,
                "album" => SpotifyEntityKind::Album,
                "track" => SpotifyEntityKind::Track,
                _ => return None,
            };
            let id = parts[parts.len() - 1]
                .split(['?', '#'])
                .next()
                .unwrap_or("")
                .trim();
            if !id.is_empty() {
                return Some(SpotifyTarget {
                    kind,
                    id: id.to_string(),
                });
            }
        }
        return None;
    }

    // Strip query & hash
    let without_query = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let segments: Vec<&str> = without_query
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();

    for window in segments.windows(2) {
        let kind = match window[0] {
            "playlist" => Some(SpotifyEntityKind::Playlist),
            "album" => Some(SpotifyEntityKind::Album),
            "track" => Some(SpotifyEntityKind::Track),
            _ => None,
        };
        if let Some(kind) = kind {
            let id = window[1].trim();
            if id.len() >= 10 && id.chars().all(|c| c.is_ascii_alphanumeric()) {
                return Some(SpotifyTarget {
                    kind,
                    id: id.to_string(),
                });
            }
        }
    }

    None
}

fn extract_next_data_json(html: &str) -> Result<Value, String> {
    let marker = "id=\"__NEXT_DATA__\"";
    let marker_pos = html
        .find(marker)
        .ok_or_else(|| "Could not locate Spotify embed metadata payload in page HTML".to_string())?;
    let after_marker = &html[marker_pos + marker.len()..];
    let open_end = after_marker
        .find('>')
        .ok_or_else(|| "Malformed Spotify embed script tag".to_string())?;
    let json_start = &after_marker[open_end + 1..];
    let close_pos = json_start
        .find("</script>")
        .ok_or_else(|| "Unterminated Spotify embed script tag".to_string())?;
    let raw_json = json_start[..close_pos].trim();
    serde_json::from_str::<Value>(raw_json)
        .map_err(|e| format!("Failed to parse Spotify embed JSON: {e}"))
}

fn pick_best_cover_url(entity: &Value) -> Option<String> {
    let mut best: Option<(i64, String)> = None;

    let candidates = entity
        .pointer("/visualIdentity/image")
        .and_then(|v| v.as_array())
        .or_else(|| entity.pointer("/coverArt/sources").and_then(|v| v.as_array()))
        .or_else(|| entity.pointer("/images").and_then(|v| v.as_array()));

    if let Some(arr) = candidates {
        for item in arr {
            let Some(url) = item.get("url").and_then(|u| u.as_str()) else {
                continue;
            };
            let width = item
                .get("maxWidth")
                .or_else(|| item.get("width"))
                .and_then(|w| w.as_i64())
                .unwrap_or(0);
            match &best {
                Some((best_w, _)) if width <= *best_w => {}
                _ => best = Some((width, url.to_string())),
            }
        }
    }

    best.map(|(_, u)| u)
}

fn clean_artist_list(raw: &str) -> String {
    raw.replace('\u{00a0}', " ")
        .split([';', '\n'])
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(", ")
}

fn join_artists_array(arr: &[Value]) -> String {
    arr.iter()
        .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(", ")
}

pub fn parse_spotify_embed_html(
    html: &str,
    target: &SpotifyTarget,
    source_url: &str,
) -> Result<ResolvedPlaylist, String> {
    let root = extract_next_data_json(html)?;
    let entity = root
        .pointer("/props/pageProps/state/data/entity")
        .ok_or_else(|| {
            "Spotify embed page did not contain public track data (make sure the playlist is public)."
                .to_string()
        })?;

    let cover_url = pick_best_cover_url(entity);
    let entity_title = entity
        .get("name")
        .or_else(|| entity.get("title"))
        .and_then(|v| v.as_str())
        .unwrap_or("Spotify Import")
        .trim()
        .to_string();

    let subtitle_owner = entity
        .get("subtitle")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut tracks: Vec<ResolvedTrack> = Vec::new();

    match target.kind {
        SpotifyEntityKind::Track => {
            let artist = entity
                .get("artists")
                .and_then(|v| v.as_array())
                .map(|arr| join_artists_array(arr))
                .filter(|s| !s.is_empty())
                .or_else(|| subtitle_owner.clone())
                .unwrap_or_else(|| "Unknown Artist".to_string());
            let duration_ms = entity
                .get("duration")
                .or_else(|| entity.get("duration_ms"))
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0);
            tracks.push(ResolvedTrack {
                id: format!("sp:{}", target.id),
                title: entity_title.clone(),
                artist,
                album: entity_title.clone(),
                duration_sec: (duration_ms / 1000.0).max(0.0),
                cover_url: cover_url.clone(),
                source_url: None,
                track_number: Some(1),
            });
        }
        SpotifyEntityKind::Playlist | SpotifyEntityKind::Album => {
            let default_album = if target.kind == SpotifyEntityKind::Album {
                entity_title.clone()
            } else {
                String::new()
            };

            if let Some(track_list) = entity.get("trackList").and_then(|v| v.as_array()) {
                for (idx, item) in track_list.iter().enumerate() {
                    let title = item
                        .get("title")
                        .or_else(|| item.get("name"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    if title.is_empty() {
                        continue;
                    }
                    let artist = item
                        .get("subtitle")
                        .and_then(|v| v.as_str())
                        .map(clean_artist_list)
                        .filter(|s| !s.is_empty())
                        .or_else(|| {
                            item.get("artists")
                                .and_then(|v| v.as_array())
                                .map(|a| join_artists_array(a))
                        })
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| "Unknown Artist".to_string());

                    let uri = item
                        .get("uri")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let track_id = uri
                        .rsplit(':')
                        .next()
                        .filter(|s| !s.is_empty())
                        .map(|s| format!("sp:{s}"))
                        .unwrap_or_else(|| format!("sp:{}:{}", target.id, idx + 1));

                    let duration_ms = item
                        .get("duration")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);

                    let album = if default_album.is_empty() {
                        entity_title.clone()
                    } else {
                        default_album.clone()
                    };

                    tracks.push(ResolvedTrack {
                        id: track_id,
                        title,
                        artist,
                        album,
                        duration_sec: (duration_ms / 1000.0).max(0.0),
                        cover_url: cover_url.clone(),
                        source_url: None,
                        track_number: Some((idx + 1) as u32),
                    });
                }
            } else if let Some(items) = entity
                .pointer("/tracks/items")
                .and_then(|v| v.as_array())
            {
                for (idx, wrapper) in items.iter().enumerate() {
                    let item = wrapper.get("track").unwrap_or(wrapper);
                    let title = item
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    if title.is_empty() {
                        continue;
                    }
                    let artist = item
                        .get("artists")
                        .and_then(|v| v.as_array())
                        .map(|a| join_artists_array(a))
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| "Unknown Artist".to_string());
                    let album = item
                        .pointer("/album/name")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| entity_title.clone());
                    let track_cover = item
                        .pointer("/album/images/0/url")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .or_else(|| cover_url.clone());
                    let duration_ms = item
                        .get("duration_ms")
                        .or_else(|| item.get("duration"))
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);
                    let id = item
                        .get("id")
                        .and_then(|v| v.as_str())
                        .map(|s| format!("sp:{s}"))
                        .unwrap_or_else(|| format!("sp:{}:{}", target.id, idx + 1));

                    tracks.push(ResolvedTrack {
                        id,
                        title,
                        artist,
                        album,
                        duration_sec: (duration_ms / 1000.0).max(0.0),
                        cover_url: track_cover,
                        source_url: None,
                        track_number: Some((idx + 1) as u32),
                    });
                }
            }
        }
    }

    if tracks.is_empty() {
        return Err(
            "No tracks found in this Spotify link. Make sure the playlist is set to Public, or import via Exportify CSV."
                .to_string(),
        );
    }

    let truncated_note = if target.kind == SpotifyEntityKind::Playlist && tracks.len() >= 100 {
        Some(
            "Spotify public embed returns up to 100 tracks. For larger or private playlists, switch to the Exportify CSV tab."
                .to_string(),
        )
    } else {
        None
    };

    let description = match (&target.kind, &subtitle_owner) {
        (SpotifyEntityKind::Playlist, Some(owner)) => format!("Imported from Spotify · by {owner}"),
        (SpotifyEntityKind::Album, Some(artist)) => format!("Spotify album · {artist}"),
        (SpotifyEntityKind::Track, _) => "Imported from Spotify".to_string(),
        _ => "Imported from Spotify".to_string(),
    };

    Ok(ResolvedPlaylist {
        source_kind: DownloadSourceKind::Spotify,
        source_url: source_url.to_string(),
        title: entity_title,
        description,
        cover_url,
        truncated_note,
        tracks,
    })
}

pub async fn resolve_spotify_url(raw_url: &str) -> Result<ResolvedPlaylist, String> {
    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36")
        .build()
        .map_err(|e| format!("Failed creating HTTP client: {e}"))?;

    let mut effective_url = raw_url.trim().to_string();

    // Expand spotify.link / spoti.fi short links
    let lower = effective_url.to_ascii_lowercase();
    if lower.contains("spotify.link/") || lower.contains("spoti.fi/") {
        let resp = client
            .get(&effective_url)
            .send()
            .await
            .map_err(|e| format!("Failed resolving Spotify short link: {e}"))?;
        effective_url = resp.url().to_string();
    }

    let target = parse_spotify_target(&effective_url).ok_or_else(|| {
        "Unrecognized Spotify URL. Paste a Spotify playlist, album, or track link.".to_string()
    })?;

    let kind_slug = match target.kind {
        SpotifyEntityKind::Playlist => "playlist",
        SpotifyEntityKind::Album => "album",
        SpotifyEntityKind::Track => "track",
    };

    let embed_url = format!("https://open.spotify.com/embed/{kind_slug}/{}", target.id);
    let resp = client
        .get(&embed_url)
        .header("Accept", "text/html,application/xhtml+xml")
        .header("Accept-Language", "en-US,en;q=0.9")
        .send()
        .await
        .map_err(|e| format!("Failed fetching Spotify embed page: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Spotify returned HTTP {}. Verify the link is valid and public.",
            resp.status()
        ));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading Spotify response body: {e}"))?;

    parse_spotify_embed_html(&html, &target, &effective_url)
}

/// Minimal RFC-4180 CSV parser handling quoted commas, escaped quotes, and CRLF/LF.
fn parse_csv_rows(input: &str) -> Vec<Vec<String>> {
    let cleaned = input.strip_prefix('\u{feff}').unwrap_or(input);
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = cleaned.chars().peekable();

    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(c);
            }
        } else {
            match c {
                '"' => in_quotes = true,
                ',' => {
                    row.push(std::mem::take(&mut field));
                }
                '\r' => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    row.push(std::mem::take(&mut field));
                    if row.iter().any(|cell| !cell.trim().is_empty()) {
                        rows.push(std::mem::take(&mut row));
                    } else {
                        row.clear();
                    }
                }
                '\n' => {
                    row.push(std::mem::take(&mut field));
                    if row.iter().any(|cell| !cell.trim().is_empty()) {
                        rows.push(std::mem::take(&mut row));
                    } else {
                        row.clear();
                    }
                }
                _ => field.push(c),
            }
        }
    }

    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        if row.iter().any(|cell| !cell.trim().is_empty()) {
            rows.push(row);
        }
    }

    rows
}

fn find_col(headers: &[String], aliases: &[&str]) -> Option<usize> {
    for alias in aliases {
        if let Some(idx) = headers.iter().position(|h| h == alias) {
            return Some(idx);
        }
    }
    None
}

fn parse_duration_seconds(raw: &str) -> f64 {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return 0.0;
    }
    if let Some((min_s, sec_s)) = trimmed.split_once(':') {
        let mins = min_s.trim().parse::<f64>().unwrap_or(0.0);
        let secs = sec_s.trim().parse::<f64>().unwrap_or(0.0);
        return (mins * 60.0 + secs).max(0.0);
    }
    let val = trimmed.parse::<f64>().unwrap_or(0.0);
    // Exportify stores Duration (ms); values > 10000 are milliseconds
    if val > 10_000.0 {
        val / 1000.0
    } else {
        val.max(0.0)
    }
}

pub fn parse_exportify_csv(csv_text: &str, playlist_name: &str) -> Result<ResolvedPlaylist, String> {
    let rows = parse_csv_rows(csv_text);
    if rows.len() < 2 {
        return Err("CSV file is empty or missing track rows.".to_string());
    }

    let headers: Vec<String> = rows[0]
        .iter()
        .map(|h| h.trim().to_ascii_lowercase())
        .collect();

    let title_col = find_col(&headers, &["track name", "title", "song", "name"]).ok_or_else(
        || {
            "CSV is missing a 'Track Name' column. Export your playlist using Exportify (CSV)."
                .to_string()
        },
    )?;
    let artist_col = find_col(
        &headers,
        &["artist name(s)", "artist name", "artists", "artist"],
    );
    let album_col = find_col(&headers, &["album name", "album"]);
    let duration_col = find_col(
        &headers,
        &["duration (ms)", "track duration (ms)", "duration"],
    );
    let uri_col = find_col(&headers, &["track uri", "spotify id", "uri"]);
    let cover_col = find_col(&headers, &["album image url", "cover url", "image url"]);

    let clean_name = playlist_name
        .trim()
        .trim_end_matches(".csv")
        .trim_end_matches(".CSV")
        .replace('_', " ");
    let final_playlist_name = if clean_name.is_empty() {
        "Exportify Playlist".to_string()
    } else {
        clean_name
    };

    let mut tracks: Vec<ResolvedTrack> = Vec::new();
    let mut playlist_cover: Option<String> = None;

    for (idx, row) in rows.iter().skip(1).enumerate() {
        let title = row
            .get(title_col)
            .map(|s| s.trim())
            .unwrap_or("")
            .to_string();
        if title.is_empty() {
            continue;
        }
        let artist = artist_col
            .and_then(|c| row.get(c))
            .map(|s| clean_artist_list(s))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown Artist".to_string());
        let album = album_col
            .and_then(|c| row.get(c))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| final_playlist_name.clone());
        let duration_sec = duration_col
            .and_then(|c| row.get(c))
            .map(|s| parse_duration_seconds(s))
            .unwrap_or(0.0);
        let cover_url = cover_col
            .and_then(|c| row.get(c))
            .map(|s| s.trim().to_string())
            .filter(|s| s.starts_with("http://") || s.starts_with("https://"));

        if playlist_cover.is_none() && cover_url.is_some() {
            playlist_cover = cover_url.clone();
        }

        let id = uri_col
            .and_then(|c| row.get(c))
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|uri| {
                let tail = uri.rsplit(':').next().unwrap_or(uri);
                format!("csv:{tail}")
            })
            .unwrap_or_else(|| format!("csv:{}", idx + 1));

        tracks.push(ResolvedTrack {
            id,
            title,
            artist,
            album,
            duration_sec,
            cover_url,
            source_url: None,
            track_number: Some((tracks.len() + 1) as u32),
        });
    }

    if tracks.is_empty() {
        return Err("No valid track entries found in the CSV file.".to_string());
    }

    Ok(ResolvedPlaylist {
        source_kind: DownloadSourceKind::ExportifyCsv,
        source_url: format!("exportify://{final_playlist_name}"),
        title: final_playlist_name,
        description: format!("Imported from Exportify CSV · {} tracks", tracks.len()),
        cover_url: playlist_cover,
        truncated_note: None,
        tracks,
    })
}
