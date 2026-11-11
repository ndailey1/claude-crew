// The weather over the office: it follows the Claude plan's allowance (clouds as it runs low,
// rain when it is used up), so a glance at the map says how things stand. The map itself is
// always in daylight.

export type Weather = 'clear' | 'cloudy' | 'rain'

// The weather for how much of the plan's allowance is used, as Claude reports it.
export const weatherFor = (status: string | undefined): Weather =>
  status === 'rejected' ? 'rain' : status === 'allowed_warning' ? 'cloudy' : 'clear'
