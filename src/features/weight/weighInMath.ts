/** Pure helpers behind the weigh-in sheet, kept apart so the unit/precision rules are unit-testable. */
import type { DayKey, UnitsPref } from '@/db/types'
import { fromDisplayWeight, isPlausibleKg, roundTo, toDisplayWeight, type TrendPoint } from '@/domain'
import { parseDecimal } from '@/components/NumberField'

export const unitLabel = (units: UnitsPref): 'kg' | 'lb' => (units === 'imperial' ? 'lb' : 'kg')

/** What the field shows for a stored kg: one decimal in display units ("80.5"). */
export const weightText = (kg: number, units: UnitsPref): string => roundTo(toDisplayWeight(kg, units), 1).toFixed(1)

/**
 * The trend as of the day BEFORE `date` (or the first trend if the date precedes all readings).
 * Strictly before, so re-weighing a day is judged against the trend without that day's own reading.
 */
export function referenceTrend(series: readonly TrendPoint[], date: DayKey): number | null {
  let ref: number | null = null
  for (const point of series) {
    if (point.date < date) ref = point.trend
    else break
  }
  return ref ?? series[0]?.trend ?? null
}

export interface WeightDraft {
  text: string
  units: UnitsPref
  /**
   * Set after a unit toggle: the kg the user actually meant. "80.5 kg" shown as "177.5 lb" is really
   * 177.47 lb, so reading the text back would drift the stored kg; the exact value is kept until the
   * user edits the text again.
   */
  exactKg: number | null
}

/** kg to save, or null when the field can't be read as a plausible weight. */
export function draftKg(draft: WeightDraft): number | null {
  const kg = draft.exactKg ?? (() => {
    const value = parseDecimal(draft.text)
    return value === null ? null : fromDisplayWeight(value, draft.units)
  })()
  return kg !== null && isPlausibleKg(kg) ? kg : null
}

/** Switch the display unit, converting what is typed. An unreadable field just changes unit. */
export function switchUnits(draft: WeightDraft, to: UnitsPref): WeightDraft {
  if (draft.units === to) return draft
  const parsed = parseDecimal(draft.text)
  const exact = draft.exactKg ?? (parsed === null ? null : fromDisplayWeight(parsed, draft.units))
  if (exact === null) return { text: '', units: to, exactKg: null }
  return { text: weightText(exact, to), units: to, exactKg: exact }
}
