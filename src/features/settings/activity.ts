/**
 * Activity ladder (REPORT §9.3, FAO/WHO/UNU 2004 Table 5.3 anchored). The domain layer stores only the
 * multiplier (Profile.pal); these are the plain-language labels the pickers show.
 */
export interface ActivityLevel {
  pal: number
  label: string
  detail: string
}

export const ACTIVITY_LEVELS: readonly ActivityLevel[] = Object.freeze([
  { pal: 1.4, label: 'Mostly sitting', detail: 'Desk or home most of the day, little exercise' },
  { pal: 1.55, label: 'Lightly active', detail: 'Exercise 1 to 3 days a week' },
  { pal: 1.7, label: 'Moderately active', detail: 'Exercise 3 to 5 days a week' },
  { pal: 1.9, label: 'Very active', detail: 'Hard exercise 6 to 7 days a week' },
  { pal: 2.1, label: 'Extremely active', detail: 'Very hard training or a physical job' },
])

export const DEFAULT_ACTIVITY_PAL = 1.55

/** The ladder rung closest to a stored multiplier, so an imported 1.6 still shows a selection. */
export function nearestActivity(pal: number): ActivityLevel {
  const valid = Number.isFinite(pal) ? pal : DEFAULT_ACTIVITY_PAL
  return ACTIVITY_LEVELS.reduce((best, level) => (Math.abs(level.pal - valid) < Math.abs(best.pal - valid) ? level : best))
}
