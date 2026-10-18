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
    accents: [s[1], s[2]],
    books: [s[1], s[2], s[0], s[1]],
    rooms: {}
  }
}

export const PALETTES: Palette[] = [
  {
    name: 'Color',
    shades: ['#fbf6e9', '#e5c48f', '#8a5a3b', '#24192b'],
    skin: '#f6c89f',
    hair: '#5a3a28',
    pants: '#3b4a7a',
    leaf: '#6abf5e',
    leafDark: '#2e7d4f',
    wood: '#c98d52',
    woodDark: '#7a4a2a',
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
    ground: '#86c766',
    groundDark: '#5fa54d',
    path: '#e8dcbc',
    pathDark: '#c3ad84',
    wallTop: '#3a3247',
    facade: '#e2d3b8',
    facadeDark: '#9d8565',
    runner: '#5d78b0',
    runnerEdge: '#3f5487',
    accents: ['#e0483e', '#3e7be0', '#3fa65a', '#a45ad0', '#e89a2c', '#2bb5b0'],
    books: ['#e0483e', '#3e7be0', '#e8b83a', '#3fa65a', '#a45ad0'],
    rooms: {
      engineering: { wall: '#a9c7d9', wallDark: '#6f93ad', floor: '#f3e2c0', floorLine: '#dcc08e' },
      research: { wall: '#b9d6b0', wallDark: '#7fa577', floor: '#e9d3ad', floorLine: '#cfb07f' },
      product: { wall: '#d6c3e6', wallDark: '#9f86b8', floor: '#efe3f2', floorLine: '#d5c0dc' },
      ops: { wall: '#9aa3ad', wallDark: '#66707b', floor: '#d3d9de', floorLine: '#b3bcc4' },
      design: { wall: '#f2c6c2', wallDark: '#c98e88', floor: '#f6ead8', floorLine: '#e0cba9' },
      hangout: { wall: '#f2d48c', wallDark: '#c9a24f', floor: '#e9cfa6', floorLine: '#d2ad7c' },
      ceo: { wall: '#3b3550', wallDark: '#26213a', floor: '#6b4a5e', floorLine: '#5a3d4f' },
      briefing: { wall: '#b8c4cf', wallDark: '#86939f', floor: '#dfe5ea', floorLine: '#c3ccd4' },
      office: { wall: '#c9b8a6', wallDark: '#9c8670', floor: '#ece3d6', floorLine: '#d8c9b6' },
      hall: { wall: '#b9b0c4', wallDark: '#8a809a', floor: '#e4ddcf', floorLine: '#cfc5b2' },
      lobby: { wall: '#e6e1d6', wallDark: '#b3ab9a', floor: '#f4f1ea', floorLine: '#dfd8c8' }
    }
  },
  fourShade('Classic', ['#e0f8d0', '#88c070', '#346856', '#081820']),
  fourShade('Pocket', ['#e8e8e8', '#a8a8a8', '#585858', '#181818'])
]
