/**
 * Captures a frozen, non-interactive visual clone of the current app viewport
 * (including current CSS custom properties & live canvas bitmaps) right before
 * switching into special transition themes.
 */
export function captureViewportSnapshot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const rootEl = document.getElementById('root');
  if (!rootEl) return null;

  const wrapper = document.createElement('div');
  const prevTheme = document.documentElement.dataset.theme ?? 'light';
  wrapper.dataset.theme = prevTheme;
  wrapper.dataset.frozenSnapshot = 'true';
  wrapper.style.position = 'fixed';
  wrapper.style.inset = '0';
  wrapper.style.width = '100vw';
  wrapper.style.height = '100vh';
  wrapper.style.overflow = 'hidden';
  wrapper.style.pointerEvents = 'none';
  wrapper.style.contain = 'strict';

  const rootStyle = window.getComputedStyle(document.documentElement);
  const tokenKeys: readonly string[] = [
    '--bg-page',
    '--bg-card',
    '--bg-subtle',
    '--bg-row-hover',
    '--hairline',
    '--hairline-strong',
    '--ink',
    '--ink-secondary',
    '--ink-muted',
    '--accent',
    '--btn-play-bg',
    '--btn-play-ink',
    '--card-shadow',
    '--popover-shadow',
    '--vox-focus',
    '--vox-slider-track',
    '--vox-slider-fill',
    '--vox-slider-thumb',
    '--lyrics-text',
    '--lyrics-muted',
    '--lyrics-accent',
    '--lyrics-hover',
  ];
  for (const key of tokenKeys) {
    const val = rootStyle.getPropertyValue(key);
    if (val) wrapper.style.setProperty(key, val);
  }

  const clone = rootEl.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));

  const srcCanvases = rootEl.querySelectorAll('canvas');
  const dstCanvases = clone.querySelectorAll('canvas');
  srcCanvases.forEach((srcCanvas, idx) => {
    const dstCanvas = dstCanvases[idx];
    if (!dstCanvas || srcCanvas.width <= 0 || srcCanvas.height <= 0) return;
    dstCanvas.width = srcCanvas.width;
    dstCanvas.height = srcCanvas.height;
    const dstCtx = dstCanvas.getContext('2d');
    if (dstCtx) {
      try {
        dstCtx.drawImage(srcCanvas, 0, 0);
      } catch {
        // Ignore tainted canvas
      }
    }
  });

  wrapper.appendChild(clone);
  return wrapper;
}
