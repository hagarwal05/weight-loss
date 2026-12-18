/** Time-of-day periods for the Home backdrop's hue shift (REPORT §8.3). */
export type HeroPeriod = 'dawn' | 'day' | 'dusk' | 'night'

export function heroPeriod(hour: number): HeroPeriod {
  const h = Number.isFinite(hour) ? ((Math.floor(hour) % 24) + 24) % 24 : 12
  if (h >= 5 && h < 10) return 'dawn'
  if (h >= 10 && h < 17) return 'day'
  if (h >= 17 && h < 20) return 'dusk'
  return 'night'
}
