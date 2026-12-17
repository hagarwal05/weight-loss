import type { MealItem, MealSlot } from './types'

export const MEAL_SLOTS: readonly MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack']

/**
 * Persistence-level sanity checks. NaN/Infinity would poison day totals and silently become `null`
 * in a JSON backup, so reject them at the door. Everything here throws RangeError/TypeError.
 */
export function assertFiniteAtLeast(value: unknown, min: number, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    throw new RangeError(`${label} must be a finite number >= ${min}`)
  }
}

export function assertSlot(slot: unknown): asserts slot is MealSlot {
  if (!MEAL_SLOTS.includes(slot as MealSlot)) throw new RangeError(`slot must be one of ${MEAL_SLOTS.join(', ')}`)
}

export function assertItems(items: unknown): asserts items is MealItem[] {
  if (!Array.isArray(items)) throw new TypeError('items must be an array')
  for (const item of items as MealItem[]) {
    if (typeof item?.name !== 'string' || item.name.trim() === '') throw new TypeError('every item needs a name')
    assertFiniteAtLeast(item.grams, 0, `${item.name} grams`)
    assertFiniteAtLeast(item.kcal, 0, `${item.name} kcal`)
    assertFiniteAtLeast(item.protein, 0, `${item.name} protein`)
    assertFiniteAtLeast(item.carbs, 0, `${item.name} carbs`)
    assertFiniteAtLeast(item.fat, 0, `${item.name} fat`)
  }
}

/** Independent copy of meal items (including the AI estimate block) so rows never share objects. */
export function cloneItems(items: readonly MealItem[]): MealItem[] {
  return items.map((item) => ({ ...item, ...(item.estimate ? { estimate: { ...item.estimate } } : {}) }))
}

export function sumKcal(items: readonly MealItem[]): number {
  return items.reduce((total, item) => total + item.kcal, 0)
}
