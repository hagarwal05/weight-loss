/**
 * Pure helpers for the diary: meal slots, building/scaling meal items, day totals. No React, no db.
 * Item numbers are rounded the way the AI draft rounds them (kcal whole, macros 1 decimal), so a
 * meal logged from a food and one from an AI draft add up the same way.
 */
import type { Food, Meal, MealItem, MealSlot, Portion } from '@/db/types'

export interface SlotDef {
  slot: MealSlot
  label: string
}

export const SLOTS: readonly SlotDef[] = [
  { slot: 'breakfast', label: 'Breakfast' },
  { slot: 'lunch', label: 'Lunch' },
  { slot: 'dinner', label: 'Dinner' },
  { slot: 'snack', label: 'Snacks' },
]

export const slotLabel = (slot: MealSlot): string => SLOTS.find((def) => def.slot === slot)?.label ?? 'Meal'

/**
 * The meal the user is most likely eating right now (they can change it before adding). Hours
 * before the day cutoff belong to yesterday, and nobody's breakfast is at 1 am, so those are a
 * snack; before 5 am is always a snack even with an early cutoff.
 */
export function defaultSlotFor(now: Date, cutoffHour = 3): MealSlot {
  const hour = now.getHours()
  if (hour < Math.max(cutoffHour, 5)) return 'snack'
  if (hour < 10) return 'breakfast'
  if (hour < 14) return 'lunch'
  if (hour < 17) return 'snack'
  if (hour < 21) return 'dinner'
  return 'snack'
}

const round0 = (n: number): number => Math.round(n)
const round1 = (n: number): number => Math.round(n * 10) / 10

export const MAX_GRAMS = 5000

export function clampGrams(grams: number): number {
  return Number.isFinite(grams) ? Math.min(MAX_GRAMS, Math.max(0, grams)) : 0
}

/** A meal item for `grams` of `food`; the numbers are a snapshot, so editing the food later leaves history alone. */
export function itemFromFood(food: Pick<Food, 'id' | 'name' | 'per100g'>, grams: number): MealItem {
  const g = clampGrams(grams)
  const per = food.per100g
  return {
    foodId: food.id ?? null,
    name: food.name,
    grams: round1(g),
    kcal: round0((per.kcal * g) / 100),
    protein: round1((per.protein * g) / 100),
    carbs: round1((per.carbs * g) / 100),
    fat: round1((per.fat * g) / 100),
  }
}

/** Kcal-only entry: no weight, so it can't be portion-scaled (the editor edits the kcal instead). */
export function quickItem(input: { name: string; kcal: number; protein?: number; carbs?: number; fat?: number }): MealItem {
  return {
    foodId: null,
    name: input.name.trim() || 'Quick add',
    grams: 0,
    kcal: round0(Math.max(0, input.kcal)),
    protein: round1(Math.max(0, input.protein ?? 0)),
    carbs: round1(Math.max(0, input.carbs ?? 0)),
    fat: round1(Math.max(0, input.fat ?? 0)),
  }
}

/** An item can be rescaled by weight only when it has one. */
export const isScalable = (item: MealItem): boolean => item.grams > 0

/**
 * The small line under an item's name: its weight, or "Quick add" for a calories-only entry. A quick add
 * left unnamed is already called "Quick add", so repeating it would print the same words twice.
 */
export function itemDetail(item: MealItem): string | null {
  if (isScalable(item)) return `${Math.round(item.grams * 10) / 10} g`
  return item.name === 'Quick add' ? null : 'Quick add'
}

/**
 * The item at a new weight: kcal and macros move proportionally, and an AI estimate keeps its
 * relative low/high width. Always scale from the ORIGINAL item (not the previous result), so a
 * stepper that goes up and back down lands exactly where it started.
 */
export function scaleItem(item: MealItem, newGrams: number): MealItem {
  if (!isScalable(item)) return item
  const grams = clampGrams(newGrams)
  const ratio = grams / item.grams
  const next: MealItem = {
    ...item,
    grams: round1(grams),
    kcal: round0(item.kcal * ratio),
    protein: round1(item.protein * ratio),
    carbs: round1(item.carbs * ratio),
    fat: round1(item.fat * ratio),
  }
  if (item.estimate) {
    next.estimate = {
      ...item.estimate,
      kcalLow: round0(item.estimate.kcalLow * ratio),
      kcalHigh: round0(item.estimate.kcalHigh * ratio),
      gramsLow: round0(item.estimate.gramsLow * ratio),
      gramsHigh: round0(item.estimate.gramsHigh * ratio),
    }
  }
  return next
}

/** Set an item's kcal directly (kcal-only entries); an AI range, if any, shifts with it. */
export function withKcal(item: MealItem, kcal: number): MealItem {
  const value = round0(Math.max(0, kcal))
  if (!item.estimate || item.kcal <= 0) return { ...item, kcal: value }
  const ratio = value / item.kcal
  return {
    ...item,
    kcal: value,
    estimate: { ...item.estimate, kcalLow: round0(item.estimate.kcalLow * ratio), kcalHigh: round0(item.estimate.kcalHigh * ratio) },
  }
}

export interface Totals {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export const EMPTY_TOTALS: Totals = { kcal: 0, protein: 0, carbs: 0, fat: 0 }

export function itemsTotals(items: readonly MealItem[]): Totals {
  const sum = items.reduce(
    (acc, item) => ({
      kcal: acc.kcal + item.kcal,
      protein: acc.protein + item.protein,
      carbs: acc.carbs + item.carbs,
      fat: acc.fat + item.fat,
    }),
    EMPTY_TOTALS,
  )
  return { kcal: round0(sum.kcal), protein: round0(sum.protein), carbs: round0(sum.carbs), fat: round0(sum.fat) }
}

export const mealsTotals = (meals: readonly Meal[]): Totals => itemsTotals(meals.flatMap((meal) => meal.items))

/**
 * Low/high kcal of an AI item. Shown only when it says something: a range narrower than 5 kcal or
 * 5 % of the value is rounding noise, and printing "299-301" would pretend to a precision it lacks.
 */
export function kcalRange(item: MealItem): { low: number; high: number } | null {
  const estimate = item.estimate
  if (!estimate) return null
  const low = Math.min(estimate.kcalLow, item.kcal)
  const high = Math.max(estimate.kcalHigh, item.kcal)
  return high - low >= Math.max(5, item.kcal * 0.05) ? { low, high } : null
}

/** One flat row per item, remembering which meal and position it came from (edit/delete need both). */
export interface DiaryRow {
  meal: Meal
  index: number
  item: MealItem
  /** Stable across edits: meal id + position. */
  key: string
}

export function rowsOf(meals: readonly Meal[]): DiaryRow[] {
  return meals.flatMap((meal) => meal.items.map((item, index) => ({ meal, index, item, key: `${meal.id ?? 'new'}:${index}` })))
}

/** Same logged entry? Items have no id, so compare by value (numbers and the AI range included). */
export function sameItem(a: MealItem, b: MealItem): boolean {
  const ea = a.estimate
  const eb = b.estimate
  const sameEstimate =
    ea === undefined || eb === undefined
      ? ea === eb
      : ea.provider === eb.provider &&
        ea.model === eb.model &&
        ea.confidence === eb.confidence &&
        ea.kcalLow === eb.kcalLow &&
        ea.kcalHigh === eb.kcalHigh &&
        ea.gramsLow === eb.gramsLow &&
        ea.gramsHigh === eb.gramsHigh
  return (
    a.name === b.name &&
    (a.foodId ?? null) === (b.foodId ?? null) &&
    a.grams === b.grams &&
    a.kcal === b.kcal &&
    a.protein === b.protein &&
    a.carbs === b.carbs &&
    a.fat === b.fat &&
    sameEstimate
  )
}

/**
 * Where an item an editor opened sits in the meal NOW: its old position if it is still there, else
 * the first identical item, else -1 (it was changed or removed). The list can shift while a sheet is
 * open (an Undo, a copy), and an index alone would then edit or delete the wrong entry.
 */
export function locateItem(items: readonly MealItem[], original: MealItem, hint: number): number {
  const atHint = items[hint]
  if (atHint && sameItem(atHint, original)) return hint
  return items.findIndex((item) => sameItem(item, original))
}

/** Units the portion picker offers for a food: its own portions, then 100 g. */
export function portionUnits(food: Pick<Food, 'portions'>): Portion[] {
  const own = food.portions.filter((p) => Number.isFinite(p.grams) && p.grams > 0 && p.label.trim() !== '')
  return [...own, { label: '100 g', grams: 100 }]
}

/** Where a food opens: its first portion, else 100 g. */
export const defaultGrams = (food: Pick<Food, 'portions'>): number => portionUnits(food)[0]?.grams ?? 100

/** NumberField stepper size that feels right for the amount: small foods move by 5 g, big ones by 25 g. */
export function stepFor(grams: number): number {
  return grams < 50 ? 5 : grams < 200 ? 10 : 25
}

/**
 * "2 × slice" for an amount that is a whole or quarter multiple of a portion; null otherwise, and
 * null for exactly one (the portion pill already says so). A leading "1 " in the label is dropped
 * so "1 slice" reads "2 × slice", not "2 × 1 slice".
 */
export function portionCount(grams: number, portion: Portion): string | null {
  if (!(portion.grams > 0)) return null
  const count = grams / portion.grams
  const rounded = Math.round(count * 4) / 4
  if (Math.abs(count - rounded) > 0.005 || rounded <= 0 || rounded === 1) return null
  const unit = portion.label.trim().replace(/^1\s+/, '')
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(2).replace(/0$/, '')} × ${unit}`
}
