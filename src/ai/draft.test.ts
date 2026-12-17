import { describe, expect, it } from 'vitest'
import { applyEdits, computeTotals, draftToMealItems, kcalFor, mergeMissedItems, renameItem, scaleItemGrams, toDraft } from './draft'
import { parseEstimate } from './schema'
import { SAMPLE_MODEL_JSON, SAMPLE_TEXT } from './testUtils'

const SOURCE = { provider: 'gemini', model: 'gemini-3.5-flash-lite' }

function makeDraft(json: unknown = SAMPLE_MODEL_JSON) {
  const parsed = parseEstimate(JSON.stringify(json))
  if (!parsed.ok) throw new Error(parsed.error.message)
  return toDraft(parsed.estimate, SOURCE, parsed.repairs)
}

describe('toDraft: the client owns the arithmetic', () => {
  const draft = makeDraft()
  const [chicken, rice] = draft.items

  it('computes kcal = grams_mid * kcal_per_100g / 100, and the range from low/high', () => {
    expect(chicken).toMatchObject({ grams: 130, kcal: 215, kcalLow: 165, kcalHigh: 264 }) // 130*1.65=214.5 -> 215 (round half up)
    expect(rice).toMatchObject({ grams: 180, kcal: 234, kcalLow: 182, kcalHigh: 312 })
  })

  it('totals add the included hidden additions on top', () => {
    expect(draft.totals.kcal).toBe(215 + 234 + 90)
    expect(draft.totals.kcalLow).toBe(165 + 182 + 90)
    expect(draft.totals.kcalHigh).toBe(264 + 312 + 90)
    expect(draft.totals.protein).toBeCloseTo(44.9, 1)
  })

  it('ignores any kcal the model volunteers (it is not part of the contract)', () => {
    const lying = { ...SAMPLE_MODEL_JSON, items: SAMPLE_MODEL_JSON.items.map((i) => ({ ...i, kcal: 99999 })), total_kcal: 1 }
    expect(makeDraft(lying).totals.kcal).toBe(215 + 234 + 90)
  })

  it('is flagged as an estimate and carries the lowest item confidence', () => {
    expect(draft.estimate).toBe(true)
    expect(draft.confidence).toBe('medium')
    expect(draft.items.map((i) => i.confidence)).toEqual(['high', 'medium'])
    expect(draft.source).toEqual(SOURCE)
  })

  it('an empty meal is a low-confidence draft with zero totals', () => {
    const empty = makeDraft({ reasoning: 'none', items: [], hidden_additions: [], notes: '' })
    expect(empty.items).toEqual([])
    expect(empty.confidence).toBe('low')
    expect(empty.totals).toEqual({ kcal: 0, kcalLow: 0, kcalHigh: 0, protein: 0, carbs: 0, fat: 0 })
  })

  it('warns when macros and calories disagree badly, and when the total is absurd', () => {
    const bad = makeDraft({ ...SAMPLE_MODEL_JSON, items: [{ ...SAMPLE_MODEL_JSON.items[0], protein_g: 0, fat_g: 0, carbs_g: 0.1 }], hidden_additions: [] })
    expect(bad.warnings.some((w) => /macros and the calories/.test(w))).toBe(true)
    const huge = makeDraft({ ...SAMPLE_MODEL_JSON, items: [{ ...SAMPLE_MODEL_JSON.items[0], grams_low: 1000, grams_mid: 1500, grams_high: 2000, kcal_per_100g: 250 }] })
    expect(huge.warnings.some((w) => /3000 kcal/.test(w))).toBe(true)
    expect(draft.warnings).toEqual([])
  })

  it('kcalFor rounds to whole kcal', () => {
    expect(kcalFor(100, 130)).toBe(130)
    expect(kcalFor(33, 99)).toBe(33) // 32.67
  })
})

describe('scaleItemGrams (grams stepper)', () => {
  const chicken = makeDraft().items[0]!

  it('scales kcal and macros proportionally and keeps the range width', () => {
    const doubled = scaleItemGrams(chicken, 260)
    expect(doubled.grams).toBe(260)
    expect(doubled.kcal).toBe(429)
    expect(doubled.protein).toBeCloseTo(chicken.protein * 2, 1)
    expect(doubled.gramsLow).toBeCloseTo(chicken.gramsLow * 2, 5)
    expect(doubled.gramsHigh).toBeCloseTo(chicken.gramsHigh * 2, 5)
    expect(doubled.kcalLow).toBe(330)
    expect(doubled.kcalHigh).toBe(528)
    expect(doubled.edited).toBe(true)
    expect(doubled.confidence).toBe(chicken.confidence)
  })

  it('is exactly reversible (macros are stored per 100 g, so no drift)', () => {
    let item = chicken
    for (const grams of [200, 55, 310, 130]) item = scaleItemGrams(item, grams)
    expect(item.kcal).toBe(chicken.kcal)
    expect(item.protein).toBe(chicken.protein)
    expect(item.fat).toBe(chicken.fat)
  })

  it('does not mutate its input', () => {
    const before = JSON.stringify(chicken)
    scaleItemGrams(chicken, 999)
    expect(JSON.stringify(chicken)).toBe(before)
  })

  it('clamps to 0..5000 and ignores NaN', () => {
    expect(scaleItemGrams(chicken, -50).grams).toBe(0)
    expect(scaleItemGrams(chicken, -50).kcal).toBe(0)
    expect(scaleItemGrams(chicken, 1e9).grams).toBe(5000)
    expect(scaleItemGrams(chicken, Number.NaN).grams).toBe(chicken.grams)
    expect(scaleItemGrams(chicken, Number.NaN).edited).toBe(false)
  })

  it('can scale up from 0 g without dividing by zero', () => {
    const zero = scaleItemGrams(chicken, 0)
    const back = scaleItemGrams(zero, 100)
    expect(back.grams).toBe(100)
    expect(Number.isFinite(back.kcal)).toBe(true)
  })

  it('renameItem trims, caps length, and marks edited only on a real change', () => {
    expect(renameItem(chicken, '  turkey  ').name).toBe('turkey')
    expect(renameItem(chicken, chicken.name)).toBe(chicken)
    expect(renameItem(chicken, '   ')).toBe(chicken)
    expect(renameItem(chicken, 'x'.repeat(200)).name).toHaveLength(80)
  })
})

describe('applyEdits / draftToMealItems -> MealItem[]', () => {
  const draft = makeDraft()

  it('maps to src/db MealItem with AiEstimateMeta filled in', () => {
    const items = draftToMealItems(draft)
    expect(items).toHaveLength(3) // chicken, rice, oil
    expect(items[0]).toEqual({
      foodId: null,
      name: 'grilled chicken breast',
      grams: 130,
      kcal: 215,
      protein: 40,
      carbs: 0,
      fat: 4.6,
      estimate: { provider: 'gemini', model: 'gemini-3.5-flash-lite', confidence: 'high', kcalLow: 165, kcalHigh: 264, gramsLow: 100, gramsHigh: 160 },
    })
    expect(items.every((i) => i.estimate !== undefined)).toBe(true)
  })

  it('turns an included hidden addition into a 0 g item so meal kcal still sums', () => {
    const items = draftToMealItems(draft)
    const oil = items[2]!
    expect(oil).toMatchObject({ name: 'cooking oil', grams: 0, kcal: 90, protein: 0, carbs: 0, fat: 0 })
    expect(oil.estimate).toMatchObject({ confidence: 'low', kcalLow: 45, kcalHigh: 135 })
    expect(items.reduce((sum, i) => sum + i.kcal, 0)).toBe(draft.totals.kcal)
  })

  it('applies grams, rename, removal and hidden toggles; saved kcal equals the edited totals', () => {
    const edits = { grams: { 'item-0': 200 }, names: { 'item-1': 'brown rice' }, hidden: { 'hidden-0': { included: false } } }
    const items = draftToMealItems(draft, edits)
    expect(items.map((i) => i.name)).toEqual(['grilled chicken breast', 'brown rice'])
    expect(items[0]?.grams).toBe(200)
    expect(items[0]?.kcal).toBe(330)
    expect(items[0]?.estimate).toMatchObject({ kcalLow: 254, kcalHigh: 406 })
    expect(items.reduce((s, i) => s + i.kcal, 0)).toBe(applyEdits(draft, edits).totals.kcal)

    const removed = draftToMealItems(draft, { removed: ['item-0', 'item-1'] })
    expect(removed.map((i) => i.name)).toEqual(['cooking oil'])
  })

  it('applyEdits never mutates the original draft and can edit a hidden addition value', () => {
    const before = JSON.stringify(draft)
    const edited = applyEdits(draft, { hidden: { 'hidden-0': { kcal: 140.4 } } })
    expect(edited.hidden[0]?.kcal).toBe(140)
    expect(edited.totals.kcal).toBe(draft.totals.kcal + 50)
    expect(JSON.stringify(draft)).toBe(before)
  })

  it('computeTotals counts only included hidden additions', () => {
    const totals = computeTotals(draft.items, draft.hidden.map((h) => ({ ...h, included: false })))
    expect(totals.kcal).toBe(215 + 234)
  })
})

describe('mergeMissedItems ("what did I miss?")', () => {
  const base = makeDraft()

  function additions(extra: unknown[], hidden: unknown[] = []) {
    return makeDraft({ reasoning: 'second look', items: extra, hidden_additions: hidden, notes: '' })
  }
  const salad = { ...SAMPLE_MODEL_JSON.items[0], name: 'side salad', kcal_per_100g: 20, grams_low: 40, grams_mid: 60, grams_high: 90 }

  it('adds new items with fresh ids, ignores repeats (case/punctuation-insensitive), and recomputes totals', () => {
    const dup = { ...SAMPLE_MODEL_JSON.items[0], name: 'Grilled Chicken Breast!' }
    const merged = mergeMissedItems(base, additions([dup, salad], [{ name: 'Cooking oil', kcal: 80 }, { name: 'ranch dressing', kcal: 120 }]))
    expect(merged.draft.items.map((i) => i.name)).toEqual(['grilled chicken breast', 'white rice, cooked', 'side salad'])
    expect(merged.draft.hidden.map((h) => h.name)).toEqual(['cooking oil', 'ranch dressing'])
    expect(merged.addedIds).toHaveLength(2)
    expect(merged.addedIds[0]).toMatch(/^missed-/)
    expect(merged.addedIds[1]).toMatch(/^hidden-missed-/)
    expect(new Set(merged.draft.items.map((i) => i.id)).size).toBe(3)
    expect(merged.draft.totals.kcal).toBe(base.totals.kcal + 12 + 120)
  })

  it('keeps ids unique across repeated passes (edits are keyed by id)', () => {
    const second = { ...salad, name: 'pickles' }
    const third = { ...salad, name: 'bread roll' }
    const once = mergeMissedItems(base, additions([salad]))
    const twice = mergeMissedItems(once.draft, additions([second, third], [{ name: 'butter', kcal: 70 }]))
    const ids = [...twice.draft.items.map((i) => i.id), ...twice.draft.hidden.map((h) => h.id)]
    expect(new Set(ids).size).toBe(ids.length)
    expect(twice.draft.items).toHaveLength(5)
    const edited = applyEdits(twice.draft, { grams: { [twice.addedIds[0]!]: 10 } })
    expect(edited.items.filter((i) => i.grams === 10)).toHaveLength(1)
  })

  it('returns an equal draft when nothing was missed', () => {
    const merged = mergeMissedItems(base, additions([]))
    expect(merged.addedIds).toEqual([])
    expect(merged.draft.totals).toEqual(base.totals)
  })

  it('keeps user edits already made to the base draft', () => {
    const edited = applyEdits(base, { grams: { 'item-0': 300 } })
    const merged = mergeMissedItems(edited, additions([salad]))
    expect(merged.draft.items[0]?.grams).toBe(300)
  })
})

describe('sanity', () => {
  it('SAMPLE_TEXT is the same payload as SAMPLE_MODEL_JSON', () => {
    expect(JSON.parse(SAMPLE_TEXT)).toEqual(SAMPLE_MODEL_JSON)
  })
})
