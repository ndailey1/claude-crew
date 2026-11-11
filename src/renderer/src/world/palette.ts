export interface RoomTheme {
  floor: string
  floorLine: string
  wall: string
  wallDark: string
}

export interface Palette {
  name: string
  shades: [string, string, string, string]
  skin: string
  hair: string
  // Skin tones and hair colours the crew is drawn in; each character keeps its own.
  skins: string[]
  hairs: string[]
  pants: string
  leaf: string
  leafDark: string
  wood: string
  woodDark: string
  floor: string
  floorLine: string
  wall: string
  wallDark: string
  sky: string
  rug: string
  rugDark: string
  rugLight: string
  board: string
  metal: string
  screenOff: string
  screenOn: string
  led: string
  ledOff: string
  rack: string
  pcBody: string
  grass: string
  // The CEO's and the Owner's sprite colours.
  ceo: string
  owner: string
  pongTable: string
  brand: string
  brandDark: string
  boss: string
  // Outside the building: lawn, its tufts, the front path; the tops of thick walls; the
  // building's outer face (with its windows); the corridor carpet.
  ground: string
  groundDark: string
  path: string
  pathDark: string
  wallTop: string
  facade: string
  facadeDark: string
  runner: string
  runnerEdge: string
  // Lighter and darker tones of the materials above, for shading.
  groundLight: string
  pathEdge: string
  woodLight: string
  wallTopLight: string
  wallTopDark: string
  facadeLight: string
  // Translucent washes for soft shadows and highlights; null in the four-shade palettes,
  // which keep to their four colours.
  shadow: string | null
  shine: string | null
  accents: string[]
  books: string[]
  rooms: Record<string, RoomTheme>
}

function fourShade(name: string, s: [string, string, string, string]): Palette {
  return {
    name,
    shades: s,
    skin: s[0],
    hair: s[2],
    skins: [s[0]],
    hairs: [s[2]],
    pants: s[2],
    leaf: s[1],
    leafDark: s[2],
    wood: s[1],
    woodDark: s[2],
    floor: s[0],
    floorLine: s[1],
    wall: s[1],
    wallDark: s[2],
    sky: s[0],
    rug: s[1],
    rugDark: s[2],
    rugLight: s[0],
    board: s[0],
    metal: s[1],
    screenOff: s[2],
    screenOn: s[0],
    led: s[0],
    ledOff: s[2],
    rack: s[2],
    pcBody: s[1],
    grass: s[1],
    ceo: s[3],
    owner: s[1],
    pongTable: s[2],
    brand: s[2],
    brandDark: s[3],
    boss: s[1],
    ground: s[1],
    groundDark: s[2],
    path: s[0],
    pathDark: s[2],
    wallTop: s[3],
    facade: s[0],
    facadeDark: s[2],
    runner: s[2],
    runnerEdge: s[3],
    groundLight: s[0],
    pathEdge: s[2],
    woodLight: s[0],
    wallTopLight: s[2],
    wallTopDark: s[3],
    facadeLight: s[0],
    shadow: null,
    shine: null,
    accents: [s[1], s[2]],
    books: [s[1], s[2], s[0], s[1]],
    rooms: {}
  }
}

export const PALETTES: Palette[] = [
  {
    name: 'Color',
    shades: ['#fbf6e9', '#e5c48f', '#8a5a3b', '#2a2236'],
    skin: '#f5d0b0',
    hair: '#5a3a28',
    skins: ['#f5d0b0', '#e2b08a', '#b97a52', '#8d5a3b'],
    hairs: ['#5a3a28', '#3a2a24', '#8a5a2b', '#2a3350', '#6b3b2a', '#2f2a3a'],
    pants: '#3b4a7a',
    leaf: '#5ea24a',
    leafDark: '#2f6b3a',
    wood: '#b97c4a',
    woodDark: '#84522f',
    floor: '#f3e2c0',
    floorLine: '#dcc08e',
    wall: '#a9c7d9',
    wallDark: '#6f93ad',
    sky: '#bfe3f5',
    rug: '#c0504d',
    rugDark: '#8e3330',
    rugLight: '#e6a19a',
    board: '#fbfbf7',
    metal: '#b9c1c9',
    screenOff: '#2a3540',
    screenOn: '#a8e6cf',
    led: '#7cf08a',
    ledOff: '#2e4a35',
    rack: '#4a5566',
    pcBody: '#d8dde3',
    grass: '#8fd16f',
    ceo: '#30344d',
    owner: '#d97757',
    pongTable: '#2f8f5b',
    brand: '#d97757',
    brandDark: '#8a4a33',
    boss: '#f2c14e',
    ground: '#6cb24e',
    groundDark: '#3f7d3a',
    path: '#efdfb6',
    pathDark: '#cdb588',
    wallTop: '#5b4c6b',
    facade: '#c48a63',
    facadeDark: '#7d4f36',
    runner: '#5d78b0',
    runnerEdge: '#3f5487',
    groundLight: '#9bd36a',
    pathEdge: '#9b8360',
    woodLight: '#e0a86c',
    wallTopLight: '#7d6e8f',
    wallTopDark: '#3d3250',
    facadeLight: '#d9a27a',
    shadow: 'rgba(34, 22, 58, 0.24)',
    shine: 'rgba(255, 255, 255, 0.3)',
    accents: ['#e0483e', '#3e7be0', '#3fa65a', '#a45ad0', '#e89a2c', '#2bb5b0'],
    books: ['#e0483e', '#3e7be0', '#e8b83a', '#3fa65a', '#a45ad0'],
    rooms: {
      engineering: { wall: '#e3e8f0', wallDark: '#c3cbd8', floor: '#93a3bd', floorLine: '#7a8aa6' },
      research: { wall: '#f4ead6', wallDark: '#d8c6a4', floor: '#d8c3a0', floorLine: '#c2ab86' },
      product: { wall: '#f1ebf6', wallDark: '#d9cfe5', floor: '#c7b8da', floorLine: '#b3a2ca' },
      ops: { wall: '#e8eef0', wallDark: '#cbd6da', floor: '#aebfc4', floorLine: '#94a8ae' },
      design: { wall: '#fbeee3', wallDark: '#ead2bf', floor: '#b3d1b6', floorLine: '#8fb397' },
      hangout: { wall: '#f4ead6', wallDark: '#d8c6a4', floor: '#b97c4a', floorLine: '#84522f' },
      ceo: { wall: '#efe3d0', wallDark: '#d4c2a3', floor: '#8a5a38', floorLine: '#653f27' },
      briefing: { wall: '#f4ead6', wallDark: '#d8c6a4', floor: '#dcd8e2', floorLine: '#bdb8c9' },
      office: { wall: '#f4ead6', wallDark: '#d8c6a4', floor: '#ece3d6', floorLine: '#d8c9b6' },
      hall: { wall: '#f4ead6', wallDark: '#d8c6a4', floor: '#e4ddcf', floorLine: '#cfc5b2' },
      lobby: { wall: '#f4ead6', wallDark: '#d8c6a4', floor: '#f4efe4', floorLine: '#d9d0bf' }
    }
  },
  fourShade('Classic', ['#e0f8d0', '#88c070', '#346856', '#081820']),
  fourShade('Pocket', ['#e8e8e8', '#a8a8a8', '#585858', '#181818'])
]
