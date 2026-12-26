/**
 * Minimalist geometric album & playlist artwork generator for VOX.
 * Produces crisp Swiss / Bauhaus vinyl sleeve compositions across 6 distinct
 * muted editorial palettes so every release is visually recognizable at a glance.
 */

interface SleevePalette {
  readonly bg: string;
  readonly shapeA: string;
  readonly shapeB: string;
  readonly ink: string;
  readonly muted: string;
}

const PALETTES: readonly SleevePalette[] = [
  // 0: Vermilion & Warm Bone
  { bg: '#1D1C1A', shapeA: '#D94326', shapeB: '#E9E4D8', ink: '#F4F1EA', muted: '#9A958B' },
  // 1: Slate Blue & Chalk
  { bg: '#1E2A38', shapeA: '#5A7D9A', shapeB: '#D8DEE6', ink: '#EFF2F6', muted: '#95A5B5' },
  // 2: Olive Sage & Stone
  { bg: '#252B24', shapeA: '#7A8E6B', shapeB: '#E2DFD3', ink: '#F0EFE9', muted: '#9FA899' },
  // 3: Warm Ochre & Charcoal
  { bg: '#27211A', shapeA: '#C99245', shapeB: '#ECE5D8', ink: '#F5EFE4', muted: '#A89B87' },
  // 4: Burgundy & Sand
  { bg: '#2B1B1F', shapeA: '#A84A58', shapeB: '#E8DDD8', ink: '#F4ECE9', muted: '#AC9397' },
  // 5: Paper & Graphite (Light Sleeve)
  { bg: '#E9E6DE', shapeA: '#1F1E1C', shapeB: '#B85A3A', ink: '#181715', muted: '#6C6961' },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function createMinimalSleeveDataUrl(
  title: string,
  artist: string,
  album: string,
  motifIndex?: number
): string {
  const seed = hashString(`${title}|${artist}|${album}`);
  const paletteIdx = motifIndex !== undefined ? Math.abs(motifIndex) % PALETTES.length : seed % PALETTES.length;
  const motif = motifIndex !== undefined ? Math.abs(motifIndex) % 6 : (seed >> 3) % 6;
  const pal = PALETTES[paletteIdx] ?? PALETTES[0]!;

  const catalogNo = String((seed % 99) + 1).padStart(2, '0');
  const safeLabel = escapeXml(
    (album || title).length > 22 ? `${(album || title).slice(0, 20)}…` : album || title
  );

  let geometry = '';
  if (motif === 0) {
    // Split architectural circle
    geometry = `
      <rect x="36" y="36" width="164" height="288" fill="${pal.shapeA}" />
      <circle cx="200" cy="180" r="96" fill="${pal.shapeB}" />
      <circle cx="200" cy="180" r="32" fill="${pal.bg}" />
    `;
  } else if (motif === 1) {
    // Precision diagonal half + dot
    geometry = `
      <polygon points="36,324 364,324 364,72" fill="${pal.shapeA}" />
      <circle cx="132" cy="140" r="64" fill="${pal.shapeB}" />
      <line x1="36" y1="36" x2="364" y2="36" stroke="${pal.ink}" stroke-opacity="0.2" stroke-width="1.5" />
    `;
  } else if (motif === 2) {
    // Stacked Bauhaus acoustic bars
    geometry = `
      <rect x="44" y="64" width="312" height="44" rx="22" fill="${pal.shapeA}" />
      <rect x="44" y="128" width="236" height="44" rx="22" fill="${pal.shapeB}" />
      <rect x="44" y="192" width="160" height="44" rx="22" fill="${pal.shapeA}" fill-opacity="0.65" />
      <circle cx="316" cy="214" r="22" fill="${pal.shapeB}" />
    `;
  } else if (motif === 3) {
    // Concentric Swiss rings
    geometry = `
      <circle cx="200" cy="176" r="118" fill="none" stroke="${pal.shapeB}" stroke-opacity="0.24" stroke-width="2" />
      <circle cx="200" cy="176" r="84" fill="${pal.shapeA}" />
      <path d="M 200 92 A 84 84 0 0 1 284 176 L 200 176 Z" fill="${pal.shapeB}" />
      <circle cx="200" cy="176" r="18" fill="${pal.bg}" />
    `;
  } else if (motif === 4) {
    // Dual overlapping monoliths
    geometry = `
      <rect x="52" y="56" width="176" height="232" fill="${pal.shapeA}" />
      <rect x="172" y="96" width="176" height="224" fill="${pal.shapeB}" fill-opacity="0.9" />
      <rect x="172" y="96" width="56" height="192" fill="${pal.bg}" />
    `;
  } else {
    // Minimalist grid & focal arc
    geometry = `
      <path d="M 48 292 A 152 152 0 0 1 352 292 Z" fill="${pal.shapeA}" />
      <circle cx="296" cy="108" r="34" fill="${pal.shapeB}" />
      <line x1="48" y1="292" x2="352" y2="292" stroke="${pal.ink}" stroke-opacity="0.28" stroke-width="2" />
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
    <rect width="400" height="400" fill="${pal.bg}" />
    ${geometry}
    <text x="36" y="366" fill="${pal.muted}" font-family="ui-monospace, SFMono-Regular, Consolas, monospace" font-size="13" letter-spacing="0.6">VOX · ${catalogNo}</text>
    <text x="364" y="366" text-anchor="end" fill="${pal.ink}" fill-opacity="0.72" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13" font-weight="500">${safeLabel}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function createDeterministicPeaks(seedInput: string, count = 64): number[] {
  let seed = hashString(seedInput) || 123456789;
  const peaks: number[] = [];
  for (let i = 0; i < count; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const rand = (seed >>> 0) / 4294967295;
    const pos = i / Math.max(1, count - 1);
    const arch = Math.sin(pos * Math.PI);
    const phrase = 0.72 + 0.28 * Math.sin(pos * Math.PI * 5.5);
    const val = Math.min(1, Math.max(0.14, (0.22 + 0.78 * arch * phrase) * (0.48 + 0.52 * rand)));
    peaks.push(Number(val.toFixed(3)));
  }
  return peaks;
}
