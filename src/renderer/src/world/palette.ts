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
  accents: string[]
  books: string[]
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
    accents: [s[1], s[2]],
    books: [s[1], s[2], s[0], s[1]]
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
    accents: ['#e0483e', '#3e7be0', '#3fa65a', '#a45ad0', '#e89a2c'],
    books: ['#e0483e', '#3e7be0', '#e8b83a', '#3fa65a', '#a45ad0']
  },
  fourShade('Classic', ['#e0f8d0', '#88c070', '#346856', '#081820']),
  fourShade('Pocket', ['#e8e8e8', '#a8a8a8', '#585858', '#181818'])
]
