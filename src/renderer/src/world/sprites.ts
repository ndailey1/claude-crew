import type { Palette } from './palette'

// Legend: . transparent, 0-3 palette shades (light→dark), a accent, s skin, h hair,
// p pants, g leaf, G dark leaf, w wood, W dark wood
type Grid = string[]

const HEAD_FRONT = [
  '................',
  '.....333333.....',
  '....3aaaaaa3....',
  '...3aaa00aaa3...',
  '...3aaaaaaaa3...',
  '...3333333333...',
  '...3hssssssh3...',
  '...3s3ssss3s3...',
  '...3ssssssss3...',
  '....3ssssss3....'
]

const HEAD_BACK = [
  '................',
  '.....333333.....',
  '....3aaaaaa3....',
  '...3aaaaaaaa3...',
  '...3aaaaaaaa3...',
  '...3333333333...',
  '...3hhhhhhhh3...',
  '...3hhhhhhhh3...',
  '...3hhhhhhhh3...',
  '....3hhhhhh3....'
]

const HEAD_SIDE = [
  '................',
  '.....333333.....',
  '....3aaaaaa3....',
  '...3aaaaaaaa3...',
  '..3aaaaaaaaa3...',
  '.3333333333333..',
  '...3sshhhhhh3...',
  '...3s3shhhhh3...',
  '...3sssshhhh3...',
  '....3sssshh3....'
]

const BODY_FRONT = ['...3aa3333aa3...', '..3saaaaaaaas3..', '..3saaaaaaaas3..']
const BODY_BACK = ['...3aaaaaaaa3...', '..3saaaaaaaas3..', '..3saaaaaaaas3..']
const BODY_SIDE = ['.....3aaaa3.....', '.....3asaa3.....', '.....3asaa3.....']

const LEGS_STAND = ['...33pppppp33...', '....3pp..pp3....', '....333..333....']
const LEGS_STEP = ['...33pppppp33...', '....333..pp3....', '.........333....']
const LEGS_SIDE_STAND = ['.....3pppp3.....', '.....3pppp3.....', '.....333333.....']
const LEGS_SIDE_STEP = ['.....3pppp3.....', '....3pp33pp3....', '....333..333....']

export const SPRITES = {
  down: [...HEAD_FRONT, ...BODY_FRONT, ...LEGS_STAND],
  downStep: [...HEAD_FRONT, ...BODY_FRONT, ...LEGS_STEP],
  up: [...HEAD_BACK, ...BODY_BACK, ...LEGS_STAND],
  upStep: [...HEAD_BACK, ...BODY_BACK, ...LEGS_STEP],
  left: [...HEAD_SIDE, ...BODY_SIDE, ...LEGS_SIDE_STAND],
  leftStep: [...HEAD_SIDE, ...BODY_SIDE, ...LEGS_SIDE_STEP],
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
  tree: [
    '.....GGGGGG.....',
    '...GGggggggGG...',
    '..GgggggggggGG..',
    '.GgggggggggggGG.',
    '.GgggggggggggGG.',
    'GggggggggggggGGG',
    'GggggggggggggGGG',
    '.GgggggggggGGGG.',
    '.GGgggggggGGGGG.',
    '..GGGGGGGGGGGG..',
    '....GGGGGGGG....',
    '......3WW3......',
    '......3WW3......',
    '......3WW3......',
    '.....33WW33.....',
    '................'
  ],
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
    '30000000000003',
    '.333330033333.',
    '......303.....',
    '.......3......'
  ]
} satisfies Record<string, Grid>

export type Emote = '!' | '?' | '♪' | '…' | 'z'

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
  ]
}

export type SpriteName = keyof typeof SPRITES

function colorFor(ch: string, pal: Palette, accent: string): string | null {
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
    case 's':
      return pal.skin
    case 'h':
      return pal.hair
    case 'p':
      return pal.pants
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
  mirror = false
): HTMLCanvasElement {
  const cacheKey = `${key}|${pal.name}|${accent}|${mirror}`
  const hit = cache.get(cacheKey)
  if (hit) return hit
  const w = grid[0].length
  if (grid.some((row) => row.length !== w)) throw new Error(`Sprite "${key}" has ragged rows`)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = grid.length
  const ctx = canvas.getContext('2d')!
  grid.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const color = colorFor(row[x], pal, accent)
      if (!color) continue
      ctx.fillStyle = color
      ctx.fillRect(mirror ? w - 1 - x : x, y, 1, 1)
    }
  })
  cache.set(cacheKey, canvas)
  return canvas
}
