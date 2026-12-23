/**
 * Detects and crops baked-in letterbox (top/bottom) or pillarbox (left/right)
 * solid monochrome bars commonly embedded in YouTube-sourced MP3 cover art
 * (e.g. 480x360 hqdefault thumbnails with 45px dark bars top & bottom)
 * so cover images fill both square sleeves and circular frames edge-to-edge.
 */

function isUniformBarLine(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  isHorizontal: boolean,
  index: number
): boolean {
  const length = isHorizontal ? width : height;
  const step = Math.max(1, Math.floor(length / 48));

  let firstR = 0;
  let firstG = 0;
  let firstB = 0;
  let initialized = false;
  let maxDeviation = 0;
  let lumaSum = 0;
  let samples = 0;

  for (let i = 0; i < length; i += step) {
    const x = isHorizontal ? i : index;
    const y = isHorizontal ? index : i;
    const offset = (y * width + x) * 4;
    const r = data[offset] ?? 0;
    const g = data[offset + 1] ?? 0;
    const b = data[offset + 2] ?? 0;

    if (!initialized) {
      firstR = r;
      firstG = g;
      firstB = b;
      initialized = true;
    } else {
      const dev =
        Math.abs(r - firstR) + Math.abs(g - firstG) + Math.abs(b - firstB);
      if (dev > maxDeviation) maxDeviation = dev;
    }

    // Also ensure the bar itself is neutral/low-saturation (black, charcoal, grey, white)
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma > 26) {
      return false;
    }

    lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
    samples += 1;
  }

  if (samples === 0) return false;
  const avgLuma = lumaSum / samples;

  // Treat as baked letterbox bar if pixels along the line are very uniform
  // AND predominantly dark (<= 55) or pure flat border (deviation <= 18)
  return maxDeviation <= 32 && (avgLuma <= 56 || maxDeviation <= 14);
}

export async function cropBakedLetterboxUrl(objectUrl: string): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return objectUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.decoding = 'async';

    img.onerror = () => resolve(objectUrl);

    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (w < 64 || h < 64) {
          resolve(objectUrl);
          return;
        }

        // Downscale analysis canvas for < 2ms scan
        const maxScan = 240;
        const scale = Math.min(1, maxScan / Math.max(w, h));
        const sw = Math.max(16, Math.round(w * scale));
        const sh = Math.max(16, Math.round(h * scale));

        const scanCanvas = document.createElement('canvas');
        scanCanvas.width = sw;
        scanCanvas.height = sh;
        const sctx = scanCanvas.getContext('2d', { willReadFrequently: true });
        if (!sctx) {
          resolve(objectUrl);
          return;
        }

        sctx.drawImage(img, 0, 0, sw, sh);
        const { data } = sctx.getImageData(0, 0, sw, sh);

        const maxCropY = Math.floor(sh * 0.28);
        const maxCropX = Math.floor(sw * 0.28);

        let top = 0;
        while (top < maxCropY && isUniformBarLine(data, sw, sh, true, top)) {
          top += 1;
        }

        let bottom = 0;
        while (bottom < maxCropY && isUniformBarLine(data, sw, sh, true, sh - 1 - bottom)) {
          bottom += 1;
        }

        let left = 0;
        while (left < maxCropX && isUniformBarLine(data, sw, sh, false, left)) {
          left += 1;
        }

        let right = 0;
        while (right < maxCropX && isUniformBarLine(data, sw, sh, false, sw - 1 - right)) {
          right += 1;
        }

        const hasTopBottomBars = top >= sh * 0.05 && bottom >= sh * 0.05;
        const hasLeftRightBars = left >= sw * 0.05 && right >= sw * 0.05;

        if (!hasTopBottomBars && !hasLeftRightBars) {
          resolve(objectUrl);
          return;
        }

        // Convert scan coordinates back to original image pixels with a tiny 2px safety shave
        const cropTop = hasTopBottomBars ? Math.min(Math.floor(h * 0.3), Math.ceil(top / scale) + 2) : 0;
        const cropBottom = hasTopBottomBars ? Math.min(Math.floor(h * 0.3), Math.ceil(bottom / scale) + 2) : 0;
        const cropLeft = hasLeftRightBars ? Math.min(Math.floor(w * 0.3), Math.ceil(left / scale) + 2) : 0;
        const cropRight = hasLeftRightBars ? Math.min(Math.floor(w * 0.3), Math.ceil(right / scale) + 2) : 0;

        const outW = w - cropLeft - cropRight;
        const outH = h - cropTop - cropBottom;
        if (outW < 48 || outH < 48) {
          resolve(objectUrl);
          return;
        }

        const outCanvas = document.createElement('canvas');
        outCanvas.width = outW;
        outCanvas.height = outH;
        const octx = outCanvas.getContext('2d');
        if (!octx) {
          resolve(objectUrl);
          return;
        }

        octx.drawImage(img, cropLeft, cropTop, outW, outH, 0, 0, outW, outH);
        outCanvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(objectUrl);
              return;
            }
            URL.revokeObjectURL(objectUrl);
            resolve(URL.createObjectURL(blob));
          },
          'image/jpeg',
          0.92
        );
      } catch {
        resolve(objectUrl);
      }
    };

    img.src = objectUrl;
  });
}

/**
 * Center-crops and resizes any imported image File (portrait, landscape, or 4K)
 * into a crisp 1:1 square JPEG Data URL so custom playlist covers always fill
 * their frames edge-to-edge and store compactly offline.
 */
export async function fitImageFileToSquareDataUrl(file: File, targetSize = 512): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onerror = () => reject(new Error('Failed to decode selected image'));
      img.onload = () => {
        try {
          const w = img.naturalWidth;
          const h = img.naturalHeight;
          const side = Math.min(w, h);
          const sx = Math.round((w - side) / 2);
          const sy = Math.round((h - side) / 2);

          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);
          resolve(canvas.toDataURL('image/jpeg', 0.88));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Image processing error'));
        }
      };
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Converts a Blob or Object URL into a persistent Data URL (capped to 512px square)
 * so album art can be stored cleanly in IndexedDB across offline restarts.
 */
export async function urlToCompactCoverDataUrl(url: string, maxSize = 480): Promise<string | null> {
  if (url.startsWith('data:')) return url;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;

  return new Promise<string | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (w <= 0 || h <= 0) {
          resolve(null);
          return;
        }
        const scale = Math.min(1, maxSize / Math.max(w, h));
        const outW = Math.max(32, Math.round(w * scale));
        const outH = Math.max(32, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      } catch {
        resolve(null);
      }
    };
    img.src = url;
  });
}
