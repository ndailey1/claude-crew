import { CEO_ID, GUIDE_ID, type AgentInfo, type LookId } from '../../../shared/types'
import type { Palette } from './palette'

// Legend: . transparent, 0-3 palette shades (light→dark), a accent, A darker accent, s skin,
// S shaded skin, h hair, H lit hair, p pants, P shaded pants, g leaf, G dark leaf, w wood,
// W dark wood
type Grid = string[]

// A head is 10 rows: what's worn on top, then the face (or the back of the head). Side views
// face left and are mirrored for right.
interface Head {
  front: Grid
  back: Grid
  side: Grid
}

const FACE = ['...3hssssssh3...', '...3s3ssss3s3...', '...3SssssssS3...', '....3SssssS3....']
const NAPE = ['...3hhhhhhhh3...', '...3hhhhhhhh3...', '...3hhhhhhhh3...', '....3hhhhhh3....']
const PROFILE = ['...3sshhhhhh3...', '...3s3shhhhh3...', '...3sssshhhh3...', '....3sssshh3....']
// Hair in the accent colour.
const dyed = (rows: Grid): Grid => rows.map((r) => r.replaceAll('h', 'a'))

// The CEO's peaked cap; the crown is drawn on top of it.
const CEO: Head = {
  front: [
    '................',
    '.....333333.....',
    '....3aaaaaa3....',
    '...3aaa00aaa3...',
    '...3aaaaaaaa3...',
    '...3333333333...',
    ...FACE
  ],
  back: [
    '................',
    '.....333333.....',
    '....3aaaaaa3....',
    '...3aaaaaaaa3...',
    '...3aaaaaaaa3...',
    '...3333333333...',
    ...NAPE
  ],
  side: [
    '................',
    '.....333333.....',
    '....3aaaaaa3....',
    '...3aaaaaaaa3...',
    '..3aaaaaaaaa3...',
    '.3333333333333..',
    ...PROFILE
  ]
}

// Guide, the receptionist: a headset band in its colour, an earpiece and a mic by the mouth.
const GUIDE: Head = {
  front: [
    '................',
    '.....333333.....',
    '....3aaaaaa3....',
    '...3hhhhhhhh3...',
    '...3hhhhhhhh3...',
    '..33hhhhhhhh3...',
    '.3a3hssssssh3...',
    '.3a3s3ssss3s3...',
    '..3003ssssss3...',
    '....3000ss3.....'
  ],
  back: [
    '................',
    '.....333333.....',
    '....3aaaaaa3....',
    '...3hhhhhhhh3...',
    '...3hhhhhhhh3...',
    '...3hhhhhhhh33..',
    '...3hhhhhhhh3a3.',
    '...3hhhhhhhh3a3.',
    '...3hhhhhhhh33..',
    '....3hhhhhh3....'
  ],
  side: [
    '................',
    '.....333333.....',
    '....3aaaaaa3....',
    '...3hhhhhhhh3...',
    '...3hhhhhhhh3...',
    '...3hhhh33hh3...',
    '...3ssh3aa3h3...',
    '...3s3s3aa3h3...',
    '...3000s33hh3...',
    '....3sssshh3....'
  ]
}

// The Owner (the player): a short bob with a headband in their colour.
const OWNER: Head = {
  front: [
    '................',
    '.....333333.....',
    '....3hhhhhh3....',
    '...3hhhhhhhh3...',
    '...3aaaa0aaa3...',
    '...3hhhhhhhh3...',
    ...FACE
  ],
  back: [
    '................',
    '.....333333.....',
    '....3hhhhhh3....',
    '...3hhhhhhhh3...',
    '...3aaaaaaaa3...',
    '...3hhhhhhhh3...',
    ...NAPE
  ],
  side: [
    '................',
    '.....333333.....',
    '....3hhhhhh3....',
    '...3hhhhhhhh3...',
    '...3aaaaaaaa3...',
    '...3shhhhhhh3...',
    ...PROFILE
  ]
}

// Staff and contractors: bare-headed, so the managers' hats read as leads.
const STAFF: Head = {
  front: [
    '................',
    '................',
    '.....333333.....',
    '....3hhhhhh3....',
    '...3hhhhhhhh3...',
    '...3hhhhhhhh3...',
    ...FACE
  ],
  back: [
    '................',
    '................',
    '.....333333.....',
    '....3hhhhhh3....',
    '...3hhhhhhhh3...',
    '...3hhhhhhhh3...',
    ...NAPE
  ],
  side: [
    '................',
    '................',
    '.....333333.....',
    '....3hhhhhh3....',
    '...3hhhhhhhh3...',
    '...3shhhhhhh3...',
    ...PROFILE
  ]
}

const LOOK_HEADS: Record<LookId, Head> = {
  cap: {
    front: [
      '................',
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3a00aaaaa333.',
      '...3AAAAAAAAAAA3',
      '...3hssssssh333.',
      ...FACE.slice(1)
    ],
    back: [
      '................',
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '.333aaaaaaaa3...',
      '3AAAAAAAAAAA3...',
      '.333hhhhhhhh3...',
      ...NAPE.slice(1)
    ],
    side: [
      '................',
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '...3AAAAAAAA3...',
      ...PROFILE
    ]
  },
  beanie: {
    front: [
      '......3333......',
      '.....300003.....',
      '....3a3333a3....',
      '...3aaaaaaaa3...',
      '..3aAaAaAaAaA3..',
      '..3aAaAaAaAaA3..',
      ...FACE
    ],
    back: [
      '......3333......',
      '.....300003.....',
      '....3a3333a3....',
      '...3aaaaaaaa3...',
      '..3aAaAaAaAaA3..',
      '..3aAaAaAaAaA3..',
      ...NAPE
    ],
    side: [
      '.......3333.....',
      '......300003....',
      '....3aa3333a3...',
      '...3aaaaaaaa3...',
      '..3aAaAaAaAaA3..',
      '..3aAaAaAaAaA3..',
      ...PROFILE
    ]
  },
  headphones: {
    front: [
      '................',
      '....33333333....',
      '...3.333333.3...',
      '..3.3hhhhhh3.3..',
      '.333hhhhhhhh333.',
      '3aa3hhhhhhhh3aa3',
      '3aa3hssssssh3aa3',
      '3aa3s3ssss3s3aa3',
      '.333ssssssss333.',
      '....3ssssss3....'
    ],
    back: [
      '................',
      '....33333333....',
      '...3.333333.3...',
      '..3.3hhhhhh3.3..',
      '.333hhhhhhhh333.',
      '3aa3hhhhhhhh3aa3',
      '3aa3hhhhhhhh3aa3',
      '3aa3hhhhhhhh3aa3',
      '.333hhhhhhhh333.',
      '....3hhhhhh3....'
    ],
    side: [
      '................',
      '.....333333.....',
      '....3hhh33h3....',
      '...3hhhh33hh3...',
      '...3hhh3333h3...',
      '...3shh3aa3h3...',
      '...3sss3aa3h3...',
      '...3s3s3aa3h3...',
      '...3sss3333h3...',
      '....3sssshh3....'
    ]
  },
  glasses: {
    front: [
      '................',
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '...3aaaaaaaa3...',
      '...3assssssa3...',
      '..333003300333..',
      '...3s33ss33s3...',
      '....3ssssss3....'
    ],
    back: [
      '................',
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '...3aaaaaaaa3...',
      '...3aaaaaaaa3...',
      '...3aaaaaaaa3...',
      '...3saaaaaas3...',
      '....3ssssss3....'
    ],
    side: [
      '................',
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '...3saaaaaaa3...',
      '...3ssaaaaaa3...',
      '..30033333aa3...',
      '...3sssaaaaa3...',
      '....3sssaaa3....'
    ]
  },
  bun: {
    front: [
      '......3333......',
      '.....3aaaa3.....',
      '.....3a00a3.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '...3aaassaaa3...',
      ...dyed(FACE)
    ],
    back: [
      '......3333......',
      '.....3aaaa3.....',
      '.....3a00a3.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '...3aaaaaaaa3...',
      ...dyed(NAPE)
    ],
    side: [
      '.........333....',
      '........3aaa3...',
      '.....3333aaa3...',
      '....3aaaa003....',
      '...3aaaaaaaa3...',
      '...3saaaaaaa3...',
      ...dyed(PROFILE)
    ]
  },
  spiky: {
    front: [
      '..3....33....3..',
      '..33..3aa3..33..',
      '..3a33aaaa33a3..',
      '..3aaaaaaaaaa3..',
      '...3aaaaaaaa3...',
      '...3a3aa3aa3a3..',
      ...dyed(FACE)
    ],
    back: [
      '..3....33....3..',
      '..33..3aa3..33..',
      '..3a33aaaa33a3..',
      '..3aaaaaaaaaa3..',
      '...3aaaaaaaa3...',
      '...3aaaaaaaa3...',
      ...dyed(NAPE)
    ],
    side: [
      '........3..3....',
      '......33a33a3...',
      '....33aaaaaaa3..',
      '...3aaaaaaaaa33.',
      '..3aaaaaaaaaa3..',
      '...3saaaaaaa3...',
      ...dyed(PROFILE)
    ]
  },
  beret: {
    front: [
      '.........3......',
      '......333a333...',
      '...333aaaaaaa3..',
      '.33aaaaaaaaaaa3.',
      '3AAAAAAAAAAAA3..',
      '.333hhhhhhhh3...',
      ...FACE
    ],
    back: [
      '......3.........',
      '...333a333......',
      '..3aaaaaaa333...',
      '.3aaaaaaaaaaa33.',
      '..3AAAAAAAAAAAA3',
      '...3hhhhhhhh333.',
      ...NAPE
    ],
    side: [
      '.......3........',
      '....333a3333....',
      '...3aaaaaaaa3...',
      '..3aaaaaaaaaa3..',
      '..3AAAAAAAAAAA3.',
      '...3shhhhhhh33..',
      ...PROFILE
    ]
  },
  hood: {
    front: [
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '..3aaaaaaaaaa3..',
      '..3aA333333Aa3..',
      '..3a3ssssss3a3..',
      '..3a3s3ss3s3a3..',
      '..3a3ssssss3a3..',
      '..3aa333333aa3..'
    ],
    back: [
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3aaaAaaaa3...',
      '..3aaaaAaaaaa3..',
      '..3aaaaAaaaaa3..',
      '..3aaaaAaaaaa3..',
      '..3aaaaAaaaaa3..',
      '..3aaaaaaaaaa3..',
      '...3aaaaaaaa3...'
    ],
    side: [
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '...3aaaaaaaa3...',
      '..3aaaaaaaaaa3..',
      '..3333aaaaaaa3..',
      '...3s3aaaaaa3...',
      '...3s3aaaaaa3...',
      '...3ss3aaaaa3...',
      '....33aaaaaa3...'
    ]
  },
  tophat: {
    front: [
      '.....333333.....',
      '.....3aaaa3.....',
      '.....3aaaa3.....',
      '.....3AAAA3.....',
      '.....3aaaa3.....',
      '..333333333333..',
      ...FACE
    ],
    back: [
      '.....333333.....',
      '.....3aaaa3.....',
      '.....3aaaa3.....',
      '.....3AAAA3.....',
      '.....3aaaa3.....',
      '..333333333333..',
      ...NAPE
    ],
    side: [
      '.....333333.....',
      '.....3aaaa3.....',
      '.....3aaaa3.....',
      '.....3AAAA3.....',
      '.....3aaaa3.....',
      '.3333333333333..',
      ...PROFILE
    ]
  },
  cowboy: {
    front: [
      '................',
      '.....33..33.....',
      '....3aa33aa3....',
      '3...3aaaaaa3...3',
      '3a333AAAAAA333a3',
      '.3aaaaaaaaaaaa3.',
      '..3333ssss3333..',
      ...FACE.slice(1)
    ],
    back: [
      '................',
      '.....33..33.....',
      '....3aa33aa3....',
      '3...3aaaaaa3...3',
      '3a333AAAAAA333a3',
      '.3aaaaaaaaaaaa3.',
      '..3333hhhh3333..',
      ...NAPE.slice(1)
    ],
    side: [
      '................',
      '.....333333.....',
      '....3aaaaaa3....',
      '....3aaaaaa3....',
      '.33333AAAAAA333.',
      '3aaaaaaaaaaaaa3.',
      '.3333hhhhhh333..',
      ...PROFILE.slice(1)
    ]
  },
  mohawk: {
    front: [
      '.......33.......',
      '......3aa3......',
      '......3aa3......',
      '....333aa333....',
      '...3hh3aa3hh3...',
      '...3hhh33hhh3...',
      ...FACE
    ],
    back: [
      '.......33.......',
      '......3aa3......',
      '......3aa3......',
      '....333aa333....',
      '...3hh3aa3hh3...',
      '...3hh3aa3hh3...',
      '...3hh3aa3hh3...',
      '...3hhh33hhh3...',
      '...3hhhhhhhh3...',
      '....3hhhhhh3....'
    ],
    side: [
      '........3..3....',
      '......33a33a3...',
      '.....3aaaaaa3...',
      '....3hhhhhhh3...',
      '...3hhhhhhhh3...',
      '...3shhhhhhh3...',
      ...PROFILE
    ]
  },
  bow: {
    front: [
      '...333....333...',
      '...3aa3333aa3...',
      '...3aaaAAaaa3...',
      '...3aa3333aa3...',
      '...333hhhh333...',
      '...3hhhhhhhh3...',
      ...FACE
    ],
    back: [
      '...333....333...',
      '...3aa3333aa3...',
      '...3aaaAAaaa3...',
      '...3aa3333aa3...',
      '...333hhhh333...',
      '...3hhhhhhhh3...',
      ...NAPE
    ],
    side: [
      '.......333......',
      '......3aa3......',
      '.....33AA3......',
      '....3hhaa3h3....',
      '...3hhh333hh3...',
      '...3shhhhhhh3...',
      ...PROFILE
    ]
  },
  viking: {
    front: [
      '.3............3.',
      '.33..333333..33.',
      '..303aaaaaa303..',
      '..30aaaaaaaa03..',
      '...3aaaaaaaa3...',
      '...3AAAAAAAA3...',
      ...FACE
    ],
    back: [
      '.3............3.',
      '.33..333333..33.',
      '..303aaaaaa303..',
      '..30aaaaaaaa03..',
      '...3aaaaaaaa3...',
      '...3AAAAAAAA3...',
      ...NAPE
    ],
    side: [
      '.....33.........',
      '.....303........',
      '......30333.....',
      '....3aa0aaa3....',
      '...3aaa0aaaa3...',
      '...3AAAAAAAA3...',
      ...PROFILE
    ]
  }
}

export type Look = LookId | 'staff' | 'ceo' | 'owner' | 'guide'

// Managers wear their own look; the CEO always wears the cap and crown, Guide its headset; staff and contractors
// share the plain one.
export const lookOf = (agent: { id: string; kind: AgentInfo['kind']; look?: LookId }): Look =>
  agent.id === CEO_ID
    ? 'ceo'
    : agent.id === GUIDE_ID
      ? 'guide'
      : agent.kind === 'manager' && agent.look
        ? agent.look
        : 'staff'

// Front and back views alternate two steps with the legs swapped; side views use one step,
// mirrored for walking right.
export type Pose =
  'down' | 'downStep' | 'downStep2' | 'up' | 'upStep' | 'upStep2' | 'left' | 'leftStep'

const BODY_FRONT = ['...3aa3333aa3...', '..3saaaaaaaas3..', '..3SAAAAAAAAS3..']
const BODY_BACK = ['...3aaaaaaaa3...', '..3saaaaaaaas3..', '..3SAAAAAAAAS3..']
const BODY_SIDE = ['.....3aaaa3.....', '.....3asaa3.....', '.....3ASAA3.....']

const LEGS_STAND = ['...33pppppp33...', '....3pP..pP3....', '....333..333....']
const LEGS_STEP = ['...33pppppp33...', '....333..pP3....', '.........333....']
// Only the legs swap sides, so a hat worn to one side stays on that side.
const LEGS_STEP2 = LEGS_STEP.map((row) => [...row].reverse().join(''))
const LEGS_SIDE_STAND = ['.....3pppp3.....', '.....3ppPP3.....', '.....333333.....']
const LEGS_SIDE_STEP = ['.....3pppp3.....', '....3pP33pP3....', '....333..333....']

// A glint on the topmost stretch of hair.
const lit = (rows: Grid): Grid => {
  const at = rows.findIndex((r) => r.includes('hhhh'))
  return rows.map((r, i) => (i === at ? r.replace('hhhh', 'hHHh') : r))
}

const figure = (head: Head): Record<Pose, Grid> => {
  const [front, back, side] = [lit(head.front), lit(head.back), lit(head.side)]
  return {
    down: [...front, ...BODY_FRONT, ...LEGS_STAND],
    downStep: [...front, ...BODY_FRONT, ...LEGS_STEP],
    downStep2: [...front, ...BODY_FRONT, ...LEGS_STEP2],
    up: [...back, ...BODY_BACK, ...LEGS_STAND],
    upStep: [...back, ...BODY_BACK, ...LEGS_STEP],
    upStep2: [...back, ...BODY_BACK, ...LEGS_STEP2],
    left: [...side, ...BODY_SIDE, ...LEGS_SIDE_STAND],
    leftStep: [...side, ...BODY_SIDE, ...LEGS_SIDE_STEP]
  }
}

// Every character pose, by look.
export const FIGURES = Object.fromEntries(
  Object.entries({ ...LOOK_HEADS, staff: STAFF, ceo: CEO, owner: OWNER, guide: GUIDE }).map(
    ([look, head]) => [look, figure(head)]
  )
) as Record<Look, Record<Pose, Grid>>

export const SPRITES = {
  plant: [
    '................',
    '................',
    '......G..G......',
    '....G.gG.gG.G...',
    '...Ggg.GggG.gG..',
    '..GgggGgggGgggG.',
    '..GggGgggGgggGG.',
    '...GGgggGggGGG..',
    '....GGGGGGGGG...',
    '.....WWWWWWW....',
    '....3wwwwwww3...',
    '....3wwwwwww3...',
    '.....3wwwww3....',
    '.....3wwwww3....',
    '......33333.....',
    '................'
  ],
  // Marks an idle manager on the map overview.
  lead: ['..33..', '.3aa3.', '3aaaa3', '.3aa3.', '..33..'],
  bubble: [
    '.333333333333.',
    '30000000000003',
    '30000000000003',
    '30000000000003',
    '30000000000003',
    '30000000000003',
    '30000000000003',
    '30000000000003',
    '30000000000003',
    '31111111111113',
    '.333330033333.',
    '......303.....',
    '.......3......'
  ]
} satisfies Record<string, Grid>

// 'fail' is the failed manager's "?", drawn red (its 'a' pixels take the red).
export type Emote = '!' | '?' | '♪' | '✓' | '…' | 'z' | '♥' | '‖' | '$' | '⌛' | 'fail'

export const EMOTES: Record<Emote, Grid> = {
  '!': [
    '...33...',
    '...33...',
    '...33...',
    '...33...',
    '...33...',
    '........',
    '...33...',
    '...33...'
  ],
  '?': [
    '..3333..',
    '.33..33.',
    '.....33.',
    '....33..',
    '...33...',
    '........',
    '...33...',
    '...33...'
  ],
  // A finished task, in the accent (the palette's LED green).
  '✓': [
    '.....333',
    '....3aa3',
    '3..3aa3.',
    '33.3a3..',
    '3a3aa3..',
    '.3aa3...',
    '..33....',
    '........'
  ],
  '♪': [
    '....333.',
    '....3.33',
    '....3...',
    '....3...',
    '..333...',
    '.3333...',
    '.333....',
    '........'
  ],
  '…': [
    '........',
    '........',
    '........',
    '........',
    '........',
    '33.33.33',
    '33.33.33',
    '........'
  ],
  z: [
    '........',
    '..33333.',
    '.....3..',
    '....3...',
    '...3....',
    '..33333.',
    '........',
    '........'
  ],
  '♥': [
    '........',
    '.33.33..',
    '3333333.',
    '3333333.',
    '.33333..',
    '..333...',
    '...3....',
    '........'
  ],
  '‖': [
    '........',
    '.33..33.',
    '.33..33.',
    '.33..33.',
    '.33..33.',
    '.33..33.',
    '.33..33.',
    '........'
  ],
  // An empty "$": out of budget.
  $: [
    '...3....',
    '.33333..',
    '3..3....',
    '.333....',
    '...333..',
    '...3..3.',
    '.33333..',
    '...3....'
  ],
  '⌛': [
    '.333333.',
    '.3....3.',
    '..3..3..',
    '...33...',
    '...33...',
    '..3..3..',
    '.3.33.3.',
    '.333333.'
  ],
  fail: [
    '..aaaa..',
    '.aa..aa.',
    '.....aa.',
    '....aa..',
    '...aa...',
    '........',
    '...aa...',
    '...aa...'
  ]
}

export type SpriteName = keyof typeof SPRITES

// One step darker than the accent: the next palette shade when the accent is one (so the
// four-shade palettes keep four colours), otherwise the accent mixed toward the outline.
function darker(accent: string, pal: Palette): string {
  const i = pal.shades.indexOf(accent)
  if (i >= 0) return pal.shades[Math.min(3, i + 1)]
  return mix(accent, pal.shades[3], 0.35)
}

function mix(from: string, to: string, t: number): string {
  const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [a, b] = [rgb(from), rgb(to)]
  return `rgb(${a.map((v, i) => Math.round(v * (1 - t) + b[i] * t)).join(',')})`
}

// A steady number from a string, so a character's skin and hair never change.
function hash(text: string): number {
  let h = 7
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0
  return h
}

function colorFor(
  ch: string,
  pal: Palette,
  accent: string,
  skin: string,
  hair: string
): string | null {
  // The four-shade palettes have no spare tones for lit hair or shaded trousers.
  const soft = pal.shadow !== null
  switch (ch) {
    case '.':
      return null
    case '0':
    case '1':
    case '2':
    case '3':
      return pal.shades[Number(ch)]
    case 'a':
      return accent
    case 'A':
      return darker(accent, pal)
    case 's':
      return skin
    case 'S':
      return darker(skin, pal)
    case 'h':
      return hair
    case 'H':
      return soft ? mix(hair, pal.shades[0], 0.3) : hair
    case 'p':
      return pal.pants
    case 'P':
      return soft ? darker(pal.pants, pal) : pal.pants
    case 'g':
      return pal.leaf
    case 'G':
      return pal.leafDark
    case 'w':
      return pal.wood
    case 'W':
      return pal.woodDark
    default:
      throw new Error(`Unknown sprite pixel "${ch}"`)
  }
}

const cache = new Map<string, HTMLCanvasElement>()

export function bake(
  key: string,
  grid: Grid,
  pal: Palette,
  accent = pal.accents[0],
  mirror = false,
  // The character's skin tone (an index into SKIN_TONES), for figures.
  tone = 0
): HTMLCanvasElement {
  const cacheKey = `${key}|${pal.name}|${accent}|${mirror}|${tone}`
  const hit = cache.get(cacheKey)
  if (hit) return hit
  const w = grid[0].length
  if (grid.some((row) => row.length !== w)) throw new Error(`Sprite "${key}" has ragged rows`)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = grid.length
  const ctx = canvas.getContext('2d')!
  // The skin tone is the character's own choice. Hair follows from the look and colour, so it
  // varies over a crew and stays the same in every pose; the CEO, the Owner and Guide keep the
  // first.
  const look = key.split(':')[0]
  const fixed = look === 'ceo' || look === 'owner' || look === 'guide'
  const tint = fixed ? 0 : Math.max(0, pal.accents.indexOf(accent))
  const skin = pal.skins[tone % pal.skins.length]
  const hair = pal.hairs[fixed ? 0 : (tint + hash(look)) % pal.hairs.length]
  grid.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const color = colorFor(row[x], pal, accent, skin, hair)
      if (!color) continue
      ctx.fillStyle = color
      ctx.fillRect(mirror ? w - 1 - x : x, y, 1, 1)
    }
  })
  cache.set(cacheKey, canvas)
  return canvas
}
