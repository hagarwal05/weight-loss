import { describe, expect, it } from 'vitest'
import type { Meal, MealItem } from '@/db/types'
import { defaultGrams, defaultSlotFor, itemDetail, itemFromFood, itemsTotals, kcalRange, locateItem, portionCount, quickItem, rowsOf, sameItem, scaleItem, stepFor, withKcal } from './nutrition'

const rice = { id: 7, name: 'Rice', per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 } }

const aiItem: MealItem = {
  foodId: null,
  name: 'Pasta',
  grams: 200,
  kcal: 300,
  protein: 10,
  carbs: 60,
  fat: 2,
  estimate: { provider: 'gemini', model: 'm', confidence: 'medium', kcalLow: 240, kcalHigh: 390, gramsLow: 160, gramsHigh: 260 },
}

describe('itemFromFood', () => {
  it('snapshots kcal and macros for the grams, per 100 g', () => {
    expect(itemFromFood(rice, 150)).toEqual({ foodId: 7, name: 'Rice', grams: 150, kcal: 195, protein: 4.1, carbs: 42, fat: 0.5 })
  })

  it('clamps nonsense grams instead of storing NaN or negatives', () => {
    expect(itemFromFood(rice, Number.NaN).kcal).toBe(0)
    expect(itemFromFood(rice, -50).grams).toBe(0)
    expect(itemFromFood(rice, 1_000_000).grams).toBe(5000)
  })
})

describe('scaleItem', () => {
  it('rescales kcal and macros proportionally', () => {
    const half = scaleItem(aiItem, 100)
    expect(half).toMatchObject({ grams: 100, kcal: 150, protein: 5, carbs: 30, fat: 1 })
  })

  it('keeps the AI range proportional to the new weight', () => {
    const doubled = scaleItem(aiItem, 400)
    expect(doubled.estimate).toMatchObject({ kcalLow: 480, kcalHigh: 780, gramsLow: 320, gramsHigh: 520 })
  })

  it('is exact going up and back down because it always scales from the original', () => {
    expect(scaleItem(scaleItem(aiItem, 333), 200)).toEqual(scaleItem(aiItem, 200))
    expect(scaleItem(aiItem, 200)).toEqual(aiItem)
  })

  it('leaves a kcal-only entry (no grams) untouched', () => {
    const quick = quickItem({ name: 'Cake', kcal: 400 })
    expect(scaleItem(quick, 100)).toBe(quick)
  })
})

describe('withKcal', () => {
  it('moves the AI range with a hand-edited kcal', () => {
    const next = withKcal(aiItem, 600)
    expect(next.kcal).toBe(600)
    expect(next.estimate).toMatchObject({ kcalLow: 480, kcalHigh: 780 })
  })

  it('never goes negative', () => {
    expect(withKcal(quickItem({ name: 'x', kcal: 10 }), -5).kcal).toBe(0)
  })
})

describe('quickItem', () => {
  it('names an unnamed entry and rounds', () => {
    expect(quickItem({ name: '  ', kcal: 249.6, protein: 3.14 })).toMatchObject({ name: 'Quick add', kcal: 250, protein: 3.1, grams: 0, foodId: null })
  })
})

describe('totals', () => {
  it('sums kcal and macros across items', () => {
    expect(itemsTotals([aiItem, itemFromFood(rice, 100)])).toEqual({ kcal: 430, protein: 13, carbs: 88, fat: 2 })
  })

  it('shows a range only when it is wider than rounding noise', () => {
    expect(kcalRange(aiItem)).toEqual({ low: 240, high: 390 })
    expect(kcalRange({ ...aiItem, estimate: { ...aiItem.estimate!, kcalLow: 299, kcalHigh: 301 } })).toBeNull()
    expect(kcalRange({ ...aiItem, estimate: { ...aiItem.estimate!, kcalLow: 290, kcalHigh: 310 } })).toEqual({ low: 290, high: 310 })
    expect(kcalRange(itemFromFood(rice, 100))).toBeNull()
  })
})

describe('portion helpers', () => {
  it('uses bigger stepper sizes for bigger amounts', () => {
    expect([stepFor(30), stepFor(120), stepFor(400)]).toEqual([5, 10, 25])
  })

  it('names whole and quarter portions only', () => {
    expect(portionCount(60, { label: 'slice', grams: 30 })).toBe('2 × slice')
    expect(portionCount(45, { label: 'slice', grams: 30 })).toBe('1.5 × slice')
    expect(portionCount(50, { label: 'slice', grams: 30 })).toBeNull()
    expect(portionCount(30, { label: 'slice', grams: 30 })).toBeNull() // exactly one: the pill says so
    expect(portionCount(90, { label: '1 slice', grams: 30 })).toBe('3 × slice') // no "3 × 1 slice"
    expect(portionCount(0, { label: 'slice', grams: 30 })).toBeNull()
  })
})

describe('defaults', () => {
  it('opens a food on its first portion, else 100 g', () => {
    expect(defaultGrams({ portions: [{ label: 'slice', grams: 30 }] })).toBe(30)
    expect(defaultGrams({ portions: [] })).toBe(100)
  })

  it.each([
    [7, 'breakfast'],
    [12, 'lunch'],
    [15, 'snack'],
    [19, 'dinner'],
    [23, 'snack'],
  ])('at %i:00 the default meal is %s', (hour, slot) => {
    expect(defaultSlotFor(new Date(2026, 11, 15, hour))).toBe(slot)
  })

  it('files a 1 am or 2:30 am entry as a snack, not as the previous day\'s breakfast', () => {
    expect(defaultSlotFor(new Date(2026, 11, 15, 1, 0))).toBe('snack')
    expect(defaultSlotFor(new Date(2026, 11, 15, 2, 30))).toBe('snack')
    expect(defaultSlotFor(new Date(2026, 11, 15, 4, 59))).toBe('snack')
    expect(defaultSlotFor(new Date(2026, 11, 15, 5, 0))).toBe('breakfast')
  })

  it('honours a later day cutoff from the profile', () => {
    expect(defaultSlotFor(new Date(2026, 11, 15, 6, 0), 7)).toBe('snack')
    expect(defaultSlotFor(new Date(2026, 11, 15, 7, 0), 7)).toBe('breakfast')
  })
})

describe('rowsOf', () => {
  it('keeps the meal and item position each row came from', () => {
    const meal: Meal = { id: 4, userId: 'local', date: '2026-12-15', slot: 'lunch', items: [aiItem, itemFromFood(rice, 100)], createdAt: 1, updatedAt: 1 }
    const rows = rowsOf([meal])
    expect(rows.map((r) => [r.meal.id, r.index, r.key])).toEqual([
      [4, 0, '4:0'],
      [4, 1, '4:1'],
    ])
  })
})

describe('sameItem / locateItem', () => {
  const apple = itemFromFood({ id: 1, name: 'Apple', per100g: { kcal: 52, protein: 0.3, carbs: 14, fat: 0.2 } }, 150)
  const almonds = itemFromFood({ id: 2, name: 'Almonds', per100g: { kcal: 579, protein: 21, carbs: 22, fat: 50 } }, 30)

  it('treats an item as the same only when every number and the AI range match', () => {
    expect(sameItem(apple, { ...apple })).toBe(true)
    expect(sameItem(apple, { ...apple, grams: 151 })).toBe(false)
    expect(sameItem(apple, { ...apple, foodId: null })).toBe(false)
    expect(sameItem(aiItem, { ...aiItem })).toBe(true)
    expect(sameItem(aiItem, { ...aiItem, estimate: { ...aiItem.estimate!, kcalHigh: aiItem.estimate!.kcalHigh + 1 } })).toBe(false)
    expect(sameItem(aiItem, { ...aiItem, estimate: undefined })).toBe(false)
  })

  it('keeps the old position while it still matches, else finds the item where it moved, else -1', () => {
    expect(locateItem([apple, almonds], almonds, 1)).toBe(1)
    expect(locateItem([apple, almonds], almonds, 0)).toBe(1) // list shifted: hint points at Apple
    expect(locateItem([almonds], apple, 0)).toBe(-1) // gone
    expect(locateItem([almonds, almonds], almonds, 1)).toBe(1) // twins: prefer the hinted one
    expect(locateItem([], apple, 0)).toBe(-1)
  })
})

describe('itemDetail (the line under an item name)', () => {
  it('shows the weight for a weighed item', () => {
    expect(itemDetail(aiItem)).toBe('200 g')
    expect(itemDetail({ ...aiItem, grams: 12.34 })).toBe('12.3 g')
  })

  it('marks a named calories-only entry as a quick add', () => {
    expect(itemDetail(quickItem({ name: 'Lunch wrap', kcal: 450 }))).toBe('Quick add')
  })

  it('does not repeat "Quick add" under an unnamed quick add, which is already called that', () => {
    expect(itemDetail(quickItem({ name: '', kcal: 150 }))).toBeNull()
  })
})
