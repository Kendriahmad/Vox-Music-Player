import type { ThemeMode } from '../types/player';

export interface ThemeMeta {
  readonly id: ThemeMode;
  readonly label: string;
  readonly scheme: 'light' | 'dark';
  readonly bgPage: string;
  readonly bgCard: string;
  readonly bgSubtle: string;
  readonly ink: string;
  readonly inkRgb: string;
  readonly accent: string;
  readonly accentRgb: string;
  readonly warm: string;
  readonly sfx: {
    readonly f0: number;
    readonly f1: number;
    readonly chime: number;
  };
  readonly inkColors: {
    readonly primary: string;
    readonly edge: string;
    readonly droplet: string;
  };
}

export const THEME_LIST: readonly ThemeMeta[] = [
  // Existing 4
  {
    id: 'light',
    label: 'Warm light',
    scheme: 'light',
    bgPage: '#f6f5f1',
    bgCard: '#ffffff',
    bgSubtle: '#edebe4',
    ink: '#121212',
    inkRgb: '18, 18, 18',
    accent: '#d94326',
    accentRgb: '217, 67, 38',
    warm: '#cf7832',
    sfx: { f0: 320, f1: 580, chime: 880 },
    inkColors: {
      primary: 'rgba(246, 245, 241, 0.72)',
      edge: 'rgba(217, 67, 38, 0.52)',
      droplet: '#d94326',
    },
  },
  {
    id: 'matcha-paper',
    label: 'Matcha paper',
    scheme: 'light',
    bgPage: '#f2f4ee',
    bgCard: '#fcfdf9',
    bgSubtle: '#e4e9dc',
    ink: '#1d261c',
    inkRgb: '29, 38, 28',
    accent: '#3a6b4c',
    accentRgb: '58, 107, 76',
    warm: '#7fa16d',
    sfx: { f0: 300, f1: 540, chime: 784 },
    inkColors: {
      primary: 'rgba(242, 244, 238, 0.76)',
      edge: 'rgba(58, 107, 76, 0.56)',
      droplet: '#3a6b4c',
    },
  },
  {
    id: 'espresso-cream',
    label: 'Espresso cream',
    scheme: 'light',
    bgPage: '#f5efe6',
    bgCard: '#fffbf5',
    bgSubtle: '#eae0d2',
    ink: '#231a14',
    inkRgb: '35, 26, 20',
    accent: '#a84a28',
    accentRgb: '168, 74, 40',
    warm: '#c9884f',
    sfx: { f0: 270, f1: 495, chime: 740 },
    inkColors: {
      primary: 'rgba(245, 239, 230, 0.76)',
      edge: 'rgba(168, 74, 40, 0.56)',
      droplet: '#a84a28',
    },
  },
  {
    id: 'glacier-slate',
    label: 'Glacier slate',
    scheme: 'light',
    bgPage: '#eef2f6',
    bgCard: '#ffffff',
    bgSubtle: '#e1e8f0',
    ink: '#0f1b2b',
    inkRgb: '15, 27, 43',
    accent: '#0b63ce',
    accentRgb: '11, 99, 206',
    warm: '#5fa0eb',
    sfx: { f0: 340, f1: 620, chime: 932.33 },
    inkColors: {
      primary: 'rgba(238, 242, 246, 0.76)',
      edge: 'rgba(11, 99, 206, 0.56)',
      droplet: '#0b63ce',
    },
  },
  {
    id: 'rosewood-studio',
    label: 'Rosewood studio',
    scheme: 'light',
    bgPage: '#f7f1f0',
    bgCard: '#fffdfd',
    bgSubtle: '#ece0de',
    ink: '#231819',
    inkRgb: '35, 24, 25',
    accent: '#9e2b3e',
    accentRgb: '158, 43, 62',
    warm: '#c8707d',
    sfx: { f0: 290, f1: 520, chime: 830.61 },
    inkColors: {
      primary: 'rgba(247, 241, 240, 0.76)',
      edge: 'rgba(158, 43, 62, 0.56)',
      droplet: '#9e2b3e',
    },
  },
  {
    id: 'brutalist',
    label: 'Brutalist',
    scheme: 'light',
    bgPage: '#e8df38',
    bgCard: '#f8f1df',
    bgSubtle: '#72dcff',
    ink: '#000000',
    inkRgb: '0, 0, 0',
    accent: '#e62314',
    accentRgb: '230, 35, 20',
    warm: '#72dcff',
    sfx: { f0: 190, f1: 440, chime: 740 },
    inkColors: {
      primary: 'rgba(232, 223, 56, 0.78)',
      edge: 'rgba(230, 35, 20, 0.72)',
      droplet: '#000000',
    },
  },
  {
    id: 'dark',
    label: 'Matte dark',
    scheme: 'dark',
    bgPage: '#111110',
    bgCard: '#181817',
    bgSubtle: '#232321',
    ink: '#f4f1ea',
    inkRgb: '244, 241, 234',
    accent: '#e05336',
    accentRgb: '224, 83, 54',
    warm: '#f29f58',
    sfx: { f0: 210, f1: 360, chime: 523.25 },
    inkColors: {
      primary: 'rgba(17, 17, 16, 0.76)',
      edge: 'rgba(224, 83, 54, 0.56)',
      droplet: '#e05336',
    },
  },
  {
    id: 'cobalt',
    label: 'Cobalt blue',
    scheme: 'dark',
    bgPage: '#0b1526',
    bgCard: '#112038',
    bgSubtle: '#192f52',
    ink: '#edf5ff',
    inkRgb: '237, 245, 255',
    accent: '#3898ff',
    accentRgb: '56, 152, 255',
    warm: '#7cc4ff',
    sfx: { f0: 260, f1: 490, chime: 659.25 },
    inkColors: {
      primary: 'rgba(11, 21, 38, 0.78)',
      edge: 'rgba(56, 152, 255, 0.72)',
      droplet: '#3898ff',
    },
  },
  {
    id: 'forest-vinyl',
    label: 'Forest vinyl',
    scheme: 'dark',
    bgPage: '#0e1612',
    bgCard: '#15211b',
    bgSubtle: '#1d2d25',
    ink: '#eaf0ea',
    inkRgb: '234, 240, 234',
    accent: '#6fd493',
    accentRgb: '111, 212, 147',
    warm: '#9ae2b2',
    sfx: { f0: 220, f1: 392, chime: 587.33 },
    inkColors: {
      primary: 'rgba(14, 22, 18, 0.78)',
      edge: 'rgba(111, 212, 147, 0.62)',
      droplet: '#6fd493',
    },
  },
  {
    id: 'oxblood-nocturne',
    label: 'Oxblood nocturne',
    scheme: 'dark',
    bgPage: '#150e10',
    bgCard: '#1f1518',
    bgSubtle: '#2c1e22',
    ink: '#f4ecea',
    inkRgb: '244, 236, 234',
    accent: '#e25b6b',
    accentRgb: '226, 91, 107',
    warm: '#f0949e',
    sfx: { f0: 196, f1: 349.23, chime: 523.25 },
    inkColors: {
      primary: 'rgba(21, 14, 16, 0.78)',
      edge: 'rgba(226, 91, 107, 0.64)',
      droplet: '#e25b6b',
    },
  },
  {
    id: 'amber-tape',
    label: 'Amber tape',
    scheme: 'dark',
    bgPage: '#141210',
    bgCard: '#1d1a16',
    bgSubtle: '#29241e',
    ink: '#f3ece1',
    inkRgb: '243, 236, 225',
    accent: '#e89b35',
    accentRgb: '232, 155, 53',
    warm: '#f5be6d',
    sfx: { f0: 205, f1: 370, chime: 554.37 },
    inkColors: {
      primary: 'rgba(20, 18, 16, 0.78)',
      edge: 'rgba(232, 155, 53, 0.64)',
      droplet: '#e89b35',
    },
  },
  {
    id: 'graphite-lime',
    label: 'Graphite lime',
    scheme: 'dark',
    bgPage: '#131416',
    bgCard: '#1b1d20',
    bgSubtle: '#25282c',
    ink: '#eceef2',
    inkRgb: '236, 238, 242',
    accent: '#b7e43a',
    accentRgb: '183, 228, 58',
    warm: '#d4f27a',
    sfx: { f0: 245, f1: 465, chime: 698.46 },
    inkColors: {
      primary: 'rgba(19, 20, 22, 0.78)',
      edge: 'rgba(183, 228, 58, 0.66)',
      droplet: '#b7e43a',
    },
  },
];

export const THEME_META_MAP: Readonly<Record<ThemeMode, ThemeMeta>> = THEME_LIST.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ThemeMode, ThemeMeta>
);

export const THEME_CYCLE: readonly ThemeMode[] = THEME_LIST.map((t) => t.id);

export function isValidThemeMode(value: string | null): value is ThemeMode {
  if (!value) return false;
  return value in THEME_META_MAP;
}

export function isDarkTheme(theme: ThemeMode): boolean {
  return THEME_META_MAP[theme].scheme === 'dark';
}
