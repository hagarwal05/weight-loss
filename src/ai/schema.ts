/**
 * The model's JSON contract (REPORT §5.3) and the tolerant parser around it.
 *
 *  - ESTIMATE_JSON_SCHEMA is derived from the strict Zod `estimateWireSchema`, so the contract has
 *    one definition. It carries no numeric bounds because strict-mode providers (Groq, OpenRouter)
 *    reject some keywords; bounds are enforced on the client after repair instead.
 *  - parseEstimate() accepts what small free models actually emit (markdown fences, prose before and
 *    after, trailing commas, numbers as strings, swapped ranges, missing macros) and either returns
 *    a clean ParsedEstimate or a typed 'schema' AiError.
 *  - The model never owns the arithmetic: kcal is computed in draft.ts.
 */
import { z } from 'zod'
import type { Confidence } from '@/db/types'
import { AiError } from './errors'

export const LIMITS = {
  maxItems: 24,
  maxHidden: 10,
  maxGrams: 5000,
  maxKcalPer100g: 900, // pure fat is ~884
  maxMacroGrams: 5000,
  maxHiddenKcal: 1500,
  maxTextLength: 400,
  /** Spread assumed when the model gives a single weight: mid * (1 -/+ this). */
  syntheticSpread: 0.25,
} as const

const confidenceSchema = z.enum(['low', 'medium', 'high'])

const wireItemSchema = z.strictObject({
  name: z.string().describe('Food or drink name, e.g. "fried rice"'),
  portion_desc: z.string().describe('Short portion description, e.g. "about 1.5 cups, heaped"'),
  grams_low: z.number().describe('Lower bound of edible weight in grams'),
  grams_mid: z.number().describe('Best-guess edible weight in grams'),
  grams_high: z.number().describe('Upper bound of edible weight in grams'),
  kcal_per_100g: z.number().describe('Energy density of the food as served, kcal per 100 g'),
  protein_g: z.number().describe('Protein in grams for the whole portion at grams_mid'),
  carbs_g: z.number().describe('Carbohydrate in grams for the whole portion at grams_mid'),
  fat_g: z.number().describe('Fat in grams for the whole portion at grams_mid'),
  confidence: confidenceSchema.describe('How sure you are about the identity AND the portion'),
})

const wireHiddenSchema = z.strictObject({
  name: z.string().describe('Easy-to-miss calorie source, e.g. "cooking oil"'),
  kcal: z.number().describe('Estimated kcal not already inside an item'),
})

/** Strict shape sent to providers. Property order matters: reasoning comes first (chain of thought before numbers). */
export const estimateWireSchema = z.strictObject({
  reasoning: z.string().describe('2-4 short sentences: what you see, scale references used, doubts'),
  items: z.array(wireItemSchema),
  hidden_additions: z.array(wireHiddenSchema),
  notes: z.string().describe('Anything the user should double-check; empty string if nothing'),
})

function buildJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(estimateWireSchema, { target: 'draft-2020-12', io: 'output' }) as Record<string, unknown>
  delete schema.$schema
  return schema
}

export const ESTIMATE_JSON_SCHEMA: Readonly<Record<string, unknown>> = Object.freeze(buildJsonSchema())

const bounded = (max: number) => z.number().min(0).max(max)

/** Shape after repair: every field present and in range. This is what the rest of the app consumes. */
const parsedItemSchema = z
  .object({
    name: z.string().min(1),
    portion_desc: z.string(),
    grams_low: bounded(LIMITS.maxGrams),
    grams_mid: bounded(LIMITS.maxGrams).refine((n) => n > 0, 'grams_mid must be positive'),
    grams_high: bounded(LIMITS.maxGrams),
    kcal_per_100g: bounded(LIMITS.maxKcalPer100g),
    protein_g: bounded(LIMITS.maxMacroGrams),
    carbs_g: bounded(LIMITS.maxMacroGrams),
    fat_g: bounded(LIMITS.maxMacroGrams),
    confidence: confidenceSchema,
  })
  .refine((item) => item.grams_low <= item.grams_mid && item.grams_mid <= item.grams_high, 'grams must satisfy low <= mid <= high')

export const parsedEstimateSchema = z.object({
  reasoning: z.string(),
  items: z.array(parsedItemSchema).max(LIMITS.maxItems),
  hidden_additions: z.array(z.object({ name: z.string().min(1), kcal: bounded(LIMITS.maxHiddenKcal) })).max(LIMITS.maxHidden),
  notes: z.string(),
})

export type ParsedItem = z.infer<typeof parsedItemSchema>
export type ParsedEstimate = z.infer<typeof parsedEstimateSchema>
export type HiddenAddition = ParsedEstimate['hidden_additions'][number]

export type ParseResult = { ok: true; estimate: ParsedEstimate; repairs: string[] } | { ok: false; error: AiError }

// ---------- text -> JSON ----------

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reasoning models (Qwen, gpt-oss through some gateways) leak <think> blocks into content. */
function stripThinking(text: string): string {
  return text.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
}

/** Drop commas directly before } or ], outside strings. */
export function stripTrailingCommas(json: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let i = 0; i < json.length; i++) {
    const ch = json.charAt(i)
    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
    } else if (ch === ',') {
      let j = i + 1
      while (j < json.length && /\s/.test(json.charAt(j))) j++
      const next = json.charAt(j)
      if (next !== '}' && next !== ']') out += ch
    } else out += ch
  }
  return out
}

/** Balanced {...} or [...] substrings, string- and escape-aware, in order of appearance. */
function balancedBlocks(text: string): string[] {
  const blocks: string[] = []
  let i = 0
  while (i < text.length) {
    const open = text.charAt(i)
    if (open !== '{' && open !== '[') {
      i++
      continue
    }
    const stack: string[] = []
    let inString = false
    let escaped = false
    let end = -1
    for (let j = i; j < text.length; j++) {
      const ch = text.charAt(j)
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') inString = true
      else if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']')
      else if (ch === '}' || ch === ']') {
        if (stack.pop() !== ch) break
        if (stack.length === 0) {
          end = j
          break
        }
      }
    }
    if (end === -1) {
      i++
      continue
    }
    blocks.push(text.slice(i, end + 1))
    i = end + 1
  }
  return blocks
}

function candidatesFrom(text: string): string[] {
  const cleaned = stripThinking(text).trim()
  const out: string[] = []
  if (cleaned) out.push(cleaned)
  for (const fence of cleaned.matchAll(/```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)```/g)) {
    const inner = fence[1]?.trim()
    if (inner) out.push(inner)
  }
  out.push(...balancedBlocks(cleaned))
  return out
}

function tryJson(candidate: string): unknown {
  for (const attempt of [candidate, stripTrailingCommas(candidate)]) {
    try {
      return JSON.parse(attempt)
    } catch {
      // try the next repair
    }
  }
  return undefined
}

/**
 * Pick the most estimate-looking JSON value in a model reply (undefined if there is none).
 * Preference: an object with `items` > a bare array of objects (some models return just the item
 * list) > any other object. A bracketed aside in the prose ("plate [27 cm]", "[1]") is a valid JSON
 * array too, so arrays of non-objects never win.
 */
export function extractEstimateJson(text: string): unknown {
  let itemArray: unknown
  let fallback: unknown
  for (const candidate of candidatesFrom(text)) {
    const value = tryJson(candidate)
    if (value === undefined || value === null || typeof value !== 'object') continue
    if (Array.isArray(value)) {
      if (value.length > 0 && value.every(isObject)) itemArray ??= value
      continue
    }
    if ('items' in value) return value
    fallback ??= value
  }
  return itemArray ?? fallback
}

// ---------- repair ----------

/** "150", "150 g", "~150", "1,200", "0,5" -> number; anything else -> undefined. */
export function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  let text = value.trim().replace(/[~≈]/g, '')
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?/.test(text)) text = text.replace(/,/g, '')
  else text = text.replace(/^(-?\d+),(\d{1,2})(?!\d)/, '$1.$2')
  const match = text.match(/-?\d+(?:\.\d+)?/)
  if (!match) return undefined
  const parsed = Number(match[0])
  return Number.isFinite(parsed) ? parsed : undefined
}

function toText(value: unknown, max: number = LIMITS.maxTextLength): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string') return ''
  const flat = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export function toConfidence(value: unknown): Confidence | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const fraction = value > 1 ? value / 100 : value
    return fraction < 0.4 ? 'low' : fraction < 0.75 ? 'medium' : 'high'
  }
  if (typeof value !== 'string') return undefined
  const text = value.trim().toLowerCase()
  if (['low', 'very low', 'poor', 'uncertain', 'guess'].includes(text)) return 'low'
  if (['medium', 'med', 'moderate', 'mid', 'average', 'fair'].includes(text)) return 'medium'
  if (['high', 'very high', 'good', 'certain', 'confident'].includes(text)) return 'high'
  const numeric = toNumber(text)
  return numeric === undefined ? undefined : toConfidence(numeric)
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** First alias present with a parseable number. */
function numberFrom(record: Record<string, unknown>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const n = toNumber(record[key])
    if (n !== undefined) return n
  }
  return undefined
}

interface RepairedItem {
  value: ParsedItem
  repairs: string[]
}

function repairItem(raw: unknown, index: number): RepairedItem | string {
  const where = `items[${index}]`
  if (!isObject(raw)) return `${where}: dropped (not an object)`
  const repairs: string[] = []
  let name = toText(raw.name ?? raw.food ?? raw.item, 80)
  if (!name) {
    name = 'Unnamed item'
    repairs.push(`${where}: missing name`)
  }

  let low = numberFrom(raw, ['grams_low', 'low_grams', 'grams_min'])
  let mid = numberFrom(raw, ['grams_mid', 'grams', 'weight_g', 'grams_estimate', 'mid_grams'])
  let high = numberFrom(raw, ['grams_high', 'high_grams', 'grams_max'])
  if (low === undefined && mid === undefined && high === undefined) return `${where} (${name}): dropped (no weight)`
  if (mid === undefined) {
    mid = low !== undefined && high !== undefined ? (low + high) / 2 : (low ?? high)!
    repairs.push(`${where}: grams_mid missing, inferred`)
  }
  if (low === undefined) {
    low = mid * (1 - LIMITS.syntheticSpread)
    repairs.push(`${where}: grams_low missing, assumed -${LIMITS.syntheticSpread * 100}%`)
  }
  if (high === undefined) {
    high = mid * (1 + LIMITS.syntheticSpread)
    repairs.push(`${where}: grams_high missing, assumed +${LIMITS.syntheticSpread * 100}%`)
  }
  if (low < 0 || mid < 0 || high < 0) repairs.push(`${where}: negative grams clamped to 0`)
  if (Math.max(low, mid, high) > LIMITS.maxGrams) repairs.push(`${where}: grams capped at ${LIMITS.maxGrams}`)
  const clamped = [low, mid, high].map((g) => clamp(g, 0, LIMITS.maxGrams)) as [number, number, number]
  const sorted = [...clamped].sort((a, b) => a - b) as [number, number, number]
  if (sorted.some((g, i) => g !== clamped[i])) repairs.push(`${where}: grams reordered so low <= mid <= high`)
  const [gLow, gMid, gHigh] = sorted
  if (gMid <= 0) return `${where} (${name}): dropped (zero weight)`

  const protein = numberFrom(raw, ['protein_g', 'protein'])
  const carbs = numberFrom(raw, ['carbs_g', 'carbs', 'carbohydrate_g'])
  const fat = numberFrom(raw, ['fat_g', 'fat'])
  const macrosMissing = protein === undefined || carbs === undefined || fat === undefined
  const macro = (n: number | undefined) => clamp(n ?? 0, 0, LIMITS.maxMacroGrams)

  let density = numberFrom(raw, ['kcal_per_100g', 'kcal_100g', 'kcal_per_100', 'energy_per_100g'])
  if (density === undefined) {
    if (macrosMissing) return `${where} (${name}): dropped (no calorie density)`
    density = ((4 * macro(protein) + 4 * macro(carbs) + 9 * macro(fat)) / gMid) * 100
    repairs.push(`${where}: kcal_per_100g derived from macros`)
  }
  if (density < 0) repairs.push(`${where}: negative kcal_per_100g clamped to 0`)
  if (density > LIMITS.maxKcalPer100g) repairs.push(`${where}: kcal_per_100g capped at ${LIMITS.maxKcalPer100g}`)
  if (macrosMissing) repairs.push(`${where}: macros missing, set to 0`)

  let confidence = toConfidence(raw.confidence)
  if (!confidence) {
    confidence = 'low'
    repairs.push(`${where}: confidence missing, set to low`)
  }

  return {
    repairs,
    value: {
      name,
      portion_desc: toText(raw.portion_desc ?? raw.portion, 120),
      grams_low: gLow,
      grams_mid: gMid,
      grams_high: gHigh,
      kcal_per_100g: clamp(density, 0, LIMITS.maxKcalPer100g),
      protein_g: macro(protein),
      carbs_g: macro(carbs),
      fat_g: macro(fat),
      confidence,
    },
  }
}

function schemaError(reason: string): ParseResult {
  return {
    ok: false,
    error: new AiError('schema', `The AI's answer wasn't usable (${reason}). Try again, or enter the meal manually.`, { code: 'schema' }),
  }
}

export interface ParseOptions {
  /** "What did I miss?" replies may legitimately omit items when nothing was missed. */
  allowEmpty?: boolean
}

/** Repair an arbitrary decoded value into a ParsedEstimate, or explain why it can't be. */
export function repairEstimate(raw: unknown, options: ParseOptions = {}): ParseResult {
  const root = Array.isArray(raw) ? { items: raw } : raw
  if (!isObject(root)) return schemaError('not a JSON object')
  if (!('items' in root)) {
    if (!options.allowEmpty) return schemaError('no items list')
    root.items = []
  }
  if (!Array.isArray(root.items)) return schemaError('items is not a list')

  const repairs: string[] = []
  const items: ParsedItem[] = []
  const dropped: string[] = []
  root.items.forEach((rawItem, index) => {
    const result = repairItem(rawItem, index)
    if (typeof result === 'string') dropped.push(result)
    else {
      items.push(result.value)
      repairs.push(...result.repairs)
    }
  })
  repairs.push(...dropped)
  if (root.items.length > 0 && items.length === 0) return schemaError('no item had a usable weight and calorie density')
  if (items.length > LIMITS.maxItems) {
    repairs.push(`items: kept the first ${LIMITS.maxItems} of ${items.length}`)
    items.length = LIMITS.maxItems
  }

  const hidden: HiddenAddition[] = []
  if (Array.isArray(root.hidden_additions)) {
    root.hidden_additions.forEach((entry, index) => {
      if (!isObject(entry)) return
      const name = toText(entry.name, 80)
      const kcal = numberFrom(entry, ['kcal', 'calories'])
      if (!name || kcal === undefined) {
        repairs.push(`hidden_additions[${index}]: dropped`)
        return
      }
      if (kcal < 0 || kcal > LIMITS.maxHiddenKcal) repairs.push(`hidden_additions[${index}]: kcal clamped`)
      hidden.push({ name, kcal: clamp(kcal, 0, LIMITS.maxHiddenKcal) })
    })
  } else if (root.hidden_additions !== undefined) repairs.push('hidden_additions: not a list, ignored')
  if (hidden.length > LIMITS.maxHidden) hidden.length = LIMITS.maxHidden

  const candidate = {
    reasoning: toText(root.reasoning, 1200),
    items,
    hidden_additions: hidden,
    notes: toText(root.notes, 600),
  }
  const checked = parsedEstimateSchema.safeParse(candidate)
  if (!checked.success) {
    const paths = [...new Set(checked.error.issues.map((issue) => issue.path.join('.') || '(root)'))].slice(0, 4)
    return schemaError(`failed validation at ${paths.join(', ')}`)
  }
  return { ok: true, estimate: checked.data, repairs }
}

/** Model text -> ParsedEstimate. Never throws. */
export function parseEstimate(text: string, options: ParseOptions = {}): ParseResult {
  if (typeof text !== 'string' || !text.trim()) return schemaError('empty reply')
  const raw = extractEstimateJson(text)
  if (raw === undefined) {
    const looksCutOff = /\{/.test(text) && !/\}\s*$/.test(text.trim())
    return schemaError(looksCutOff ? 'the reply looks cut off' : 'no JSON found')
  }
  return repairEstimate(raw, options)
}

/**
 * Same contract without `additionalProperties`, for Gemini's schema dialect (it documents
 * type/properties/required/enum/items; strictness there is not worth a 400 on an unknown keyword).
 * Client-side repair makes up the difference.
 */
function stripKeyword(value: unknown, keyword: string): unknown {
  if (Array.isArray(value)) return value.map((entry) => stripKeyword(entry, keyword))
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== keyword)
        .map(([key, entry]) => [key, stripKeyword(entry, keyword)]),
    )
  }
  return value
}

export const ESTIMATE_JSON_SCHEMA_LOOSE: Readonly<Record<string, unknown>> = Object.freeze(
  stripKeyword(ESTIMATE_JSON_SCHEMA, 'additionalProperties') as Record<string, unknown>,
)
