import React, { useEffect, useRef } from 'react';

interface PixelAquariumCanvasProps {
  readonly mode: 'observatory' | 'focus';
  readonly isPlaying: boolean;
  readonly className?: string;
}

type PixelPalette = Readonly<Record<string, string>>;

interface FishSpecies {
  readonly speed: readonly [number, number];
  readonly depth: 'far' | 'mid' | 'near';
  readonly palette: PixelPalette;
  readonly frames: readonly [readonly string[], readonly string[]];
}

interface FishInstance {
  readonly spec: FishSpecies;
  x: number;
  y: number;
  dir: 1 | -1;
  readonly baseSpeed: number;
  readonly bobPhase: number;
  readonly bobAmp: number;
  animPhase: number;
  readonly orbitAngleOffset: number;
  readonly orbitRadius: number;
  readonly orbitSpeed: number;
}

interface BubbleParticle {
  x: number;
  y: number;
  readonly vy: number;
  readonly size: 1 | 2;
  readonly wobble: number;
}

interface FoodFlake {
  x: number;
  y: number;
  readonly vy: number;
  readonly color: string;
}

interface SparkleMote {
  x: number;
  y: number;
  vy: number;
  life: number;
  readonly color: string;
}

interface PlanktonMote {
  x: number;
  y: number;
  readonly vx: number;
  readonly vy: number;
  readonly phase: number;
  readonly bright: boolean;
}

interface ClarinetNote {
  x: number;
  y: number;
  readonly vy: number;
  life: number;
  readonly phase: number;
}

interface KelpStalk {
  readonly x: number;
  readonly baseY: number;
  readonly height: number;
  readonly phase: number;
  readonly colorA: string;
  readonly colorB: string;
  readonly backLayer: boolean;
}

interface SeagrassTuft {
  readonly x: number;
  readonly y: number;
  readonly h: number;
  readonly phase: number;
  readonly color: string;
}

interface CoralDecor {
  readonly type: 'stag' | 'anemone' | 'brain' | 'fan' | 'tube';
  readonly x: number;
  readonly y: number;
  readonly c1: string;
  readonly c2: string;
  readonly c3?: string;
  readonly h: number;
}

interface ReefRock {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tone: 'back' | 'mid';
}

interface BoxBounds {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface DiverWaypoint {
  readonly x: number;
  readonly y: number;
}

// =========================================================================
// 10 COLORFUL PIXEL TROPICAL FISH SPECIES (2-FRAME ANIMATED TAIL)
// =========================================================================
const FISH_SPECIES: readonly FishSpecies[] = [
  {
    speed: [11, 18],
    depth: 'mid',
    palette: { o: '#ff6e26', O: '#d9480f', w: '#f5fbff', k: '#111827' },
    frames: [
      [
        '....kkkkk....',
        '..kkoowookk..',
        '.koowwoowook.',
        'kkoowkoowowkk',
        'koowwkoowook.',
        '.kOowwoowOO..',
        '...kOOOOkk...',
      ],
      [
        '....kkkkk....',
        '..kkoowookk..',
        '.koowwoowook.',
        'kkoowkoowookk',
        'koowwkoowowk.',
        '.kOowwoowOO..',
        '...kOOOOkk...',
      ],
    ],
  },
  {
    speed: [13, 21],
    depth: 'mid',
    palette: { b: '#1e82ff', B: '#0d47a1', k: '#091426', y: '#ffe140', Y: '#e6b800', w: '#d8f3ff' },
    frames: [
      [
        '....kkkkkk....',
        '..kkbbkkbbkk..',
        '.kbbkkbbkkbbk.',
        'ybkbkkbbkbwbk.',
        'yybbbbbbbbbbk.',
        'yYBBBBBBBBBk..',
        '...kkBBBBkk...',
      ],
      [
        '....kkkkkk....',
        '..kkbbkkbbkk..',
        'ykbbkkbbkkbbk.',
        'yykbkkbbkbwbk.',
        'yYbbbbbbbbbbk.',
        '.kBBBBBBBBBk..',
        '...kkBBBBkk...',
      ],
    ],
  },
  {
    speed: [11, 18],
    depth: 'near',
    palette: { y: '#ffe042', Y: '#e8a615', l: '#fff6a6', k: '#141d2e', w: '#ffffff' },
    frames: [
      [
        '....kkkk....',
        '...kyllkk...',
        '..kyyyyykk..',
        '.kyyyyyywyk.',
        'kyyyyyyykyk.',
        'kYyyyyyyyyk.',
        '.kYYYYYYkk..',
        '...kkkkk....',
      ],
      [
        '....kkkk....',
        '...kyllkk...',
        '..kyyyyykk..',
        'kyyyyyyywyk.',
        'kyyyyyyykyk.',
        '.kYyyyyyyyk.',
        '..kYYYYYkk..',
        '...kkkkk....',
      ],
    ],
  },
  {
    speed: [9, 14],
    depth: 'near',
    palette: { w: '#f4fbff', k: '#101828', y: '#ffcf33', s: '#b9d6eb' },
    frames: [
      [
        '.....ww......',
        '....kww......',
        '...kwwwk.....',
        '..kwwkkwk....',
        '.kwyykkwwk...',
        'kwwyykkwwyk..',
        '.kssykkwwk...',
        '..ksskkwk....',
        '...kkkkk.....',
      ],
      [
        '......ww.....',
        '....kww......',
        '...kwwwk.....',
        '..kwwkkwk....',
        'kkwyykkwwk...',
        '.kwyykkwwyk..',
        '.kssykkwwk...',
        '..ksskkwk....',
        '...kkkkk.....',
      ],
    ],
  },
  {
    speed: [14, 21],
    depth: 'mid',
    palette: { p: '#c73dff', P: '#7f1bb8', y: '#ffd43b', Y: '#f08c00', k: '#121829', w: '#f5f0ff' },
    frames: [
      ['...kkkkkkk..', '.kkyypppppk.', 'kyyyppppwpk.', 'kYYyppppkpk.', '.kkYPPPPPkk.'],
      ['...kkkkkkk..', 'kkyyypppppk.', '.kyyppppwpk.', 'kYYyppppkpk.', '.kkYPPPPPkk.'],
    ],
  },
  {
    speed: [11, 17],
    depth: 'mid',
    palette: { r: '#ff492e', R: '#b81d18', o: '#ff9633', k: '#111624', b: '#38c8ff', w: '#ffe8d6' },
    frames: [
      ['...kkkkkk...', '.kbrokrork..', 'kbrorkroowk.', 'kbRorkrorkk.', '.kbRRkRRkk..', '...kkkkkk...'],
      ['...kkkkkk...', 'kbrookrork..', '.brorkroowk.', 'kbRorkrorkk.', '.kbRRkRRkk..', '...kkkkkk...'],
    ],
  },
  {
    speed: [10, 15],
    depth: 'far',
    palette: { w: '#eef8ff', y: '#ffd84d', Y: '#e5a01d', k: '#0e1726', c: '#ff7b8a' },
    frames: [
      [
        '...kkkkk....',
        '..kywwwkk...',
        '.kykwwwkyk..',
        'kyykwwwkwyk.',
        'kYYwwwwwkyk.',
        '.kYccccYkk..',
        '...kkkkk....',
      ],
      [
        '...kkkkk....',
        '..kywwwkk...',
        'kyykwwwkyk..',
        '.kykwwwkwyk.',
        'kYYwwwwwkyk.',
        '.kYccccYkk..',
        '...kkkkk....',
      ],
    ],
  },
  {
    speed: [8, 12],
    depth: 'near',
    palette: { t: '#2ae4d2', T: '#119da4', p: '#ff6d9a', k: '#0d1a2c', w: '#e6fffe' },
    frames: [
      [
        '...kkkkk....',
        '..kttpttk...',
        '.ktpttpttk..',
        'ktptttptwtk.',
        'kTptttptktk.',
        '.kTpttptTk..',
        '..kTTTTTk...',
        '...kkkkk....',
      ],
      [
        '...kkkkk....',
        '..kttpttk...',
        'kttpttpttk..',
        '.tptttptwtk.',
        'kTptttptktk.',
        '.kTpttptTk..',
        '..kTTTTTk...',
        '...kkkkk....',
      ],
    ],
  },
  {
    speed: [7, 11],
    depth: 'near',
    palette: { y: '#f5cf6b', Y: '#c79234', b: '#fff4cf', s: '#7d551e', k: '#131b2b', w: '#ffffff' },
    frames: [
      [
        '...kkkkk....',
        '..kyysyyk...',
        '.kyyysyywk..',
        'kyysyyykwyk.',
        'kYbbbbbbbyk.',
        '.kYbbbbYkk..',
        '...kkkkk....',
      ],
      [
        '...kkkkk....',
        '..kyysyyk...',
        'kyyyysyywk..',
        '.kysyyykwyk.',
        'kYbbbbbbbyk.',
        '.kYbbbbYkk..',
        '...kkkkk....',
      ],
    ],
  },
  {
    speed: [18, 25],
    depth: 'far',
    palette: { c: '#40f8ff', r: '#ff2e55', s: '#c7e9ff', k: '#09172b' },
    frames: [
      ['.cccccc.', 'rrccccsk', '.rrsss..'],
      ['rcccccc.', '.rccccsk', '.rrsss..'],
    ],
  },
];

// =========================================================================
// BIKINI BOTTOM EASTER EGG HOUSES (CRISP FINE PIXELS)
// =========================================================================
const PATRICK_ROCK_PAL: PixelPalette = {
  k: '#1c0f0c',
  d: '#4d271c',
  m: '#733f2d',
  l: '#995b44',
  y: '#f5cf52',
  Y: '#b8891e',
};
const PATRICK_ROCK_MAP: readonly string[] = [
  '........y.........',
  '......yyYy........',
  '........y.........',
  '......kkkkkk......',
  '....kkmmlmmmk.....',
  '...kmmllmmmmmk....',
  '..kmllmmmmmmddk...',
  '.kmmmmmmmmmddddk..',
  '.kmmmmmmmmdddddk..',
  'kmmmddddddddddddk.',
  'kdddddddddddddddk.',
  'kkkkkkkkkkkkkkkkkk',
];

const SQUIDWARD_MOAI_PAL: PixelPalette = {
  k: '#0b1826',
  s: '#3e6485',
  S: '#253f59',
  h: '#608fb8',
  g: '#38e8ff',
  G: '#c2fbff',
  w: '#75492b',
  W: '#4a2b17',
  y: '#ffd166',
};
const SQUIDWARD_MOAI_MAP: readonly string[] = [
  '....kkkkkkkk....',
  '...khhssssssk...',
  '..khhssssssssk..',
  '..khhssssssSSk..',
  '..khhssssssssk..',
  '.khhhhhhhhhhSSk.',
  '.kSSSSSSSSSSSSk.',
  'kksgGksSSksgGskk',
  'kksgGksSSksgGskk',
  'kkssssshssSSSSkk',
  'kkssssshssSSSSkk',
  '.kssssshssSSSSk.',
  '.ksssshhssSSSSk.',
  '.ksssshhssSSSSk.',
  '.ksssShhSSssssk.',
  '.kssssSSSSssssk.',
  '.ksssssSSssssSk.',
  '.kssswwwwwwssSk.',
  '.ksswwWWWWwwsSk.',
  '.ksswwWyyWwwsSk.',
  '.ksswwWWWWwwsSk.',
  '.ksswwWWWWwwsSk.',
  '.ksswwWWWWwwsSk.',
  'kkSSwwWWWWwwSSkk',
  'kkkkkkkkkkkkkkkk',
];

const SPONGEBOB_PINEAPPLE_PAL: PixelPalette = {
  k: '#14171f',
  g: '#2cc95a',
  G: '#17823a',
  l: '#72f592',
  o: '#f59e24',
  O: '#c96f10',
  y: '#ffc94a',
  b: '#4c99cc',
  B: '#2a5d82',
  w: '#fff2a6',
  m: '#95b0c7',
  M: '#546b80',
};
const SPONGEBOB_PINEAPPLE_MAP: readonly string[] = [
  '.........ll...........',
  '......l..gl..l........',
  '....llg.kglk.gll......',
  '....kglkgllgklgk......',
  '..llkgGggllggGgkll....',
  '...kggGggggggGggk.....',
  '....kGGGggggGGGk......',
  '.....kkGGGGGGkk..mmk..',
  '....kkooyyooyykk.mMk..',
  '...koyOoyyoOoyykmMk...',
  '..koyyOoyyoOoyyymMk...',
  '..koOoyybbbyyOoyyk....',
  '.koyyoOobwboOoyyok....',
  '.koOoyyobBboOoyyOk....',
  '.koyyoOoyyyoOoyyok....',
  '.koOoyyoOoyybbbyOk....',
  '.koyyoOoyyobwboOok....',
  '.koOoyyoOoybBboOOk....',
  '.koyyoOommmmOoyyOk....',
  '.koOoyymMwwMmOoyOk....',
  '..koyyOmMwwMmOoyk.....',
  '..koOoymMwwMmOoyk.....',
  '..koyyOmMwwMmOOyk.....',
  '...koOOmMwwMmOOk......',
  '...kOOOmMwwMmOOk......',
  '....kOOmMwwMmOk.......',
  '....kkkmMwwMmkk.......',
  '.....kkkkkkkkkk.......',
];

// =========================================================================
// CLEANLY SIZED AQUARIUM ORNAMENTS (ANCHOR, AMPHORA, PEARL CLAM)
// =========================================================================
const ANCHOR_PAL: PixelPalette = {
  k: '#09121f',
  s: '#3a546e',
  h: '#6989a6',
  r: '#7d4c38',
  g: '#209e72',
};
const ANCHOR_MAP: readonly string[] = [
  '.....kkk.....',
  '....khhhk....',
  '....kh.hk....',
  '....ksssk....',
  '.kkkkssskkkk.',
  'khhssssssshhk',
  '.kkkkssskkkk.',
  '.....ksk.....',
  '.....krk.....',
  '.kk..ksk..kk.',
  'khk..krk..khk',
  '.ksk.ksk.ksk.',
  '..kssggsssk..',
  '...kkssskk...',
  '.....kkk.....',
];

const AMPHORA_PAL: PixelPalette = {
  k: '#160d0b',
  c: '#b55e3c',
  C: '#803d24',
  h: '#d9845b',
  g: '#259e72',
};
const AMPHORA_MAP: readonly string[] = [
  '........kkk..',
  '.......khck..',
  '....kkkkhck..',
  '..kkhccchck..',
  '.khhcccccCkk.',
  'khccccggccCck',
  'kccccggcccCCk',
  '.kccccccCCck.',
  '..kccCCCCCk..',
  '...kkCCCkk...',
];

const CLAM_PAL: PixelPalette = {
  k: '#130d1d',
  s: '#7c5ca8',
  S: '#513778',
  h: '#b494de',
  i: '#2c193d',
  p: '#e8fcff',
  P: '#7be8ff',
};
const CLAM_CLOSED: readonly string[] = [
  '....kkkkkkkk....',
  '..kkhhsssshhkk..',
  '.khhsshhsshhssk.',
  'khsshhsshhsshhsk',
  'kSSSSSSSSSSSSSSk',
  '.kkkkkkkkkkkkkk.',
];
const CLAM_OPEN: readonly string[] = [
  '...kkkkkkkkkk...',
  '..khsshhsshhsk..',
  '.khhsshhsshhssk.',
  'kiiiiipPpiiiiiik',
  'kiiiiipppiiksssk',
  'kSSSSSSSSSSSSSSk',
  '.kkkkkkkkkkkkkk.',
];

// =========================================================================
// TIMED SPECIAL CREATURES & FOCUS-MODE HEROES
// =========================================================================

// 1. Red Crab wearing a light-blue shirt (Mr. Krabs nod, genuine crab shape!)
const KRAB_PAL: PixelPalette = {
  k: '#140c12',
  r: '#e6332e',
  R: '#a81c1c',
  h: '#ff6e63',
  w: '#f4fbff',
  b: '#6ecbff',
  B: '#3b9be0',
  c: '#c8f0ff',
  p: '#233b6e',
  y: '#ffd166',
};
const KRAB_FRAMES: readonly [readonly string[], readonly string[]] = [
  [
    '.kk...w.w...kk.',
    'khrk..k.k..krhk',
    'krrk..r.r..krrk',
    '.krkkrrrrrkkrk.',
    '..krrbbcbbrrk..',
    '..krbbbbbbbrk..',
    '.krrBBbybBBrrk.',
    '.krkpppppppkrk.',
    'krk.kpppppk.krk',
    'k.k.kR...Rk.k.k',
    '..k.........k..',
  ],
  [
    '..kk..w.w..kk..',
    '.khrk.k.k.krhk.',
    '.krrk.r.r.krrk.',
    '.krkkrrrrrkkrk.',
    '..krrbbcbbrrk..',
    '..krbbbbbbbrk..',
    '.krrBBbybBBrrk.',
    '.krkpppppppkrk.',
    '.krkkpppppkkkr.',
    '.k.k.kR.Rk.k.k.',
    'k...........k..',
  ],
];

// 2. Pixel Octopus
const OCTOPUS_PAL: PixelPalette = {
  k: '#140c21',
  p: '#b84dff',
  P: '#7e22c2',
  h: '#e49cff',
  a: '#ff6ba8',
  w: '#ffffff',
};
const OCTOPUS_FRAMES: readonly [readonly string[], readonly string[]] = [
  [
    '.....kkkkkk.....',
    '...kkhhppppkk...',
    '..khhppppppppk..',
    '.khppppppppppPk.',
    '.kpppppppppppPk.',
    '.kppkwkppkwkpPk.',
    '.kppkkkppkkkpPk.',
    '..kppappppappk..',
    '..kkPPPPPPPPkk..',
    '.kpPk.kpPk.kpPk.',
    'kpPk.kpPk.kpPk..',
    'kPk..kPk...kPk..',
    '.k....k....ak...',
    '.....a..........',
  ],
  [
    '.....kkkkkk.....',
    '...kkhhppppkk...',
    '..khhppppppppk..',
    '.khppppppppppPk.',
    '.kpppppppppppPk.',
    '.kppkwkppkwkpPk.',
    '.kppkkkppkkkpPk.',
    '..kppappppappk..',
    '..kkPPPPPPPPkk..',
    '.kpPk.kpPk.kpPk.',
    '..kpPk.kpPk.kpPk',
    '..kPk...kPk..kPk',
    '...ak....k....k.',
    '.........a......',
  ],
];

// 3. Background Shadow — Large Moby Dick Sperm Whale (44 x 15, rendered at scale=2 -> 88x30)
const MOBY_DICK_PAL: PixelPalette = {
  w: 'rgba(190, 232, 255, 0.22)',
  h: 'rgba(232, 248, 255, 0.30)',
  s: 'rgba(98, 168, 220, 0.17)',
  d: 'rgba(22, 66, 114, 0.22)',
  e: 'rgba(10, 30, 56, 0.36)',
};
const MOBY_DICK_FRAMES: readonly [readonly string[], readonly string[]] = [
  [
    '............................................',
    '..ww......................hhhhhhhhhhhhh.....',
    '...www..................hwwwwwwwwwwwwwwhh...',
    '....www.........hh....hwwwwwwwwwwwwwwwwwwh..',
    '.....wwww.....hwwwwhhwwwwwwwwwwwwwwwwwwwwwh.',
    '......wwwwwwwwwwwwwwwwwwwwwwhwwwwwwwwwwwwww.',
    '.......wwwwwwwwwwwwwwwwwwwwwwwwwwhwwwwwwwww.',
    '.....wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww.',
    '....www..sssssssssssssssssssssssssssewwwwww.',
    '...ww.......sssssssssssssssssssssssswwwwwww.',
    '..............sssssssssssssddddddsssssswww..',
    '.................sssssdddddddddddddddss.....',
    '.....................dddddddd...............',
    '....................ddd.....................',
    '............................................',
  ],
  [
    '....ww......................................',
    '...www....................hhhhhhhhhhhhh.....',
    '....www.................hwwwwwwwwwwwwwwhh...',
    '.....www........hh....hwwwwwwwwwwwwwwwwwwh..',
    '......www.....hwwwwhhwwwwwwwwwwwwwwwwwwwwwh.',
    '......wwwwwwwwwwwwwwwwwwwwwwhwwwwwwwwwwwwww.',
    '.......wwwwwwwwwwwwwwwwwwwwwwwwwwhwwwwwwwww.',
    '......wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww.',
    '.....www.sssssssssssssssssssssssssssewwwwww.',
    '....www.....sssssssssssssssssssssssswwwwwww.',
    '..............sssssssssssssddddddsssssswww..',
    '.................sssssdddddddddddddddss.....',
    '.....................dddddddd...............',
    '.....................ddd....................',
    '............................................',
  ],
];

// 4. Background Shadow — Graceful Pixel Mermaid Silhouette (28 x 10)
const MERMAID_PAL: PixelPalette = {
  h: 'rgba(170, 238, 255, 0.25)',
  b: 'rgba(104, 206, 248, 0.23)',
  t: 'rgba(72, 186, 236, 0.26)',
  f: 'rgba(148, 232, 255, 0.28)',
};
const MERMAID_FRAMES: readonly [readonly string[], readonly string[]] = [
  [
    '................hhhh........',
    '.............hhhhhhhhbb.....',
    '..ff........hhhh...bbbb.....',
    '...fff.............bbbbb....',
    '....fftt........bbbbbbbbbb..',
    '.....tttttttttbbbbbb...bbb..',
    '....ffttttttttbbbb..........',
    '...ff....tttttt.............',
    '............................',
    '............................',
  ],
  [
    '................hhhh........',
    '.............hhhhhhhhbb.....',
    '............hhhh...bbbb.....',
    '...ff..............bbbbb....',
    '..fffttt........bbbbbbbbbb..',
    '....ttttttttttbbbbbb...bbb..',
    '.....fftttttttbbbb..........',
    '......ff.tttttt.............',
    '............................',
    '............................',
  ],
];

// 5. Focus-Mode Exclusive Large Pixel Shark (38 x 13, scale=2 -> 76x26) + 3 Remoras
const SHARK_PAL: PixelPalette = {
  k: '#081626',
  d: '#1d4063',
  m: '#346691',
  h: '#5894c2',
  b: '#b0d8f0',
  w: '#e6f6ff',
  g: '#102438',
};
const SHARK_FRAMES: readonly [readonly string[], readonly string[]] = [
  [
    '.................kk...................',
    '.kk.............kddk..................',
    '..kdk..........kddmk..................',
    '..kddk........kddmmk..................',
    '...kddk.....kkdmmhhmkkkk..............',
    '...kdddkkkddmmmhhhhhhmmmkkkk..........',
    '....kdddmmmmmhhhhhhhhhhmmmmmkkk.......',
    '....kddmmmmmmmdgmgdmmmmmmmmkwmmkk.....',
    '...kddmbbbbbbbbbbbbbbbbbbbbbbbmmk.....',
    '..kddk.kkbbbbbbbbbbbbbbbbbbbbbkk......',
    '..kk.....kkkkkddkbbbbbbkkkkkkk........',
    '.............kddk.....................',
    '..............kk......................',
  ],
  [
    '.................kk...................',
    '..kk............kddk..................',
    '...kdk.........kddmk..................',
    '...kddk.......kddmmk..................',
    '...kddk.....kkdmmhhmkkkk..............',
    '....kddkkkddmmmhhhhhhmmmkkkk..........',
    '....kdddmmmmmhhhhhhhhhhmmmmmkkk.......',
    '....kddmmmmmmmdgmgdmmmmmmmmkwmmkk.....',
    '...kddmbbbbbbbbbbbbbbbbbbbbbbbmmk.....',
    '...kdk.kkbbbbbbbbbbbbbbbbbbbbbkk......',
    '...k.....kkkkkddkbbbbbbkkkkkkk........',
    '.............kddk.....................',
    '..............kk......................',
  ],
];

const REMORA_PAL: PixelPalette = {
  k: '#091524',
  d: '#2c4c6b',
  m: '#5a82a6',
  l: '#9ec4e0',
  w: '#e0f4ff',
};
const REMORA_FRAMES: readonly [readonly string[], readonly string[]] = [
  ['..kkkkkkk..', 'kddmmmmmwk.', 'klllllllkk.', '..kkkkkk...'],
  ['..kkkkkkk..', '.kdmmmmmwk.', 'klllllllkk.', '..kkkkkk...'],
];

// 6. Focus-Mode Exclusive Fine-Pixel Swimming Scuba Diver (24 x 12, scale=1 -> natural ~2.1x fish size)
const DIVER_PAL: PixelPalette = {
  k: '#07111e',
  s: '#182b45',
  S: '#2d4d73',
  b: '#3b82c4',
  a: '#38e0ff',
  g: '#ccfaff',
  y: '#ffc940',
  Y: '#d48a12',
  f: '#ff6438',
  F: '#c93c18',
  h: '#f2c6a2',
};
const DIVER_FRAMES: readonly [readonly string[], readonly string[]] = [
  [
    '...............kkkk.....',
    '.....kkkkkkk..kssssk....',
    '....kyyyyyyykksaaaggk...',
    '....kyYYYYYYkssaaaggk...',
    '....kkssssssbbSSskkhh...',
    '...kssSSSSSSbbSSsskkhh..',
    '..ksssssbbbbbSSSskkk....',
    '.kssssk..kksssskk.......',
    'kffffk.....ksssk........',
    'kFFFFk......kfffk.......',
    '.kkkk........kFFk.......',
    '..............kk........',
  ],
  [
    '...............kkkk.....',
    '.....kkkkkkk..kssssk....',
    '....kyyyyyyykksaaaggk...',
    '....kyYYYYYYkssaaaggk...',
    '....kkssssssbbSSskkkh...',
    '...kssSSSSSSbbSSsskkhh..',
    '..ksssssbbbbbSSSskkk....',
    '..kssssk..kkssskk.......',
    '...kffffk..ksssk........',
    '...kFFFFk..kfffk........',
    '....kkkk....kFFk........',
    '.............kk.........',
  ],
];

// 7. Focus-Mode Exclusive Sunken RMS Titanic Shipwreck Silhouette (scale=2 -> 152x34!)
const TITANIC_PAL: PixelPalette = {
  k: 'rgba(6, 17, 32, 0.76)',
  h: 'rgba(16, 44, 74, 0.72)',
  m: 'rgba(28, 72, 114, 0.6)',
  d: 'rgba(46, 106, 156, 0.48)',
  r: 'rgba(124, 76, 56, 0.54)',
  f: 'rgba(158, 108, 66, 0.52)',
  w: 'rgba(126, 232, 255, 0.38)',
  g: 'rgba(34, 146, 110, 0.48)',
};
const TITANIC_MAP: readonly string[] = [
  '...........d................................................................',
  '...........d............rr.......rr.......rr................................',
  '...........d...........rffr.....rffr.....rffr...............................',
  '...........d...........rffr.....rffr.....rffr..........rr...................',
  '...........d..........rffr.....rffr.....rffr............rffr................',
  '...........d..........rffr.....rffr.....rffr.............rffr...............',
  '..........d.d.........rmmr.....rmmr.....rmmr..............rmmr..............',
  '.........d.d.d.....dddddddddddddddddddddddddddddd.........dddddddd..........',
  '........d..d..d...dmwmdmwmdmwmdmwmdmwmdmwmdmwmdmmd.......dmmdmwmdmd.........',
  '.......d...d...d.dmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmd.....dmmmmmmmmmmd........',
  '....ddddddddddddmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmd...dmmmmmmmmmmmmdd......',
  '..dhhhhhhhhhhhhhmmmmmwmmmwmmmwmmmwmmmwmmmwmmmwmmmmmmd.dmmmmwmmmwmmmmmhhd....',
  '.dhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhd.dhhhhhhhhhhhhhhhhhhd..',
  '..khhhhhhrhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhrhh.khhhhhhhhhrhhhhhhhhk..',
  '...khhhhgghhhhhhhrrhhhhhhhhhhhhhhgghhhhhhhhhhhhhhhhk...khhhhhhhgghhhhhhhk...',
  '....khhhhhhhhhhhhrrhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhk.....khhhhhhhhhhhhhhk....',
  '.....kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk.......kkkkkkkkkkkkkk.....',
];

function drawPixelMap(
  ctx: CanvasRenderingContext2D,
  map: readonly string[],
  palette: PixelPalette,
  x: number,
  y: number,
  flipX = false,
  scale = 1
): void {
  const rows = map.length;
  const cols = map[0]?.length ?? 0;
  const ix = Math.round(x);
  const iy = Math.round(y);
  for (let r = 0; r < rows; r += 1) {
    const row = map[r];
    if (!row) continue;
    for (let c = 0; c < cols; c += 1) {
      const ch = row[c];
      if (!ch || ch === '.' || ch === ' ') continue;
      const col = palette[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      const dx = flipX ? ix + (cols - 1 - c) * scale : ix + c * scale;
      ctx.fillRect(dx, iy + r * scale, scale, scale);
    }
  }
}

/**
 * Living 1:1 square-pixel underwater aquarium for the Blue Reef theme.
 * Cleanly spaced, gallery-balanced aquascape with zero prop crowding:
 * - Fine-pixel corals, layered reef rocks, swaying kelp clusters, anchor,
 *   treasure chest, mossy stone arch, giant pearl clam, amphora, and Bikini Bottom cove.
 * - Focus Mode exclusives: sunken Titanic wreck, large 40s Shark + 3 Remoras,
 *   and a realistic-proportion roaming Scuba Diver feeding circling fish across the tank.
 */
export const PixelAquariumCanvas: React.FC<PixelAquariumCanvasProps> = ({
  mode,
  isPlaying,
  className,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let vw = mode === 'focus' ? 460 : 380;
    let vh = mode === 'focus' ? 260 : 104;

    let reefRocks: ReefRock[] = [];
    let kelps: KelpStalk[] = [];
    let seagrass: SeagrassTuft[] = [];
    let corals: CoralDecor[] = [];
    let fish: FishInstance[] = [];
    let bubbles: BubbleParticle[] = [];
    let plankton: PlanktonMote[] = [];
    const foods: FoodFlake[] = [];
    const notes: ClarinetNote[] = [];
    const sparkles: SparkleMote[] = [];

    const jellies =
      mode === 'focus'
        ? ([
            { xFrac: 0.13, yFrac: 0.24, phase: 0, color: '#6beeff' },
            { xFrac: 0.87, yFrac: 0.22, phase: 2.5, color: '#c48bff' },
          ] as const)
        : ([
            { xFrac: 0.15, yFrac: 0.26, phase: 0.4, color: '#6beeff' },
            { xFrac: 0.68, yFrac: 0.22, phase: 2.8, color: '#c48bff' },
          ] as const);

    const manta = { x: -45, yFrac: 0.18, dir: 1 as 1 | -1, speed: 6.2 };

    // Timed special creatures
    const crab = {
      active: false,
      timer: 4,
      elapsed: 0,
      duration: 14,
      x: 0,
      dir: 1 as 1 | -1,
    };

    const octopus = {
      active: false,
      timer: 12,
      elapsed: 0,
      duration: 15,
      x: 0,
      y: 0,
      dir: 1 as 1 | -1,
    };

    const mobyDick = {
      active: false,
      timer: 7,
      elapsed: 0,
      duration: 22,
      x: -110,
      yFrac: 0.15,
      dir: 1 as 1 | -1,
    };

    const mermaid = {
      active: false,
      timer: 26,
      elapsed: 0,
      duration: 16,
      x: -44,
      yFrac: 0.25,
      dir: -1 as 1 | -1,
    };

    // Focus-Mode Exclusive Large Pixel Shark + 3 Remoras — every 40 seconds!
    const shark = {
      active: false,
      cooldown: 40,
      elapsed: 0,
      duration: 13,
      x: -96,
      yFrac: 0.15,
      dir: 1 as 1 | -1,
    };

    // Focus-Mode Exclusive Realistic-Proportion Roaming Scuba Diver
    const diver = {
      active: false,
      timer: 7,
      elapsed: 0,
      duration: 30,
      x: 0,
      y: -24,
      dir: 1 as 1 | -1,
      waypoints: [] as DiverWaypoint[],
      routeIdx: 0,
      feedAcc: 0,
      bubbleAcc: 0,
    };

    let chestTimer = 0;
    let chestOpen = false;
    let clamOpen = false;
    let patrickLift = 0;
    let houseBounds: {
      patrick: BoxBounds | null;
      squidward: BoxBounds | null;
      spongebob: BoxBounds | null;
    } = { patrick: null, squidward: null, spongebob: null };

    const buildStaticFlora = (): void => {
      const floorY = vh - 18;
      const isWideObs = vw >= 295;

      // 1. Subtle terraced reef rock mounds framing left & right edges with calm open sand between
      reefRocks = [
        { x: 0, y: floorY - 12, w: Math.round(vw * 0.11), h: 16, tone: 'back' },
        { x: Math.round(vw * 0.02), y: floorY - 6, w: Math.round(vw * 0.07), h: 9, tone: 'mid' },
        { x: Math.round(vw * 0.89), y: floorY - 12, w: Math.round(vw * 0.12), h: 16, tone: 'back' },
      ];

      // 2. Airy, naturally grouped swaying kelp (clean outer frames + 2–3 subtle accents)
      const kelpSpecs: readonly { readonly fr: number; readonly hMul: number; readonly back: boolean }[] =
        mode === 'focus'
          ? [
              { fr: 0.02, hMul: 0.44, back: true },
              { fr: 0.04, hMul: 0.3, back: false },
              { fr: 0.19, hMul: 0.16, back: true },
              { fr: 0.37, hMul: 0.18, back: true },
              { fr: 0.65, hMul: 0.16, back: true },
              { fr: 0.945, hMul: 0.32, back: true },
              { fr: 0.978, hMul: 0.44, back: false },
            ]
          : [
              { fr: 0.022, hMul: 0.54, back: true },
              { fr: 0.048, hMul: 0.38, back: false },
              { fr: 0.38, hMul: 0.32, back: true },
              { fr: 0.975, hMul: 0.5, back: true },
            ];

      kelps = kelpSpecs.map((ks, i) => ({
        x: Math.round(vw * ks.fr),
        baseY: floorY + 2 + (i % 2),
        height: Math.max(16, Math.round(vh * ks.hMul)),
        phase: i * 1.15,
        colorA: ks.back ? '#0b544e' : i % 2 === 0 ? '#117460' : '#198f68',
        colorB: ks.back ? '#188570' : i % 2 === 0 ? '#2ac494' : '#4ae39c',
        backLayer: ks.back,
      }));

      // 3. Light, spaced seagrass tufts along open sand
      const grassFracs = mode === 'focus' ? [0.1, 0.28, 0.49, 0.72, 0.92] : [0.14, 0.39, 0.62];
      seagrass = grassFracs.map((fr, i) => ({
        x: Math.round(vw * fr),
        y: floorY + 1 + (i % 2),
        h: 5 + (i % 2) * 2,
        phase: i * 1.0,
        color: i % 2 === 0 ? '#1ea378' : '#157d64',
      }));

      // 4. Airy, overlap-proof coral placements tuned separately for Focus vs Observatory
      if (mode === 'focus') {
        const bbAnchorX = Math.min(Math.round(vw * 0.77), vw - 90);
        const spongeRight = bbAnchorX + 70;
        corals = [
          { type: 'stag', x: Math.round(vw * 0.06), y: floorY + 1, c1: '#ff5274', c2: '#ffa3b5', h: 19 },
          { type: 'brain', x: Math.round(vw * 0.315), y: floorY + 3, c1: '#9d4edd', c2: '#e4b3ff', h: 10 },
          { type: 'anemone', x: Math.round(vw * 0.615), y: floorY + 2, c1: '#ff7b3a', c2: '#ffd466', h: 11 },
        ];
        if (vw - spongeRight >= 18) {
          corals.push({
            type: 'stag',
            x: vw - 11,
            y: floorY + 1,
            c1: '#fb7185',
            c2: '#fecdd3',
            h: 18,
          });
        }
      } else {
        corals = [
          { type: 'stag', x: Math.round(vw * 0.075), y: floorY + 1, c1: '#ff5274', c2: '#ffa3b5', h: 16 },
          { type: 'brain', x: Math.round(vw * 0.33), y: floorY + 3, c1: '#9d4edd', c2: '#e4b3ff', h: 9 },
        ];
        if (isWideObs) {
          corals.push({
            type: 'anemone',
            x: Math.round(vw * 0.56),
            y: floorY + 2,
            c1: '#14b8a6',
            c2: '#99f6e4',
            h: 9,
          });
          corals.push({
            type: 'stag',
            x: vw - 10,
            y: floorY + 1,
            c1: '#fb7185',
            c2: '#fecdd3',
            h: 16,
          });
        }
      }
    };

    const initDynamicCreatures = (): void => {
      const floorY = vh - 18;
      fish = [];
      const count =
        mode === 'focus'
          ? Math.max(14, Math.min(20, Math.round(vw / 30)))
          : Math.max(8, Math.min(12, Math.round(vw / 32)));

      for (let i = 0; i < count; i += 1) {
        const spec = FISH_SPECIES[i % FISH_SPECIES.length]!;
        const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
        const [minS, maxS] = spec.speed;
        fish.push({
          spec,
          x: 18 + Math.random() * Math.max(40, vw - 36),
          y: 16 + Math.random() * Math.max(22, floorY - 40),
          dir,
          baseSpeed: minS + Math.random() * (maxS - minS),
          bobPhase: Math.random() * Math.PI * 2,
          bobAmp: 2 + Math.random() * 3.4,
          animPhase: Math.random() * 10,
          orbitAngleOffset: (i / count) * Math.PI * 2,
          orbitRadius: 20 + (i % 5) * 8,
          orbitSpeed: (i % 2 === 0 ? 1 : -1) * (1.15 + (i % 4) * 0.22),
        });
      }

      // Schooling Neon Tetra pack
      const tetraSpec = FISH_SPECIES[9]!;
      const schools = mode === 'focus' ? [0.22, 0.72] : [0.24];
      schools.forEach((sFrac, sIdx) => {
        const schoolY = Math.round(vh * (0.28 + sIdx * 0.18));
        for (let i = 0; i < 4; i += 1) {
          fish.push({
            spec: tetraSpec,
            x: Math.round(vw * sFrac) + i * 11,
            y: schoolY + (i % 3) * 5 - 5,
            dir: sIdx === 0 ? 1 : -1,
            baseSpeed: 21,
            bobPhase: i * 0.5,
            bobAmp: 2.2,
            animPhase: i * 0.7,
            orbitAngleOffset: i * 1.1 + sIdx,
            orbitRadius: 26 + i * 4,
            orbitSpeed: 1.45,
          });
        }
      });

      bubbles = Array.from({ length: mode === 'focus' ? 24 : 16 }, () => ({
        x: Math.random() * vw,
        y: Math.random() * vh,
        vy: 10 + Math.random() * 14,
        size: Math.random() > 0.72 ? 2 : 1,
        wobble: Math.random() * Math.PI * 2,
      }));

      plankton = Array.from({ length: mode === 'focus' ? 22 : 12 }, () => ({
        x: Math.random() * vw,
        y: 12 + Math.random() * Math.max(40, floorY - 24),
        vx: -1.3 + Math.random() * 2.6,
        vy: -0.8 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        bright: Math.random() > 0.65,
      }));
    };

    const drawManta = (x: number, y: number, dir: 1 | -1, t: number): void => {
      const flap = Math.round(Math.sin(t * 2.2) * 2);
      ctx.fillStyle = 'rgba(14, 70, 122, 0.5)';
      ctx.fillRect(x - 10, y, 20, 3);
      ctx.fillRect(x - 6, y - 2 + flap, 12, 2);
      ctx.fillRect(x - 3, y - 4 + flap, 6, 2);
      ctx.fillRect(x - 6, y + 3 - flap, 12, 2);
      const tx = dir > 0 ? x - 19 : x + 10;
      ctx.fillRect(tx, y + 1, 9, 1);
      ctx.fillStyle = 'rgba(92, 194, 245, 0.25)';
      ctx.fillRect(x - 5, y + 1, 10, 1);
    };

    const drawJellyfish = (x: number, y: number, color: string, t: number): void => {
      const pulse = Math.sin(t * 2.4) > 0 ? 1 : 0;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.36;
      ctx.fillRect(x - 2 - pulse, y, 5 + pulse * 2, 2);
      ctx.fillRect(x - 1, y - 1, 3, 1);
      ctx.globalAlpha = 0.22;
      for (let i = -2; i <= 2; i += 2) {
        const sway = Math.round(Math.sin(t * 2.8 + i));
        ctx.fillRect(x + i + sway, y + 2, 1, 4);
      }
      ctx.globalAlpha = 1;
    };

    const drawStoneArch = (x: number, y: number): void => {
      ctx.fillStyle = '#0c233d';
      ctx.fillRect(x - 1, y + 2, 7, 17);
      ctx.fillRect(x + 22, y + 2, 7, 17);
      ctx.fillRect(x + 1, y - 1, 26, 6);

      ctx.fillStyle = '#183f66';
      ctx.fillRect(x, y + 3, 5, 16);
      ctx.fillRect(x + 23, y + 3, 5, 16);
      ctx.fillRect(x + 2, y, 24, 5);

      ctx.fillStyle = '#29608f';
      ctx.fillRect(x + 3, y, 20, 2);
      ctx.fillRect(x + 1, y + 4, 2, 12);
      ctx.fillRect(x + 24, y + 4, 2, 12);

      ctx.fillStyle = '#1fa87a';
      ctx.fillRect(x + 4, y - 1, 7, 2);
      ctx.fillRect(x + 17, y, 6, 2);
      ctx.fillRect(x + 5, y + 1, 2, 3);
    };

    const drawCoral = (c: CoralDecor, t: number): void => {
      const { x, y } = c;
      if (c.type === 'stag') {
        ctx.fillStyle = c.c1;
        ctx.fillRect(x, y - c.h, 2, c.h);
        ctx.fillRect(x - 5, y - (c.h - 4), 5, 2);
        ctx.fillRect(x - 6, y - (c.h - 1), 2, 5);
        ctx.fillRect(x + 2, y - (c.h - 6), 5, 2);
        ctx.fillRect(x + 6, y - (c.h - 2), 2, 6);
        ctx.fillRect(x - 3, y - (c.h - 10), 3, 2);
        ctx.fillStyle = c.c2;
        ctx.fillRect(x, y - c.h, 2, 2);
        ctx.fillRect(x - 6, y - (c.h - 1), 2, 2);
        ctx.fillRect(x + 6, y - (c.h - 2), 2, 2);
      } else if (c.type === 'tube') {
        const tubes: readonly { readonly dx: number; readonly h: number }[] = [
          { dx: -4, h: Math.round(c.h * 0.72) },
          { dx: 0, h: c.h },
          { dx: 4, h: Math.round(c.h * 0.84) },
        ];
        for (const tb of tubes) {
          const tx = x + tb.dx;
          const ty = y - tb.h;
          ctx.fillStyle = c.c1;
          ctx.fillRect(tx, ty, 3, tb.h);
          ctx.fillStyle = c.c2;
          ctx.fillRect(tx, ty, 1, tb.h);
          ctx.fillRect(tx, ty, 3, 1);
          ctx.fillStyle = c.c3 ?? '#120b1f';
          ctx.fillRect(tx + 1, ty, 1, 2);
        }
      } else if (c.type === 'anemone') {
        for (let i = -5; i <= 5; i += 2) {
          const sway = Math.round(Math.sin(t * 2.6 + i + x));
          ctx.fillStyle = c.c1;
          ctx.fillRect(x + i, y - 5, 1, 6);
          ctx.fillStyle = c.c2;
          const tipY = Math.round(y - (c.h - Math.abs(i) * 0.45));
          ctx.fillRect(x + i + sway, tipY, 2, 3);
        }
      } else if (c.type === 'brain') {
        ctx.fillStyle = c.c1;
        ctx.fillRect(x - 6, y - 5, 13, 6);
        ctx.fillRect(x - 4, y - 7, 9, 2);
        ctx.fillStyle = c.c2;
        ctx.fillRect(x - 4, y - 6, 2, 1);
        ctx.fillRect(x + 1, y - 6, 3, 1);
        ctx.fillRect(x - 2, y - 4, 4, 1);
        ctx.fillRect(x - 4, y - 2, 3, 1);
        ctx.fillRect(x + 2, y - 3, 3, 1);
      } else {
        ctx.fillStyle = c.c1;
        ctx.fillRect(x, y - c.h, 1, c.h);
        for (let dy = 3; dy < c.h - 1; dy += 3) {
          const span = Math.floor((c.h - dy) * 0.48);
          ctx.fillRect(x - span, y - dy, span * 2 + 1, 1);
        }
        ctx.fillStyle = c.c2;
        ctx.fillRect(x - 4, y - (c.h - 2), 9, 1);
        ctx.fillRect(x - 6, y - (c.h - 5), 13, 1);
      }
    };

    const drawTreasureChest = (x: number, y: number, open: boolean): void => {
      ctx.fillStyle = '#120d15';
      ctx.fillRect(x - 1, y - 1, 16, 11);
      ctx.fillStyle = '#7c431f';
      ctx.fillRect(x, y + 4, 14, 5);
      ctx.fillStyle = '#f5b82e';
      ctx.fillRect(x, y + 4, 14, 1);
      ctx.fillRect(x + 6, y + 4, 2, 3);
      if (open) {
        ctx.fillStyle = '#5e2e13';
        ctx.fillRect(x, y - 2, 14, 3);
        ctx.fillStyle = '#ffe566';
        ctx.fillRect(x + 1, y + 1, 12, 3);
        ctx.fillStyle = '#fffbd1';
        ctx.fillRect(x + 3, y + 1, 4, 1);
        ctx.fillRect(x + 9, y + 2, 2, 1);
      } else {
        ctx.fillStyle = '#9e572b';
        ctx.fillRect(x, y, 14, 4);
        ctx.fillStyle = '#f5b82e';
        ctx.fillRect(x + 2, y, 1, 4);
        ctx.fillRect(x + 11, y, 1, 4);
      }
    };

    const render = (timeSec: number): void => {
      const floorY = vh - 18;

      // 1. Deep Ocean Blue Banded Pixel Water Gradient
      const bands = [
        { stop: 0.0, col: '#114a80' },
        { stop: 0.09, col: '#0d3e6e' },
        { stop: 0.22, col: '#0a315a' },
        { stop: 0.4, col: '#072445' },
        { stop: 0.62, col: '#051a34' },
        { stop: 0.84, col: '#041226' },
        { stop: 1.0, col: '#030d1d' },
      ] as const;
      for (let y = 0; y < vh; y += 1) {
        const u = y / vh;
        let col = bands[bands.length - 1]!.col;
        for (let i = 0; i < bands.length - 1; i += 1) {
          const b0 = bands[i]!;
          const b1 = bands[i + 1]!;
          if (u >= b0.stop && u < b1.stop) {
            const frac = (u - b0.stop) / (b1.stop - b0.stop);
            col = frac > 0.82 && y % 2 === 0 ? b1.col : b0.col;
            break;
          }
        }
        ctx.fillStyle = col;
        ctx.fillRect(0, y, vw, 1);
      }

      // 2. Animated Pixel Water Surface Shimmer
      for (let x = 0; x < vw; x += 2) {
        const wave = Math.sin(x * 0.08 + timeSec * 2.4) + Math.cos(x * 0.04 - timeSec * 1.6);
        const sy = 4 + Math.round(wave * 1.4);
        ctx.fillStyle = wave > 0.4 ? '#63ecff' : '#2694d6';
        ctx.fillRect(x, sy, 2, 1);
        if (wave > 0.85) {
          ctx.fillStyle = '#d4faff';
          ctx.fillRect(x, sy - 1, 2, 1);
        }
      }

      // 3. Soft Diagonal Pixel Sunbeams (God Rays)
      const rays = [
        { x: vw * 0.1, width: 24, drift: 0.2 },
        { x: vw * 0.42, width: 30, drift: 0.9 },
        { x: vw * 0.74, width: 26, drift: 1.7 },
      ] as const;
      ctx.fillStyle = 'rgba(72, 206, 255, 0.05)';
      for (const ray of rays) {
        const rx = ray.x + Math.sin(timeSec * 0.55 + ray.drift) * 10;
        for (let y = 6; y < floorY; y += 2) {
          const shift = Math.floor(y * 0.28);
          const rw = Math.max(4, Math.floor(ray.width * (1 - y / (vh * 1.35))));
          ctx.fillRect(Math.floor(rx + shift), y, rw, 2);
        }
      }

      // 4. Distant Deep Rocky Reef Silhouettes
      ctx.fillStyle = '#061d38';
      for (let x = 0; x < vw; x += 2) {
        const ridge = Math.sin(x * 0.022) * 15 + Math.cos(x * 0.058) * 7 + Math.sin(x * 0.12) * 3;
        const ry = Math.floor(floorY - 16 - Math.max(0, ridge));
        ctx.fillRect(x, ry, 2, floorY - ry + 6);
      }

      // 5. Focus-Mode Exclusive Sunken RMS Titanic Shipwreck in Deep Background Mist (scale=2!)
      if (mode === 'focus') {
        const titanicScale = vw >= 340 ? 2 : 1;
        const wreckW = (TITANIC_MAP[0]?.length ?? 76) * titanicScale;
        const wreckH = TITANIC_MAP.length * titanicScale;
        const wreckX = Math.max(16, Math.round(vw * 0.15));
        const wreckY = floorY - wreckH + 4 * titanicScale;
        ctx.fillStyle = 'rgba(32, 108, 168, 0.09)';
        ctx.fillRect(wreckX - 6, wreckY + 5, wreckW + 12, wreckH - 4);
        drawPixelMap(ctx, TITANIC_MAP, TITANIC_PAL, wreckX, wreckY, false, titanicScale);
      }

      // 6. Deep Background Shadows: Large Moby Dick Whale (scale=2), Mermaid, Manta Ray
      if (mobyDick.active) {
        const frameIdx = Math.floor(timeSec * 1.4) % 2;
        const whaleScale = vw >= 280 ? 2 : 1;
        const wy = Math.round(vh * mobyDick.yFrac + Math.sin(timeSec * 0.85) * 3);
        drawPixelMap(
          ctx,
          MOBY_DICK_FRAMES[frameIdx]!,
          MOBY_DICK_PAL,
          mobyDick.x,
          wy,
          mobyDick.dir < 0,
          whaleScale
        );
      }

      if (mermaid.active) {
        const frameIdx = Math.floor(timeSec * 2.8) % 2;
        const my = Math.round(vh * mermaid.yFrac + Math.sin(timeSec * 1.8) * 5);
        drawPixelMap(
          ctx,
          MERMAID_FRAMES[frameIdx]!,
          MERMAID_PAL,
          mermaid.x,
          my,
          mermaid.dir < 0,
          1
        );
      }

      drawManta(Math.round(manta.x), Math.round(vh * manta.yFrac), manta.dir, timeSec);

      // Drifting bioluminescent marine snow / plankton motes
      for (const pl of plankton) {
        const pulse = 0.25 + Math.abs(Math.sin(timeSec * 1.6 + pl.phase)) * 0.42;
        ctx.globalAlpha = pulse;
        ctx.fillStyle = pl.bright ? '#8cf0ff' : '#4ba8d9';
        ctx.fillRect(Math.round(pl.x), Math.round(pl.y), 1, 1);
      }
      ctx.globalAlpha = 1;

      for (const sp of sparkles) {
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = Math.max(0, sp.life * 0.55);
        ctx.fillRect(Math.round(sp.x), Math.round(sp.y), 1, 1);
      }
      ctx.globalAlpha = 1;

      // 7. Focus-Mode Exclusive Large Pixel Shark (scale=2!) + 3 Remora Escorts
      if (mode === 'focus' && shark.active) {
        const sFrame = Math.floor(timeSec * 4.2) % 2;
        const sy = Math.round(vh * shark.yFrac + Math.sin(timeSec * 1.5) * 4);
        const flipShark = shark.dir < 0;
        const sharkW = (SHARK_FRAMES[0]?.[0]?.length ?? 38) * 2;
        drawPixelMap(ctx, SHARK_FRAMES[sFrame]!, SHARK_PAL, shark.x, sy, flipShark, 2);

        const remoraOffsets: readonly { readonly dx: number; readonly dy: number; readonly phase: number }[] = [
          { dx: 20, dy: 24, phase: 0.4 },
          { dx: 38, dy: 26, phase: 1.7 },
          { dx: 9, dy: 12, phase: 2.9 },
        ];
        for (const ro of remoraOffsets) {
          const rFrame = Math.floor(timeSec * 6.8 + ro.phase) % 2;
          const rx = flipShark ? shark.x + sharkW - ro.dx - 11 : shark.x + ro.dx;
          const ry = sy + ro.dy + Math.round(Math.sin(timeSec * 3.1 + ro.phase) * 1.6);
          drawPixelMap(ctx, REMORA_FRAMES[rFrame]!, REMORA_PAL, rx, ry, flipShark, 1);
        }
      }

      // 8. Delicate Scale-1 Bioluminescent Moon Jellyfish
      for (const j of jellies) {
        const jy = Math.round(vh * j.yFrac + Math.sin(timeSec * 1.3 + j.phase) * 5);
        const jx = Math.round(vw * j.xFrac + Math.cos(timeSec * 0.6 + j.phase) * 4);
        drawJellyfish(jx, jy, j.color, timeSec + j.phase);
      }

      // 9. Back-Layer Kelp & Layered Reef Rocks
      for (const r of reefRocks) {
        if (r.tone === 'back') {
          ctx.fillStyle = '#092442';
          ctx.fillRect(r.x, r.y + 3, r.w, r.h);
          ctx.fillStyle = '#0e3259';
          ctx.fillRect(r.x + 4, r.y, Math.max(4, r.w - 8), 3);
        }
      }
      for (const k of kelps) {
        if (!k.backLayer) continue;
        for (let seg = 0; seg < k.height; seg += 2) {
          const sway = Math.round(Math.sin(timeSec * 1.6 + k.phase + seg * 0.11) * (seg * 0.08));
          const kx = k.x + sway;
          const ky = k.baseY - seg;
          ctx.fillStyle = seg % 4 === 0 ? k.colorB : k.colorA;
          ctx.fillRect(kx, ky, 2, 2);
          if (seg % 8 === 0 && seg > 6) {
            ctx.fillStyle = k.colorB;
            ctx.fillRect(kx + (seg % 16 === 0 ? 2 : -2), ky, 2, 1);
          }
        }
      }
      for (const r of reefRocks) {
        if (r.tone === 'mid') {
          ctx.fillStyle = '#0d2f52';
          ctx.fillRect(r.x, r.y + 2, r.w, r.h);
          ctx.fillStyle = '#184978';
          ctx.fillRect(r.x + 3, r.y, Math.max(4, r.w - 6), 2);
        }
      }

      // 10. Far-Layer Fish
      for (const f of fish) {
        if (f.spec.depth === 'far') {
          const map = f.spec.frames[Math.floor(f.animPhase) % 2]!;
          drawPixelMap(
            ctx,
            map,
            f.spec.palette,
            f.x - (map[0]?.length ?? 0) * 0.5,
            f.y - map.length * 0.5,
            f.dir < 0
          );
        }
      }

      // 11. Front-Layer Swaying Kelp Stalks
      for (const k of kelps) {
        if (k.backLayer) continue;
        for (let seg = 0; seg < k.height; seg += 2) {
          const sway = Math.round(Math.sin(timeSec * 1.85 + k.phase + seg * 0.12) * (seg * 0.09));
          const kx = k.x + sway;
          const ky = k.baseY - seg;
          ctx.fillStyle = seg % 4 === 0 ? k.colorB : k.colorA;
          ctx.fillRect(kx, ky, 2, 2);
          if (seg % 6 === 0 && seg > 4) {
            ctx.fillStyle = k.colorB;
            ctx.fillRect(kx + (seg % 12 === 0 ? 2 : -2), ky, 2, 1);
          }
        }
      }

      // 12. Cleanly Spaced Aquarium Ornaments (Focus shows full museum spread; Observatory stays airy!)
      if (mode === 'focus') {
        drawPixelMap(ctx, ANCHOR_MAP, ANCHOR_PAL, Math.round(vw * 0.135), floorY - 13);
        drawStoneArch(Math.round(vw * 0.41), floorY - 17);
        drawPixelMap(ctx, AMPHORA_MAP, AMPHORA_PAL, Math.round(vw * 0.685), floorY - 8);
      } else {
        drawStoneArch(Math.round(vw * 0.43), floorY - 17);
      }

      // 13. Luminous Pixel Sandy Seabed with Caustic Ripples, Shells & Starfish
      for (let y = floorY; y < vh; y += 1) {
        const d = y - floorY;
        ctx.fillStyle = d < 2 ? '#2e76a6' : d < 5 ? '#1e547d' : d < 10 ? '#143959' : '#0c243b';
        ctx.fillRect(0, y, vw, 1);
      }
      for (let x = 2; x < vw - 4; x += 6) {
        const glow = Math.sin(x * 0.09 + timeSec * 2.1);
        if (glow > 0.2) {
          ctx.fillStyle = glow > 0.65 ? 'rgba(130, 236, 255, 0.36)' : 'rgba(84, 200, 245, 0.22)';
          ctx.fillRect(x, floorY + 1 + (x % 3), 4, 1);
        }
      }
      ctx.fillStyle = '#091b2e';
      for (let x = 8; x < vw; x += 19) {
        ctx.fillRect(x, floorY + 6 + (x % 5), 2, 1);
      }

      // Starfish & seashells in open sand gaps
      const starX1 = Math.round(vw * 0.195);
      ctx.fillStyle = '#ff7ca8';
      ctx.fillRect(starX1, floorY + 4, 3, 1);
      ctx.fillRect(starX1 + 1, floorY + 3, 1, 3);
      ctx.fillStyle = '#ffe5b8';
      ctx.fillRect(Math.round(vw * 0.56), floorY + 5, 3, 2);
      ctx.fillRect(Math.round(vw * 0.37), floorY + 6, 2, 2);

      // 14. Light Seagrass Tufts
      for (const sg of seagrass) {
        const sway = Math.round(Math.sin(timeSec * 2.2 + sg.phase));
        ctx.fillStyle = sg.color;
        ctx.fillRect(sg.x, sg.y - sg.h + 2, 1, sg.h - 2);
        ctx.fillRect(sg.x + sway, sg.y - sg.h, 1, 3);
      }

      // 15. Bubbling Treasure Chest & Opening Giant Pearl Clam (spacious placement)
      const chestFrac = mode === 'focus' ? 0.225 : 0.2;
      drawTreasureChest(Math.round(vw * chestFrac), floorY - 8, chestOpen);
      if (mode === 'focus' || vw >= 295) {
        const clamFrac = mode === 'focus' ? 0.54 : 0.63;
        drawPixelMap(
          ctx,
          clamOpen ? CLAM_OPEN : CLAM_CLOSED,
          CLAM_PAL,
          Math.round(vw * clamFrac),
          floorY - (clamOpen ? 6 : 5)
        );
      }

      // 16. Cleanly Spaced Colorful Coral Gardens
      for (const c of corals) {
        drawCoral(c, timeSec);
      }

      // 17. Bikini Bottom Easter Egg Cove (100% bounded inside viewport, never clips or collides!)
      const isFocus = mode === 'focus';
      const obsRightMargin = vw >= 295 ? 20 : 10;
      const bbAnchorX = isFocus
        ? Math.min(Math.round(vw * 0.77), vw - 90)
        : Math.max(Math.round(vw * 0.64), vw - 66 - obsRightMargin);
      const patX = bbAnchorX;
      const patY = floorY - 9;
      const squidX = bbAnchorX + (isFocus ? 25 : 23);
      const squidY = floorY - 22;
      const spongeX = bbAnchorX + (isFocus ? 48 : 44);
      const spongeY = floorY - 25;

      ctx.fillStyle = '#3a80ab';
      ctx.fillRect(patX - 4, floorY + 2, isFocus ? 76 : 72, 2);
      ctx.fillStyle = '#6ec6ef';
      ctx.fillRect(spongeX + 8, floorY + 3, 6, 1);
      ctx.fillRect(squidX + 5, floorY + 3, 5, 1);

      const liftPx =
        patrickLift > 0 ? Math.round(Math.sin(Math.min(1, patrickLift) * Math.PI) * 3) : 0;
      if (liftPx > 0) {
        ctx.fillStyle = '#ff8da1';
        ctx.fillRect(patX + 7, patY + 8, 4, 3);
        ctx.fillStyle = '#111827';
        ctx.fillRect(patX + 8, patY + 9, 1, 1);
        ctx.fillRect(patX + 10, patY + 9, 1, 1);
      }
      drawPixelMap(ctx, PATRICK_ROCK_MAP, PATRICK_ROCK_PAL, patX, patY - liftPx);
      drawPixelMap(ctx, SQUIDWARD_MOAI_MAP, SQUIDWARD_MOAI_PAL, squidX, squidY);
      drawPixelMap(ctx, SPONGEBOB_PINEAPPLE_MAP, SPONGEBOB_PINEAPPLE_PAL, spongeX, spongeY);

      houseBounds = {
        patrick: { x: patX, y: patY, w: 18, h: 12 },
        squidward: { x: squidX, y: squidY, w: 16, h: 25 },
        spongebob: { x: spongeX, y: spongeY, w: 22, h: 28 },
      };

      // 18. Focus-Mode Exclusive Fine-Pixel Roaming Scuba Diver (24x12, crisp natural ratio!)
      if (mode === 'focus' && diver.active) {
        const dFrame = Math.floor(timeSec * 3.4) % 2;
        const dy = Math.round(diver.y + Math.sin(timeSec * 2.1) * 2.5);
        drawPixelMap(ctx, DIVER_FRAMES[dFrame]!, DIVER_PAL, diver.x, dy, diver.dir < 0, 1);
      }

      // 19. Timed Pixel Octopus (mid-water, crisp fine pixels)
      if (octopus.active) {
        const oFrame = Math.floor(timeSec * 3.8) % 2;
        drawPixelMap(ctx, OCTOPUS_FRAMES[oFrame]!, OCTOPUS_PAL, octopus.x, octopus.y, octopus.dir < 0);
      }

      // 20. Timed Blue-Shirt Crab (Mr. Krabs nod, scuttling on seabed)
      if (crab.active) {
        const cFrame = Math.floor(timeSec * 5.2) % 2;
        drawPixelMap(ctx, KRAB_FRAMES[cFrame]!, KRAB_PAL, crab.x, floorY - 7, false);
      }

      // 21. Mid & Near-Layer Colorful Swimming Fish
      for (const f of fish) {
        if (f.spec.depth === 'mid') {
          const map = f.spec.frames[Math.floor(f.animPhase) % 2]!;
          drawPixelMap(
            ctx,
            map,
            f.spec.palette,
            f.x - (map[0]?.length ?? 0) * 0.5,
            f.y - map.length * 0.5,
            f.dir < 0
          );
        }
      }
      for (const f of fish) {
        if (f.spec.depth === 'near') {
          const map = f.spec.frames[Math.floor(f.animPhase) % 2]!;
          drawPixelMap(
            ctx,
            map,
            f.spec.palette,
            f.x - (map[0]?.length ?? 0) * 0.5,
            f.y - map.length * 0.5,
            f.dir < 0
          );
        }
      }

      // 22. Pixel Fish Food Flakes & Clarinet Notes
      for (const fl of foods) {
        ctx.fillStyle = fl.color;
        ctx.fillRect(Math.round(fl.x), Math.round(fl.y), 2, 2);
      }
      for (const n of notes) {
        ctx.fillStyle = '#7bf2ff';
        const nx = Math.round(n.x);
        const ny = Math.round(n.y);
        ctx.fillRect(nx, ny, 2, 2);
        ctx.fillRect(nx + 1, ny - 3, 1, 3);
        ctx.fillRect(nx + 2, ny - 3, 2, 1);
      }

      // 23. Sparkling Rising Pixel Bubbles
      for (const b of bubbles) {
        const bx = Math.round(b.x);
        const by = Math.round(b.y);
        if (b.size === 2) {
          ctx.fillStyle = 'rgba(130, 232, 255, 0.58)';
          ctx.fillRect(bx, by, 2, 2);
          ctx.fillStyle = '#e8fbff';
          ctx.fillRect(bx, by, 1, 1);
        } else {
          ctx.fillStyle = 'rgba(182, 244, 255, 0.74)';
          ctx.fillRect(bx, by, 1, 1);
        }
      }
    };

    const syncResolution = (forceInit: boolean): void => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) {
        if (forceInit) {
          canvas.width = vw;
          canvas.height = vh;
          ctx.imageSmoothingEnabled = false;
          buildStaticFlora();
          initDynamicCreatures();
          render(performance.now() / 1000);
        }
        return;
      }
      const pxSize = mode === 'focus' ? 3 : 2.5;
      const nextW = Math.max(220, Math.round(rect.width / pxSize));
      const nextH = Math.max(92, Math.round(rect.height / pxSize));
      if (!forceInit && Math.abs(nextW - vw) < 4 && Math.abs(nextH - vh) < 4) return;

      vw = nextW;
      vh = nextH;
      canvas.width = vw;
      canvas.height = vh;
      ctx.imageSmoothingEnabled = false;
      buildStaticFlora();
      if (forceInit || fish.length === 0) {
        initDynamicCreatures();
      } else {
        const floorY = vh - 18;
        for (const f of fish) {
          f.x = Math.min(vw - 12, Math.max(12, f.x));
          f.y = Math.min(floorY - 20, Math.max(14, f.y));
        }
      }
      render(performance.now() / 1000);
    };

    syncResolution(true);
    const ro = new ResizeObserver(() => syncResolution(false));
    ro.observe(canvas);

    // Secret interactive Easter Eggs + Click-to-feed water
    const onClick = (e: MouseEvent): void => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const px = ((e.clientX - rect.left) / rect.width) * vw;
      const py = ((e.clientY - rect.top) / rect.height) * vh;

      const hit = (b: BoxBounds | null): boolean =>
        Boolean(b && px >= b.x - 4 && px <= b.x + b.w + 4 && py >= b.y - 4 && py <= b.y + b.h + 4);

      if (hit(houseBounds.spongebob) && houseBounds.spongebob) {
        for (let i = 0; i < 10; i += 1) {
          bubbles.push({
            x: houseBounds.spongebob.x + 18 + (Math.random() - 0.5) * 4,
            y: houseBounds.spongebob.y + 6,
            vy: 16 + Math.random() * 14,
            size: i % 3 === 0 ? 2 : 1,
            wobble: Math.random() * 6,
          });
        }
        return;
      }

      if (hit(houseBounds.squidward) && houseBounds.squidward) {
        for (let i = 0; i < 4; i += 1) {
          notes.push({
            x: houseBounds.squidward.x + 8 + (Math.random() - 0.5) * 6,
            y: houseBounds.squidward.y + 8,
            vy: 12 + i * 2,
            life: 1.7,
            phase: i * 1.3,
          });
        }
        return;
      }

      if (hit(houseBounds.patrick)) {
        patrickLift = 1.6;
        return;
      }

      for (let i = 0; i < 5; i += 1) {
        foods.push({
          x: px + (Math.random() - 0.5) * 16,
          y: py + (Math.random() - 0.5) * 6,
          vy: 7 + Math.random() * 5,
          color: i % 2 === 0 ? '#ffd166' : '#ff9f43',
        });
      }
    };
    canvas.addEventListener('click', onClick);

    const buildDiverRoute = (routeIdx: number): DiverWaypoint[] => {
      const floorY = vh - 18;
      // 4 wide exploration routes roaming across the entire Focus aquarium
      const routes: readonly (readonly [number, number][])[] = [
        [
          [0.08, 0.24],
          [0.12, 0.56],
          [0.54, 0.14],
          [0.86, 0.44],
          [0.84, 0.16],
        ],
        [
          [0.88, 0.24],
          [0.84, 0.62],
          [0.58, 0.74],
          [0.12, 0.5],
          [0.1, 0.18],
        ],
        [
          [0.56, 0.12],
          [0.86, 0.3],
          [0.78, 0.7],
          [0.44, 0.76],
          [0.1, 0.34],
        ],
        [
          [0.11, 0.44],
          [0.44, 0.14],
          [0.85, 0.32],
          [0.64, 0.74],
          [0.86, 0.18],
        ],
      ];
      const chosen = routes[routeIdx % routes.length]!;
      return chosen.map(([fx, fy]) => ({
        x: Math.round(Math.max(12, Math.min(vw - 36, vw * fx))),
        y: Math.round(Math.max(16, Math.min(floorY - 32, vh * fy))),
      }));
    };

    const update = (dt: number, timeSec: number): void => {
      const floorY = vh - 18;
      const pace = playingRef.current ? 1 : 0.48;

      for (const pl of plankton) {
        pl.x += pl.vx * dt * pace;
        pl.y += pl.vy * dt * pace;
        if (pl.x < 0) pl.x = vw;
        if (pl.x > vw) pl.x = 0;
        if (pl.y < 10) pl.y = floorY - 12;
        if (pl.y > floorY - 10) pl.y = 12;
      }

      manta.x += manta.speed * manta.dir * dt * pace;
      if (manta.x > vw + 50) {
        manta.dir = -1;
        manta.yFrac = 0.14 + Math.random() * 0.18;
      } else if (manta.x < -50) {
        manta.dir = 1;
        manta.yFrac = 0.14 + Math.random() * 0.18;
      }

      // 1. Timed Large Moby Dick Background Whale Shadow (every 46s)
      if (!mobyDick.active) {
        mobyDick.timer -= dt;
        if (mobyDick.timer <= 0) {
          mobyDick.active = true;
          mobyDick.elapsed = 0;
          mobyDick.dir = mobyDick.dir === 1 ? -1 : 1;
          mobyDick.yFrac = mode === 'focus' ? 0.08 + Math.random() * 0.1 : 0.14 + Math.random() * 0.14;
          mobyDick.x = mobyDick.dir === 1 ? -104 : vw + 18;
        }
      } else {
        mobyDick.elapsed += dt;
        const u = mobyDick.elapsed / mobyDick.duration;
        mobyDick.x = mobyDick.dir === 1 ? -104 + u * (vw + 225) : vw + 18 - u * (vw + 225);
        if (mobyDick.elapsed >= mobyDick.duration) {
          mobyDick.active = false;
          mobyDick.timer = 46;
        }
      }

      // 2. Timed Background Mermaid Shadow (every 56s)
      if (!mermaid.active) {
        mermaid.timer -= dt;
        if (mermaid.timer <= 0) {
          mermaid.active = true;
          mermaid.elapsed = 0;
          mermaid.dir = mermaid.dir === 1 ? -1 : 1;
          mermaid.yFrac = 0.18 + Math.random() * 0.2;
          mermaid.x = mermaid.dir === 1 ? -40 : vw + 12;
        }
      } else {
        mermaid.elapsed += dt;
        const u = mermaid.elapsed / mermaid.duration;
        mermaid.x = mermaid.dir === 1 ? -40 + u * (vw + 90) : vw + 12 - u * (vw + 90);
        if (Math.random() < dt * 4.5) {
          sparkles.push({
            x: mermaid.x + (mermaid.dir === 1 ? 6 : 22),
            y: Math.round(vh * mermaid.yFrac) + 5 + Math.sin(timeSec * 2) * 4,
            vy: -4 - Math.random() * 4,
            life: 1,
            color: '#9bf3ff',
          });
        }
        if (mermaid.elapsed >= mermaid.duration) {
          mermaid.active = false;
          mermaid.timer = 56;
        }
      }

      // 3. Timed Blue-Shirt Crab (Mr. Krabs nod, scuttles on seabed every 28s)
      if (!crab.active) {
        crab.timer -= dt;
        if (crab.timer <= 0) {
          crab.active = true;
          crab.elapsed = 0;
          crab.dir = crab.dir === 1 ? -1 : 1;
          crab.x = crab.dir === 1 ? -20 : vw + 6;
        }
      } else {
        crab.elapsed += dt;
        const u = crab.elapsed / crab.duration;
        let posU: number;
        if (u < 0.36) {
          posU = (u / 0.36) * 0.42;
        } else if (u < 0.56) {
          posU = 0.42;
        } else {
          posU = 0.42 + ((u - 0.56) / 0.44) * 0.58;
        }
        const span = vw + 32;
        crab.x = crab.dir === 1 ? -20 + posU * span : vw + 8 - posU * span;
        if (crab.elapsed >= crab.duration) {
          crab.active = false;
          crab.timer = 28;
        }
      }

      // 4. Timed Pixel Octopus (every 34s)
      if (!octopus.active) {
        octopus.timer -= dt;
        if (octopus.timer <= 0) {
          octopus.active = true;
          octopus.elapsed = 0;
          octopus.dir = octopus.dir === 1 ? -1 : 1;
          octopus.x = octopus.dir === 1 ? -22 : vw + 6;
          octopus.y = floorY - 36;
        }
      } else {
        octopus.elapsed += dt;
        const u = octopus.elapsed / octopus.duration;
        const span = vw + 36;
        octopus.x = octopus.dir === 1 ? -22 + u * span : vw + 12 - u * span;
        octopus.y =
          floorY - 34 - Math.sin(u * Math.PI) * Math.min(30, vh * 0.2) + Math.sin(timeSec * 3.4) * 3;
        if (octopus.elapsed >= octopus.duration) {
          octopus.active = false;
          octopus.timer = 34;
        }
      }

      // 5. Focus-Mode Exclusive Large Pixel Shark + 3 Remoras — every 40 seconds!
      if (mode === 'focus') {
        if (!shark.active) {
          shark.cooldown -= dt;
          if (shark.cooldown <= 0) {
            shark.active = true;
            shark.elapsed = 0;
            shark.dir = shark.dir === 1 ? -1 : 1;
            shark.yFrac = shark.dir === 1 ? 0.08 + Math.random() * 0.09 : 0.68 + Math.random() * 0.08;
            shark.x = shark.dir === 1 ? -96 : vw + 22;
          }
        } else {
          shark.elapsed += dt;
          const u = shark.elapsed / shark.duration;
          shark.x = shark.dir === 1 ? -96 + u * (vw + 210) : vw + 22 - u * (vw + 210);
          if (shark.elapsed >= shark.duration) {
            shark.active = false;
            shark.cooldown = 40;
          }
        }

        // 6. Focus-Mode Exclusive Roaming Scuba Diver
        if (!diver.active) {
          diver.timer -= dt;
          if (diver.timer <= 0) {
            diver.active = true;
            diver.elapsed = 0;
            diver.feedAcc = 0;
            diver.bubbleAcc = 0;
            diver.waypoints = buildDiverRoute(diver.routeIdx);
            diver.routeIdx += 1;
            const first = diver.waypoints[0]!;
            diver.x = first.x;
            diver.y = -22;
            diver.dir = first.x < vw * 0.5 ? 1 : -1;
          }
        } else {
          diver.elapsed += dt;
          const u = diver.elapsed / diver.duration;
          const pts = diver.waypoints;
          const first = pts[0]!;
          const last = pts[pts.length - 1]!;
          const prevX = diver.x;

          if (u < 0.12) {
            const p = 1 - Math.pow(1 - u / 0.12, 2.2);
            diver.x = first.x;
            diver.y = -22 + p * (first.y + 22);
          } else if (u < 0.88 && pts.length >= 2) {
            const tourU = (u - 0.12) / 0.76;
            const segCount = pts.length - 1;
            const segFloat = tourU * segCount;
            const segIdx = Math.min(segCount - 1, Math.floor(segFloat));
            const localT = segFloat - segIdx;
            const eased = localT * localT * (3 - 2 * localT);
            const a = pts[segIdx]!;
            const b = pts[segIdx + 1]!;
            diver.x = a.x + (b.x - a.x) * eased;
            diver.y = a.y + (b.y - a.y) * eased;

            const moveDx = diver.x - prevX;
            if (Math.abs(moveDx) > 0.08) {
              diver.dir = moveDx > 0 ? 1 : -1;
            }

            diver.feedAcc += dt;
            if (diver.feedAcc >= 1.15) {
              diver.feedAcc = 0;
              const handX = diver.dir === 1 ? diver.x + 23 : diver.x + 1;
              const handY = diver.y + 6;
              for (let i = 0; i < 4; i += 1) {
                foods.push({
                  x: handX + (Math.random() - 0.5) * 14,
                  y: handY + (Math.random() - 0.5) * 5,
                  vy: 5.5 + Math.random() * 4.5,
                  color: i % 2 === 0 ? '#ffd166' : '#ff9f43',
                });
              }
            }
          } else {
            const p = Math.pow((u - 0.88) / 0.12, 1.9);
            diver.x = last.x + diver.dir * 16 * p;
            diver.y = last.y - p * (last.y + 26);
          }

          diver.bubbleAcc += dt;
          if (diver.bubbleAcc >= 0.3 && diver.y > 4) {
            diver.bubbleAcc = 0;
            bubbles.push({
              x: diver.x + (diver.dir === 1 ? 18 : 6),
              y: diver.y + 3,
              vy: 15 + Math.random() * 9,
              size: Math.random() > 0.5 ? 2 : 1,
              wobble: Math.random() * 6,
            });
          }

          if (diver.elapsed >= diver.duration) {
            diver.active = false;
            diver.timer = 34;
          }
        }
      }

      chestTimer += dt * pace;
      const chestCycle = chestTimer % 7;
      chestOpen = chestCycle > 3.6 && chestCycle < 5.6;
      clamOpen = (chestTimer + 2.4) % 9 > 4.6;
      if (chestOpen && Math.random() < dt * 7) {
        const chestX = Math.round(vw * (mode === 'focus' ? 0.225 : 0.2));
        bubbles.push({
          x: chestX + 5 + Math.random() * 4,
          y: floorY - 3,
          vy: 16 + Math.random() * 12,
          size: Math.random() > 0.45 ? 2 : 1,
          wobble: Math.random() * 6,
        });
      }

      if (Math.random() < dt * (playingRef.current ? 4.8 : 2.2)) {
        const leftSide = Math.random() > 0.42;
        bubbles.push({
          x: Math.round(vw * (leftSide ? 0.036 : 0.955)) + (Math.random() - 0.5) * 4,
          y: floorY,
          vy: 14 + Math.random() * 12,
          size: Math.random() > 0.65 ? 2 : 1,
          wobble: Math.random() * 6,
        });
      }

      if (houseBounds.spongebob && Math.random() < dt * 0.9) {
        bubbles.push({
          x: houseBounds.spongebob.x + 18,
          y: houseBounds.spongebob.y + 7,
          vy: 11 + Math.random() * 6,
          size: 1,
          wobble: Math.random() * 6,
        });
      }

      if (patrickLift > 0) patrickLift = Math.max(0, patrickLift - dt);

      for (let i = notes.length - 1; i >= 0; i -= 1) {
        const n = notes[i]!;
        n.y -= n.vy * dt;
        n.x += Math.sin(timeSec * 4 + n.phase) * 5 * dt;
        n.life -= dt;
        if (n.life <= 0) notes.splice(i, 1);
      }

      for (let i = sparkles.length - 1; i >= 0; i -= 1) {
        const sp = sparkles[i]!;
        sp.y += sp.vy * dt;
        sp.life -= dt * 0.9;
        if (sp.life <= 0) sparkles.splice(i, 1);
      }

      for (let i = foods.length - 1; i >= 0; i -= 1) {
        const fl = foods[i]!;
        fl.y += fl.vy * dt;
        fl.x += Math.sin(timeSec * 3 + i) * 3 * dt;
        if (fl.y > floorY + 2) foods.splice(i, 1);
      }

      const diverFeedingNow =
        mode === 'focus' &&
        diver.active &&
        diver.elapsed > diver.duration * 0.1 &&
        diver.elapsed < diver.duration * 0.88;
      const diverCx = diver.x + 12;
      const diverCy = diver.y + 6;

      for (const f of fish) {
        f.animPhase += dt * (playingRef.current ? 6.5 : 3.2);

        if (foods.length > 0) {
          let bestIdx = -1;
          let bestD = 120;
          for (let i = 0; i < foods.length; i += 1) {
            const fl = foods[i]!;
            const d = Math.hypot(fl.x - f.x, fl.y - f.y);
            if (d < bestD) {
              bestD = d;
              bestIdx = i;
            }
          }
          if (bestIdx >= 0) {
            const fl = foods[bestIdx]!;
            const dx = fl.x - f.x;
            const dy = fl.y - f.y;
            f.dir = dx >= 0 ? 1 : -1;
            f.x += (dx / Math.max(1, bestD)) * f.baseSpeed * 1.55 * dt;
            f.y += (dy / Math.max(1, bestD)) * f.baseSpeed * 1.3 * dt;
            if (bestD < 7) {
              foods.splice(bestIdx, 1);
              bubbles.push({ x: f.x, y: f.y, vy: 14, size: 1, wobble: Math.random() * 6 });
            }
            continue;
          }
        }

        if (diverFeedingNow) {
          const distToDiver = Math.hypot(diverCx - f.x, diverCy - f.y);
          if (distToDiver < 230) {
            const orbitAng = timeSec * f.orbitSpeed + f.orbitAngleOffset;
            const tx = diverCx + Math.cos(orbitAng) * f.orbitRadius;
            const ty = Math.max(
              14,
              Math.min(floorY - 22, diverCy + Math.sin(orbitAng) * (f.orbitRadius * 0.65))
            );
            const dx = tx - f.x;
            const dy = ty - f.y;
            const d = Math.hypot(dx, dy);
            if (Math.abs(dx) > 1.2) {
              f.dir = dx >= 0 ? 1 : -1;
            }
            const steerSpeed = f.baseSpeed * 1.6;
            f.x += (dx / Math.max(1, d)) * Math.min(d, steerSpeed * dt);
            f.y += (dy / Math.max(1, d)) * Math.min(d, steerSpeed * dt);
            continue;
          }
        }

        f.x += f.baseSpeed * f.dir * dt * pace;
        f.y += Math.sin(timeSec * 1.5 + f.bobPhase) * f.bobAmp * dt * pace;

        if (f.y < 14) f.y = 14;
        if (f.y > floorY - 22) f.y = floorY - 22;

        if (f.x > vw + 18) {
          f.dir = -1;
          f.y = 16 + Math.random() * Math.max(22, floorY - 42);
        } else if (f.x < -18) {
          f.dir = 1;
          f.y = 16 + Math.random() * Math.max(22, floorY - 42);
        }
      }

      const baseBubbleCount = mode === 'focus' ? 24 : 16;
      for (let i = bubbles.length - 1; i >= 0; i -= 1) {
        const b = bubbles[i]!;
        b.y -= b.vy * dt * pace;
        b.x += Math.sin(timeSec * 3.2 + b.wobble) * 4 * dt;
        if (b.y < 7) {
          if (bubbles.length > baseBubbleCount) {
            bubbles.splice(i, 1);
          } else {
            b.y = floorY;
            b.x = Math.random() * vw;
          }
        }
      }
    };

    if (reducedMotion) {
      render(0);
      return () => {
        ro.disconnect();
        canvas.removeEventListener('click', onClick);
      };
    }

    let rafId = 0;
    let lastNow = 0;

    const tick = (now: number): void => {
      if (document.hidden) {
        lastNow = 0;
        rafId = 0;
        return;
      }

      if (document.documentElement.dataset.axeCleave === 'true') {
        lastNow = now;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const dt = lastNow > 0 ? Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000)) : 0.016;
      lastNow = now;
      const timeSec = now / 1000;

      update(dt, timeSec);
      render(timeSec);

      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibility = (): void => {
      if (!document.hidden && rafId === 0) {
        lastNow = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener('click', onClick);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [mode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        imageRendering: 'pixelated',
      }}
    />
  );
};
