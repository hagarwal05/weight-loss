import { closeSheet, openSheet } from '@/app/sheets'
import type { DayKey, MealSlot } from '@/db/types'

/** Hand off to Search / Quick add: the AI sheets always leave a way to log the meal yourself. */
export function openManualEntry(context: { date?: DayKey | undefined; slot?: MealSlot | undefined }): void {
  closeSheet()
  // Let this sheet finish closing before the next one opens (one modal at a time).
  window.setTimeout(() => openSheet({ kind: 'search', ...(context.date ? { date: context.date } : {}), ...(context.slot ? { slot: context.slot } : {}) }), 200)
}
