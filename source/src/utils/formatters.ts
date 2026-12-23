export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const totalSec = Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTrackIndex(indexZeroBased: number): string {
  return String(indexZeroBased + 1).padStart(2, '0');
}

export function syncRangeInputCssVars(el: HTMLInputElement | null, min: number, max: number, value: number): void {
  if (!el) {
    return;
  }
  el.style.setProperty('--attr-min', String(min));
  el.style.setProperty('--attr-max', String(max > min ? max : min + 1));
  el.style.setProperty('--control-value', String(value));
}
