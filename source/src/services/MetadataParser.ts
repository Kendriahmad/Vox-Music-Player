import type { AudioFormat, Track } from '../types/player';
import type { IngestedFileEntry } from '../platform/tauriBridge';
import { cropBakedLetterboxUrl } from './ImageCropper';
import { createDeterministicPeaks, createMinimalSleeveDataUrl } from './ProceduralArt';
import { buildTrackFingerprint, cleanTrackMetadata } from './TrackEnrichmentService';

interface ParsedAudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  trackNumber?: number;
  durationSec?: number;
  coverUrl?: string;
  specLabel?: string;
}

function decodeStringBytes(bytes: Uint8Array, encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'latin1'): string {
  const decoder = new TextDecoder(encoding === 'latin1' ? 'iso-8859-1' : encoding);
  return decoder.decode(bytes).replace(/\0+/g, '').trim();
}

function decodeId3Text(payload: Uint8Array): string {
  if (payload.length === 0) {
    return '';
  }
  const enc = payload[0];
  const body = payload.subarray(1);
  if (enc === 0) {
    return decodeStringBytes(body, 'latin1');
  }
  if (enc === 1) {
    if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) {
      return decodeStringBytes(body.subarray(2), 'utf-16le');
    }
    if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
      return decodeStringBytes(body.subarray(2), 'utf-16be');
    }
    return decodeStringBytes(body, 'utf-16le');
  }
  if (enc === 2) {
    return decodeStringBytes(body, 'utf-16be');
  }
  return decodeStringBytes(body, 'utf-8');
}

function readSynchsafeInt(view: DataView, offset: number): number {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

function parseApicFrame(payload: Uint8Array, isV22: boolean): string | undefined {
  if (payload.length < 8) {
    return undefined;
  }
  const enc = payload[0] ?? 0;
  let cursor = 1;
  let mime = 'image/jpeg';

  if (isV22) {
    const fmt = decodeStringBytes(payload.subarray(1, 4), 'latin1').toLowerCase();
    mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
    cursor = 4;
  } else {
    let mimeEnd = cursor;
    while (mimeEnd < payload.length && payload[mimeEnd] !== 0) {
      mimeEnd++;
    }
    const rawMime = decodeStringBytes(payload.subarray(cursor, mimeEnd), 'latin1').toLowerCase();
    if (rawMime.includes('png')) {
      mime = 'image/png';
    } else if (rawMime.includes('webp')) {
      mime = 'image/webp';
    } else {
      mime = 'image/jpeg';
    }
    cursor = mimeEnd + 1;
  }

  // Picture type byte
  cursor += 1;

  // Skip null-terminated description
  if (enc === 1 || enc === 2) {
    while (cursor + 1 < payload.length) {
      if (payload[cursor] === 0 && payload[cursor + 1] === 0) {
        cursor += 2;
        break;
      }
      cursor += 2;
    }
  } else {
    while (cursor < payload.length) {
      if (payload[cursor] === 0) {
        cursor += 1;
        break;
      }
      cursor += 1;
    }
  }

  if (cursor >= payload.length) {
    return undefined;
  }

  const imageBytes = payload.slice(cursor);
  if (imageBytes.byteLength < 32) {
    return undefined;
  }
  const blob = new Blob([imageBytes], { type: mime });
  return URL.createObjectURL(blob);
}

function parseId3v2Buffer(buffer: ArrayBuffer, offset = 0): ParsedAudioMetadata {
  const result: ParsedAudioMetadata = {};
  if (buffer.byteLength - offset < 10) {
    return result;
  }
  const view = new DataView(buffer, offset);
  const magic =
    String.fromCharCode(view.getUint8(0)) +
    String.fromCharCode(view.getUint8(1)) +
    String.fromCharCode(view.getUint8(2));
  if (magic !== 'ID3') {
    return result;
  }

  const versionMajor = view.getUint8(3);
  const flags = view.getUint8(5);
  const tagSize = readSynchsafeInt(view, 6);
  const endOffset = Math.min(view.byteLength, 10 + tagSize);

  let pos = 10;
  // Skip extended header if present in v2.3 / v2.4
  if ((flags & 0x40) !== 0 && pos + 4 <= endOffset) {
    const extSize = versionMajor === 4 ? readSynchsafeInt(view, pos) : view.getUint32(pos, false);
    pos += versionMajor === 4 ? extSize : extSize + 4;
  }

  const bytes = new Uint8Array(buffer, offset);

  while (pos < endOffset) {
    if (versionMajor === 2) {
      if (pos + 6 > endOffset) {
        break;
      }
      const frameId = decodeStringBytes(bytes.subarray(pos, pos + 3), 'latin1');
      if (!frameId || frameId.charCodeAt(0) === 0) {
        break;
      }
      const frameSize =
        ((bytes[pos + 3] ?? 0) << 16) | ((bytes[pos + 4] ?? 0) << 8) | (bytes[pos + 5] ?? 0);
      pos += 6;
      if (frameSize <= 0 || pos + frameSize > endOffset) {
        break;
      }
      const payload = bytes.subarray(pos, pos + frameSize);
      pos += frameSize;

      if (frameId === 'TT2') result.title = decodeId3Text(payload) || result.title;
      else if (frameId === 'TP1') result.artist = decodeId3Text(payload) || result.artist;
      else if (frameId === 'TAL') result.album = decodeId3Text(payload) || result.album;
      else if (frameId === 'TRK') {
        const num = Number.parseInt(decodeId3Text(payload).split('/')[0] ?? '', 10);
        if (Number.isFinite(num)) result.trackNumber = num;
      } else if (frameId === 'PIC' && !result.coverUrl) {
        result.coverUrl = parseApicFrame(payload, true);
      }
    } else {
      if (pos + 10 > endOffset) {
        break;
      }
      const frameId = decodeStringBytes(bytes.subarray(pos, pos + 4), 'latin1');
      if (!frameId || !/^[A-Z0-9]{4}$/.test(frameId)) {
        break;
      }
      const frameSize =
        versionMajor === 4 ? readSynchsafeInt(view, pos + 4) : view.getUint32(pos + 4, false);
      pos += 10;
      if (frameSize <= 0 || pos + frameSize > endOffset) {
        break;
      }
      const payload = bytes.subarray(pos, pos + frameSize);
      pos += frameSize;

      if (frameId === 'TIT2') result.title = decodeId3Text(payload) || result.title;
      else if (frameId === 'TPE1') result.artist = decodeId3Text(payload) || result.artist;
      else if (frameId === 'TALB') result.album = decodeId3Text(payload) || result.album;
      else if (frameId === 'TRCK') {
        const num = Number.parseInt(decodeId3Text(payload).split('/')[0] ?? '', 10);
        if (Number.isFinite(num)) result.trackNumber = num;
      } else if (frameId === 'TLEN') {
        const ms = Number.parseInt(decodeId3Text(payload), 10);
        if (Number.isFinite(ms) && ms > 0) result.durationSec = ms / 1000;
      } else if (frameId === 'APIC' && !result.coverUrl) {
        result.coverUrl = parseApicFrame(payload, false);
      }
    }
  }

  return result;
}

function parseFlacBuffer(buffer: ArrayBuffer): ParsedAudioMetadata {
  const result: ParsedAudioMetadata = {};
  if (buffer.byteLength < 42) {
    return result;
  }
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const magic = decodeStringBytes(bytes.subarray(0, 4), 'latin1');
  if (magic !== 'fLaC') {
    return result;
  }

  let pos = 4;
  let isLast = false;

  while (!isLast && pos + 4 <= buffer.byteLength) {
    const headerByte = view.getUint8(pos);
    isLast = (headerByte & 0x80) !== 0;
    const blockType = headerByte & 0x7f;
    const blockLen =
      (view.getUint8(pos + 1) << 16) | (view.getUint8(pos + 2) << 8) | view.getUint8(pos + 3);
    pos += 4;

    if (pos + blockLen > buffer.byteLength) {
      break;
    }

    if (blockType === 0 && blockLen >= 18) {
      // STREAMINFO: 10 bytes block/frame sizes, then 20-bit sampleRate, 3-bit channels, 5-bit bps, 36-bit totalSamples
      const b10 = view.getUint8(pos + 10);
      const b11 = view.getUint8(pos + 11);
      const b12 = view.getUint8(pos + 12);
      const b13 = view.getUint8(pos + 13);

      const sampleRate = (b10 << 12) | (b11 << 4) | (b12 >> 4);
      const bitsPerSample = (((b12 & 0x01) << 4) | (b13 >> 4)) + 1;
      const upperSamples = b13 & 0x0f;
      const lowerSamples = view.getUint32(pos + 14, false);
      const totalSamples = upperSamples * 4294967296 + lowerSamples;

      if (sampleRate > 0) {
        const khz = Number((sampleRate / 1000).toFixed(1));
        result.specLabel = `FLAC · ${bitsPerSample}-bit · ${khz} kHz`;
        if (totalSamples > 0) {
          result.durationSec = totalSamples / sampleRate;
        }
      }
    } else if (blockType === 4) {
      // VORBIS_COMMENT (little-endian lengths)
      let cPos = pos;
      if (cPos + 4 <= pos + blockLen) {
        const vendorLen = view.getUint32(cPos, true);
        cPos += 4 + vendorLen;
        if (cPos + 4 <= pos + blockLen) {
          const commentCount = view.getUint32(cPos, true);
          cPos += 4;
          for (let i = 0; i < commentCount && cPos + 4 <= pos + blockLen; i++) {
            const strLen = view.getUint32(cPos, true);
            cPos += 4;
            if (cPos + strLen > pos + blockLen) {
              break;
            }
            const rawComment = decodeStringBytes(bytes.subarray(cPos, cPos + strLen), 'utf-8');
            cPos += strLen;
            const eqIdx = rawComment.indexOf('=');
            if (eqIdx > 0) {
              const key = rawComment.slice(0, eqIdx).trim().toUpperCase();
              const val = rawComment.slice(eqIdx + 1).trim();
              if (key === 'TITLE' && val) result.title = val;
              else if (key === 'ARTIST' && val) result.artist = val;
              else if (key === 'ALBUM' && val) result.album = val;
              else if (key === 'TRACKNUMBER' && val) {
                const n = Number.parseInt(val.split('/')[0] ?? '', 10);
                if (Number.isFinite(n)) result.trackNumber = n;
              }
            }
          }
        }
      }
    } else if (blockType === 6 && !result.coverUrl) {
      // PICTURE block (big-endian lengths)
      let pPos = pos + 4; // skip picture type
      if (pPos + 4 <= pos + blockLen) {
        const mimeLen = view.getUint32(pPos, false);
        pPos += 4;
        if (pPos + mimeLen + 4 <= pos + blockLen) {
          const mime =
            decodeStringBytes(bytes.subarray(pPos, pPos + mimeLen), 'latin1') || 'image/jpeg';
          pPos += mimeLen;
          const descLen = view.getUint32(pPos, false);
          pPos += 4 + descLen + 16; // skip description + width/height/depth/colors
          if (pPos + 4 <= pos + blockLen) {
            const dataLen = view.getUint32(pPos, false);
            pPos += 4;
            if (dataLen > 32 && pPos + dataLen <= pos + blockLen) {
              const picBytes = bytes.slice(pPos, pPos + dataLen);
              result.coverUrl = URL.createObjectURL(new Blob([picBytes], { type: mime }));
            }
          }
        }
      }
    }

    pos += blockLen;
  }

  return result;
}

function parseWavBuffer(buffer: ArrayBuffer, totalFileSize: number): ParsedAudioMetadata {
  const result: ParsedAudioMetadata = {};
  if (buffer.byteLength < 44) {
    return result;
  }
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const riff = decodeStringBytes(bytes.subarray(0, 4), 'latin1');
  const wave = decodeStringBytes(bytes.subarray(8, 12), 'latin1');
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    return result;
  }

  let pos = 12;
  let byteRate = 0;

  while (pos + 8 <= buffer.byteLength) {
    const chunkId = decodeStringBytes(bytes.subarray(pos, pos + 4), 'latin1');
    const chunkSize = view.getUint32(pos + 4, true);
    pos += 8;

    if (chunkId === 'fmt ' && pos + 16 <= buffer.byteLength) {
      const sampleRate = view.getUint32(pos + 4, true);
      byteRate = view.getUint32(pos + 8, true);
      const bitsPerSample = view.getUint16(pos + 14, true);
      if (sampleRate > 0) {
        const khz = Number((sampleRate / 1000).toFixed(1));
        result.specLabel = `WAV · ${bitsPerSample || 16}-bit · ${khz} kHz`;
      }
    } else if (chunkId === 'data') {
      const actualDataBytes = chunkSize > 0 ? chunkSize : Math.max(0, totalFileSize - pos);
      if (byteRate > 0 && actualDataBytes > 0) {
        result.durationSec = actualDataBytes / byteRate;
      }
    } else if (chunkId === 'LIST' && pos + 4 <= buffer.byteLength) {
      const listType = decodeStringBytes(bytes.subarray(pos, pos + 4), 'latin1');
      if (listType === 'INFO') {
        let iPos = pos + 4;
        const listEnd = Math.min(buffer.byteLength, pos + chunkSize);
        while (iPos + 8 <= listEnd) {
          const infoId = decodeStringBytes(bytes.subarray(iPos, iPos + 4), 'latin1');
          const infoLen = view.getUint32(iPos + 4, true);
          iPos += 8;
          if (iPos + infoLen > listEnd) {
            break;
          }
          const val = decodeStringBytes(bytes.subarray(iPos, iPos + infoLen), 'utf-8');
          if (infoId === 'INAM' && val) result.title = val;
          else if (infoId === 'IART' && val) result.artist = val;
          else if (infoId === 'IPRD' && val) result.album = val;
          iPos += infoLen + (infoLen % 2);
        }
      }
    } else if ((chunkId === 'id3 ' || chunkId === 'ID3 ') && pos + 10 <= buffer.byteLength) {
      const id3Meta = parseId3v2Buffer(buffer, pos);
      result.title = id3Meta.title ?? result.title;
      result.artist = id3Meta.artist ?? result.artist;
      result.album = id3Meta.album ?? result.album;
      result.coverUrl = id3Meta.coverUrl ?? result.coverUrl;
    }

    pos += chunkSize + (chunkSize % 2);
  }

  return result;
}

function detectFormat(filename: string): AudioFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.flac')) return 'FLAC';
  if (lower.endsWith('.wav')) return 'WAV';
  return 'MP3';
}

function probeAudioElementDuration(objectUrl: string): Promise<number> {
  return new Promise((resolve) => {
    const probe = new Audio();
    probe.preload = 'metadata';
    let settled = false;

    const finish = (dur: number): void => {
      if (settled) return;
      settled = true;
      probe.removeAttribute('src');
      probe.load();
      resolve(dur);
    };

    const timer = window.setTimeout(() => finish(0), 2400);
    probe.addEventListener(
      'loadedmetadata',
      () => {
        window.clearTimeout(timer);
        finish(Number.isFinite(probe.duration) ? probe.duration : 0);
      },
      { once: true }
    );
    probe.addEventListener(
      'error',
      () => {
        window.clearTimeout(timer);
        finish(0);
      },
      { once: true }
    );
    probe.src = objectUrl;
  });
}

export async function parseLocalAudioFile(
  entry: IngestedFileEntry,
  sequenceIndex: number
): Promise<Track> {
  const { file, folderHint } = entry;
  const format = detectFormat(file.name);

  // Read up to 4 MB header slice for tags + embedded album art without buffering huge PCM bodies
  const initialSliceSize = Math.min(file.size, 4 * 1024 * 1024);
  let headerBuffer = await file.slice(0, initialSliceSize).arrayBuffer();

  let parsed: ParsedAudioMetadata = {};
  if (format === 'FLAC') {
    parsed = parseFlacBuffer(headerBuffer);
  } else if (format === 'WAV') {
    parsed = parseWavBuffer(headerBuffer, file.size);
  } else {
    // Check if ID3v2 tag exceeds 4 MB (e.g. high-res embedded cover art)
    if (headerBuffer.byteLength >= 10) {
      const view = new DataView(headerBuffer);
      const isId3 =
        view.getUint8(0) === 0x49 && view.getUint8(1) === 0x44 && view.getUint8(2) === 0x33;
      if (isId3) {
        const needed = 10 + readSynchsafeInt(view, 6);
        if (needed > initialSliceSize && needed <= Math.min(file.size, 16 * 1024 * 1024)) {
          headerBuffer = await file.slice(0, needed).arrayBuffer();
        }
      }
    }
    parsed = parseId3v2Buffer(headerBuffer);
  }

  const objectUrl = URL.createObjectURL(file);
  let duration = parsed.durationSec ?? 0;
  if (duration <= 0) {
    duration = await probeAudioElementDuration(objectUrl);
  }

  const cleaned = cleanTrackMetadata({
    rawTitle: parsed.title,
    rawArtist: parsed.artist,
    rawAlbum: parsed.album,
    filename: file.name,
    folderHint,
    trackNumber: parsed.trackNumber,
  });
  const title = cleaned.title;
  const artist = cleaned.artist;
  const album = cleaned.album;
  const trackNumber = cleaned.trackNumber;
  const fingerprint = buildTrackFingerprint(file.name, file.size);

  let specLabel = parsed.specLabel;
  if (!specLabel) {
    if (format === 'MP3' && duration > 0) {
      const kbps = Math.min(320, Math.max(96, Math.round((file.size * 8) / duration / 1000)));
      specLabel = `MP3 · ${kbps} kbps`;
    } else {
      specLabel = format;
    }
  }

  const hasEmbeddedCover = Boolean(parsed.coverUrl);
  const coverUrl = parsed.coverUrl
    ? await cropBakedLetterboxUrl(parsed.coverUrl)
    : createMinimalSleeveDataUrl(title, artist, album);

  return {
    id: `local-${Date.now()}-${sequenceIndex}-${Math.random().toString(36).slice(2, 7)}`,
    fingerprint,
    originalFilename: file.name,
    title,
    artist,
    album,
    duration,
    src: objectUrl,
    format,
    specLabel,
    coverUrl,
    hasEmbeddedCover,
    trackNumber,
    fileSize: file.size,
    isDemo: false,
    waveformPeaks: createDeterministicPeaks(`${file.name}|${file.size}|${title}`, 68),
  };
}
