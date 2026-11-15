// The colour themes Settings offers.
export const THEMES = [
  { id: 'midnight', label: 'Midnight', swatch: '#8ea6ff' },
  { id: 'forest', label: 'Forest', swatch: '#7ee0b0' },
  { id: 'synthwave', label: 'Synthwave', swatch: '#ff6ec7' },
  { id: 'daylight', label: 'Daylight', swatch: '#4b63e6' }
] as const
export type ThemeId = (typeof THEMES)[number]['id']
