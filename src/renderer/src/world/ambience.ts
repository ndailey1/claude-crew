// The time of day and the weather over the office. Day and night follow this computer's
// clock; the weather follows the Claude plan's allowance (clouds as it runs low, rain when it
// is used up), so a glance at the map says how things stand.

export type Weather = 'clear' | 'cloudy' | 'rain'

// How dark it is at an hour of the day (0 to 24), from 0 (daylight) to 1 (night): light from
// 7 to 17, dark from 21 to 5, and easing between through dusk and dawn.
export function darkness(hour: number): number {
  const h = ((hour % 24) + 24) % 24
  if (h >= 7 && h <= 17) return 0
  if (h >= 21 || h <= 5) return 1
  return h > 17 ? (h - 17) / 4 : (7 - h) / 2
}

// The weather for how much of the plan's allowance is used, as Claude reports it.
export const weatherFor = (status: string | undefined): Weather =>
  status === 'rejected' ? 'rain' : status === 'allowed_warning' ? 'cloudy' : 'clear'

export const clockHour = (now = new Date()): number => now.getHours() + now.getMinutes() / 60
