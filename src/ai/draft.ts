/**
 * Parsed model output -> editable meal DRAFT (REPORT §5.3/§5.4). The model never owns the
 * arithmetic: kcal = grams * kcal_per_100g / 100 is computed here, for the mid weight and for the
 * low/high range. Every draft carries `estimate: true` so the UI can show the "Estimate" badge.
 */
import type { AiEstimateMeta, Confidence, MealItem } from '@/db/types'
import type { ParsedEstimate } from './schema'

export interface DraftSource {
  provider: string
  model: string
}

export interface DraftItem {
  /** Stable within a draft ('item-0'); keys UI rows and the edits map. */
  id: string
  name: string
  portionDesc: string
  grams: number
  gramsLow: number
  gramsHigh: number
  kcalPer100g: number
  kcal: number
  kcalLow: number
  kcalHigh: number
  protein: number
  carbs: number
  fat: number
  /** Per-100 g macros so the grams stepper never accumulates rounding drift. */
  macrosPer100g: { protein: number; carbs: number; fat: number }
  confidence: Confidence
  /** True once the user changed grams or the name. */
  edited: boolean
}

export interface DraftHidden {
  id: string
  name: string
  kcal: number
  /** Counted in totals and saved with the meal. Default true; the user can untick a false alarm. */
  included: boolean
}

export interface DraftTotals {
  kcal: number
  kcalLow: number
  kcalHigh: number
  protein: number
  carbs: number
  fat: number
}

export interface MealDraft {
  /** Always true: AI output is an estimate, never a measurement. */
  estimate: true
  source: DraftSource
  items: DraftItem[]
  hidden: DraftHidden[]
  totals: DraftTotals
  /** Lowest item confidence ('low' when there are no items). */
  confidence: Confidence
  reasoning: string
  notes: string
  /** Sanity warnings for the UI (inconsistent macros, implausible totals). */
  warnings: string[]
  /** What parseEstimate had to repair, for diagnostics. */
  repairs: string[]
}

export interface DraftEdits {
  /** New grams by item id (same effect as scaleItemGrams). */
  grams?: Record<string, number>
  names?: Record<string, string>
  removed?: readonly string[]
  /** Toggle or re-value a hidden addition by id. */
  hidden?: Record<string, { included?: boolean; kcal?: number }>
}

const round0 = (n: number) => Math.round(n)
const round1 = (n: number) => Math.round(n * 10) / 10

const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 }
const BY_RANK: Confidence[] = ['low', 'medium', 'high']

export const MAX_ITEM_GRAMS = 5000

export function kcalFor(grams: number, kcalPer100g: number): number {
  return round0((grams * kcalPer100g) / 100)
}

function perHundred(value: number, grams: number): number {
  return grams > 0 ? (value / grams) * 100 : 0
}

export function computeTotals(items: readonly DraftItem[], hidden: readonly DraftHidden[]): DraftTotals {
  const extra = hidden.reduce((sum, h) => sum + (h.included ? h.kcal : 0), 0)
  const sum = (pick: (item: DraftItem) => number) => items.reduce((acc, item) => acc + pick(item), 0)
  return {
    kcal: round0(sum((i) => i.kcal) + extra),
    kcalLow: round0(sum((i) => i.kcalLow) + extra),
    kcalHigh: round0(sum((i) => i.kcalHigh) + extra),
    protein: round1(sum((i) => i.protein)),
    carbs: round1(sum((i) => i.carbs)),
    fat: round1(sum((i) => i.fat)),
  }
}

function lowestConfidence(items: readonly DraftItem[]): Confidence {
  if (items.length === 0) return 'low'
  return BY_RANK[Math.min(...items.map((i) => RANK[i.confidence]))] ?? 'low'
}

function sanityWarnings(items: readonly DraftItem[], totals: DraftTotals): string[] {
  const warnings: string[] = []
  for (const item of items) {
    const macroKcal = 4 * item.protein + 4 * item.carbs + 9 * item.fat
    if (item.kcal >= 60 && macroKcal > 0 && Math.abs(macroKcal - item.kcal) / item.kcal > 0.35) {
      warnings.push(`${item.name}: the macros and the calories don't quite agree; check the grams.`)
    }
  }
  if (totals.kcal > 3000) warnings.push('This meal adds up to more than 3000 kcal; double-check the portions.')
  return warnings
}

function finalize(draft: Omit<MealDraft, 'totals' | 'confidence' | 'warnings'>): MealDraft {
  const totals = computeTotals(draft.items, draft.hidden)
  return { ...draft, totals, confidence: lowestConfidence(draft.items), warnings: sanityWarnings(draft.items, totals) }
}

export function toDraft(parsed: ParsedEstimate, source: DraftSource, repairs: readonly string[] = []): MealDraft {
  const items: DraftItem[] = parsed.items.map((item, index) => {
    const grams = item.grams_mid
    const macrosPer100g = {
      protein: perHundred(item.protein_g, grams),
      carbs: perHundred(item.carbs_g, grams),
      fat: perHundred(item.fat_g, grams),
    }
    return {
      id: `item-${index}`,
      name: item.name,
      portionDesc: item.portion_desc,
      grams,
      gramsLow: item.grams_low,
      gramsHigh: item.grams_high,
      kcalPer100g: item.kcal_per_100g,
      kcal: kcalFor(grams, item.kcal_per_100g),
      kcalLow: kcalFor(item.grams_low, item.kcal_per_100g),
      kcalHigh: kcalFor(item.grams_high, item.kcal_per_100g),
      protein: round1(item.protein_g),
      carbs: round1(item.carbs_g),
      fat: round1(item.fat_g),
      macrosPer100g,
      confidence: item.confidence,
      edited: false,
    }
  })
  const hidden: DraftHidden[] = parsed.hidden_additions.map((h, index) => ({
    id: `hidden-${index}`,
    name: h.name,
    kcal: round0(h.kcal),
    included: true,
  }))
  return finalize({
    estimate: true,
    source: { ...source },
    items,
    hidden,
    reasoning: parsed.reasoning,
    notes: parsed.notes,
    repairs: [...repairs],
  })
}

/**
 * Rescale one item to a new weight (the grams stepper): kcal and macros move proportionally and the
 * low/high range keeps its relative width. Pure; returns a new item.
 */
export function scaleItemGrams(item: DraftItem, newGrams: number): DraftItem {
  const grams = Number.isFinite(newGrams) ? Math.min(MAX_ITEM_GRAMS, Math.max(0, newGrams)) : item.grams
  const ratio = item.grams > 0 ? grams / item.grams : 1
  const gramsLow = item.grams > 0 ? item.gramsLow * ratio : grams
  const gramsHigh = item.grams > 0 ? item.gramsHigh * ratio : grams
  return {
    ...item,
    grams,
    gramsLow,
    gramsHigh,
    kcal: kcalFor(grams, item.kcalPer100g),
    kcalLow: kcalFor(gramsLow, item.kcalPer100g),
    kcalHigh: kcalFor(gramsHigh, item.kcalPer100g),
    protein: round1((item.macrosPer100g.protein * grams) / 100),
    carbs: round1((item.macrosPer100g.carbs * grams) / 100),
    fat: round1((item.macrosPer100g.fat * grams) / 100),
    edited: item.edited || grams !== item.grams,
  }
}

export function renameItem(item: DraftItem, name: string): DraftItem {
  const trimmed = name.trim().slice(0, 80)
  return trimmed && trimmed !== item.name ? { ...item, name: trimmed, edited: true } : item
}

/** Apply user edits and recompute totals. Pure; the input draft is untouched. */
export function applyEdits(draft: MealDraft, edits: DraftEdits = {}): MealDraft {
  const removed = new Set(edits.removed ?? [])
  const items = draft.items
    .filter((item) => !removed.has(item.id))
    .map((item) => {
      let next = item
      const name = edits.names?.[item.id]
      if (name !== undefined) next = renameItem(next, name)
      const grams = edits.grams?.[item.id]
      if (grams !== undefined) next = scaleItemGrams(next, grams)
      return next
    })
  const hidden = draft.hidden.map((h) => {
    const change = edits.hidden?.[h.id]
    if (!change) return h
    const kcal = change.kcal === undefined || !Number.isFinite(change.kcal) ? h.kcal : Math.max(0, round0(change.kcal))
    return { ...h, included: change.included ?? h.included, kcal }
  })
  return finalize({
    estimate: true,
    source: draft.source,
    items,
    hidden,
    reasoning: draft.reasoning,
    notes: draft.notes,
    repairs: draft.repairs,
  })
}

/**
 * Edited draft -> MealItem[] for src/db (Meal.items). AI items carry AiEstimateMeta so the diary can
 * keep showing the "Estimate" flag and kcal range. An included hidden addition becomes a 0 g item
 * (its kcal is whole, there is no weight to scale) so meal totals stay the sum of item kcal.
 */
export function draftToMealItems(draft: MealDraft, edits: DraftEdits = {}): MealItem[] {
  const edited = applyEdits(draft, edits)
  const { provider, model } = edited.source
  const items: MealItem[] = edited.items.map((item) => {
    const estimate: AiEstimateMeta = {
      provider,
      model,
      confidence: item.confidence,
      kcalLow: item.kcalLow,
      kcalHigh: item.kcalHigh,
      gramsLow: round0(item.gramsLow),
      gramsHigh: round0(item.gramsHigh),
    }
    return {
      foodId: null,
      name: item.name,
      grams: round0(item.grams),
      kcal: item.kcal,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      estimate,
    }
  })
  for (const h of edited.hidden) {
    if (!h.included || h.kcal <= 0) continue
    items.push({
      foodId: null,
      name: h.name,
      grams: 0,
      kcal: h.kcal,
      protein: 0,
      carbs: 0,
      fat: 0,
      estimate: {
        provider,
        model,
        confidence: 'low',
        kcalLow: round0(h.kcal * 0.5),
        kcalHigh: round0(h.kcal * 1.5),
        gramsLow: 0,
        gramsHigh: 0,
      },
    })
  }
  return items
}

const normalizeName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Merge the "what did I miss?" pass into an existing draft. Items whose name matches an existing
 * one are ignored (the model repeating itself). Returns the new draft and the ids that were added.
 */
export function mergeMissedItems(base: MealDraft, additions: MealDraft): { draft: MealDraft; addedIds: string[] } {
  const known = new Set(base.items.map((item) => normalizeName(item.name)))
  const knownHidden = new Set(base.hidden.map((h) => normalizeName(h.name)))
  const usedIds = new Set([...base.items.map((i) => i.id), ...base.hidden.map((h) => h.id)])
  /** Ids must stay unique across repeated passes: edits and UI rows are keyed by them. */
  const freshId = (prefix: string) => {
    let n = usedIds.size
    while (usedIds.has(`${prefix}-${n}`)) n += 1
    const id = `${prefix}-${n}`
    usedIds.add(id)
    return id
  }
  const addedIds: string[] = []
  const items = [...base.items]
  for (const item of additions.items) {
    const key = normalizeName(item.name)
    if (known.has(key)) continue
    known.add(key)
    const id = freshId('missed')
    addedIds.push(id)
    items.push({ ...item, id })
  }
  const hidden = [...base.hidden]
  for (const h of additions.hidden) {
    const key = normalizeName(h.name)
    if (knownHidden.has(key)) continue
    knownHidden.add(key)
    const id = freshId('hidden-missed')
    addedIds.push(id)
    hidden.push({ ...h, id })
  }
  return {
    addedIds,
    draft: finalize({
      estimate: true,
      source: base.source,
      items,
      hidden,
      reasoning: base.reasoning,
      notes: [base.notes, additions.notes].filter(Boolean).join(' ').trim(),
      repairs: [...base.repairs, ...additions.repairs],
    }),
  }
}
