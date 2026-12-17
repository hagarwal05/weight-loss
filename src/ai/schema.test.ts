import { describe, expect, it } from 'vitest'
import { ESTIMATE_JSON_SCHEMA, ESTIMATE_JSON_SCHEMA_LOOSE, estimateWireSchema, parseEstimate, stripTrailingCommas, toConfidence, toNumber } from './schema'
import { SAMPLE_MODEL_JSON, SAMPLE_TEXT } from './testUtils'

function ok(text: string) {
  const result = parseEstimate(text)
  if (!result.ok) throw new Error(`expected ok, got ${result.error.message}`)
  return result
}

function item(overrides: Record<string, unknown> = {}) {
  return { ...SAMPLE_MODEL_JSON.items[0], ...overrides }
}

function withItems(items: unknown[], extra: Record<string, unknown> = {}) {
  return JSON.stringify({ ...SAMPLE_MODEL_JSON, items, ...extra })
}

describe('ESTIMATE_JSON_SCHEMA (derived from Zod)', () => {
  const schema = ESTIMATE_JSON_SCHEMA as {
    type: string
    properties: Record<string, { type?: string; items?: { properties: Record<string, unknown>; required: string[] } }>
    required: string[]
    additionalProperties?: boolean
  }

  it('lists reasoning first so the model reasons before it commits to numbers', () => {
    expect(Object.keys(schema.properties)).toEqual(['reasoning', 'items', 'hidden_additions', 'notes'])
    expect(schema.required).toEqual(['reasoning', 'items', 'hidden_additions', 'notes'])
  })

  it('has exactly the REPORT 5.3 item fields, all required', () => {
    const itemSchema = schema.properties.items?.items
    expect(Object.keys(itemSchema!.properties)).toEqual([
      'name', 'portion_desc', 'grams_low', 'grams_mid', 'grams_high',
      'kcal_per_100g', 'protein_g', 'carbs_g', 'fat_g', 'confidence',
    ])
    expect(itemSchema!.required).toHaveLength(10)
    expect(itemSchema!.properties.confidence).toMatchObject({ enum: ['low', 'medium', 'high'] })
  })

  it('is strict for providers that support it and is a plain object (no $schema keyword)', () => {
    expect(schema.additionalProperties).toBe(false)
    expect('$schema' in schema).toBe(false)
    expect(Object.isFrozen(ESTIMATE_JSON_SCHEMA)).toBe(true)
  })

  it('the loose variant is the same contract minus additionalProperties', () => {
    expect(JSON.stringify(ESTIMATE_JSON_SCHEMA_LOOSE)).not.toContain('additionalProperties')
    expect(JSON.parse(JSON.stringify(ESTIMATE_JSON_SCHEMA_LOOSE).replace(/\s/g, ''))).toMatchObject({
      required: ['reasoning', 'items', 'hidden_additions', 'notes'],
    })
  })

  it('accepts the sample payload and rejects a missing field and an extra field (schema/Zod equivalence)', () => {
    expect(estimateWireSchema.safeParse(SAMPLE_MODEL_JSON).success).toBe(true)
    const missing = { ...SAMPLE_MODEL_JSON, items: [{ ...SAMPLE_MODEL_JSON.items[0], fat_g: undefined }] }
    expect(estimateWireSchema.safeParse(missing).success).toBe(false)
    expect(estimateWireSchema.safeParse({ ...SAMPLE_MODEL_JSON, extra: 1 }).success).toBe(false)
    expect(estimateWireSchema.safeParse({ ...SAMPLE_MODEL_JSON, items: [item({ confidence: 'sure' })] }).success).toBe(false)
  })
})

describe('parseEstimate: extraction', () => {
  it('parses bare JSON', () => {
    const { estimate, repairs } = ok(SAMPLE_TEXT)
    expect(estimate.items).toHaveLength(2)
    expect(estimate.hidden_additions).toEqual([{ name: 'cooking oil', kcal: 90 }])
    expect(repairs).toEqual([])
  })

  it('parses a ```json fence with prose before and after', () => {
    const text = `Sure! Here is the estimate:\n\`\`\`json\n${SAMPLE_TEXT}\n\`\`\`\nHope that helps, enjoy your meal.`
    expect(ok(text).estimate.items.map((i) => i.name)).toEqual(['grilled chicken breast', 'white rice, cooked'])
  })

  it('parses a bare fence without a language tag', () => {
    expect(ok(`\`\`\`\n${SAMPLE_TEXT}\n\`\`\``).estimate.items).toHaveLength(2)
  })

  it('parses JSON followed by trailing prose containing braces', () => {
    expect(ok(`${SAMPLE_TEXT}\n\nNote: values in {grams} are approximate.`).estimate.items).toHaveLength(2)
  })

  it('ignores braces inside strings when balancing', () => {
    const text = JSON.stringify({ ...SAMPLE_MODEL_JSON, reasoning: 'a } tricky { string "quoted"' })
    expect(ok(`prefix ${text} suffix`).estimate.reasoning).toBe('a } tricky { string "quoted"')
  })

  it('strips <think> blocks that leak into content', () => {
    expect(ok(`<think>maybe {"items": []}</think>\n${SAMPLE_TEXT}`).estimate.items).toHaveLength(2)
  })

  it('tolerates trailing commas and keeps commas inside strings', () => {
    const text = '{"reasoning":"a, b,","items":[{"name":"x, y","portion_desc":"","grams_low":1,"grams_mid":2,"grams_high":3,"kcal_per_100g":100,"protein_g":1,"carbs_g":1,"fat_g":1,"confidence":"low",},],"hidden_additions":[],"notes":"",}'
    const { estimate } = ok(text)
    expect(estimate.items[0]?.name).toBe('x, y')
    expect(estimate.reasoning).toBe('a, b,')
    expect(stripTrailingCommas('{"a":[1,2,],}')).toBe('{"a":[1,2]}')
  })

  it('accepts a bare array of items', () => {
    expect(ok(JSON.stringify(SAMPLE_MODEL_JSON.items)).estimate.items).toHaveLength(2)
  })

  // Unfenced JSON after reasoning prose is common; a bracketed aside is itself valid JSON and
  // used to be picked as the "array of items", failing the whole reply.
  it.each([
    ['citation-style aside', `Looking at the plate [1] I see rice and chicken.\n${SAMPLE_TEXT}\nHope that helps.`],
    ['numeric array aside', `Sizes considered: [27, 19] cm.\n${SAMPLE_TEXT}`],
    ['string array aside', `Candidates ["rice","chicken"] fit best.\n${SAMPLE_TEXT}`],
    ['empty array aside', `Nothing hidden [] so far.\n${SAMPLE_TEXT}`],
  ])('an unfenced reply with a %s in the prose still finds the estimate object', (_label, text) => {
    expect(ok(text).estimate.items.map((i) => i.name)).toEqual(['grilled chicken breast', 'white rice, cooked'])
  })

  it('prefers the estimate object over a bare item array that appears earlier', () => {
    const decoy = JSON.stringify([{ name: 'decoy', grams_mid: 1, kcal_per_100g: 1 }])
    expect(ok(`${decoy}\n${SAMPLE_TEXT}`).estimate.items).toHaveLength(2)
  })
})

describe('parseEstimate: repair', () => {
  it('turns numbers-as-strings into numbers, including units and decimal commas', () => {
    const { estimate, repairs } = ok(withItems([item({ grams_low: '90 g', grams_mid: '~120', grams_high: '1,500', kcal_per_100g: '165 kcal', protein_g: '0,5', carbs_g: '0', fat_g: '4.6' })]))
    const first = estimate.items[0]!
    expect([first.grams_low, first.grams_mid, first.grams_high]).toEqual([90, 120, 1500])
    expect(first.kcal_per_100g).toBe(165)
    expect(first.protein_g).toBe(0.5)
    expect(repairs).toEqual([])
  })

  it('reorders grams so low <= mid <= high and says so', () => {
    const { estimate, repairs } = ok(withItems([item({ grams_low: 200, grams_mid: 100, grams_high: 150 })]))
    const i = estimate.items[0]!
    expect([i.grams_low, i.grams_mid, i.grams_high]).toEqual([100, 150, 200])
    expect(repairs.some((r) => /reordered/.test(r))).toBe(true)
  })

  it('clamps negative values to zero (and drops an item left with zero weight)', () => {
    const { estimate, repairs } = ok(withItems([item({ protein_g: -5, fat_g: -1 }), item({ name: 'ghost', grams_low: -10, grams_mid: -5, grams_high: 0 })]))
    expect(estimate.items).toHaveLength(1)
    expect(estimate.items[0]).toMatchObject({ protein_g: 0, fat_g: 0 })
    expect(repairs.some((r) => /ghost.*zero weight/.test(r))).toBe(true)
  })

  it('caps absurd weights and densities instead of trusting them', () => {
    const { estimate } = ok(withItems([item({ grams_low: 10, grams_mid: 90000, grams_high: 99999, kcal_per_100g: 5000 })]))
    const i = estimate.items[0]!
    expect(i.grams_high).toBe(5000)
    expect(i.grams_mid).toBe(5000)
    expect(i.kcal_per_100g).toBe(900)
  })

  it('fills missing optional macros with 0 and flags it', () => {
    const raw = item() as Record<string, unknown>
    delete raw.protein_g
    delete raw.carbs_g
    delete raw.fat_g
    const { estimate, repairs } = ok(withItems([raw]))
    expect(estimate.items[0]).toMatchObject({ protein_g: 0, carbs_g: 0, fat_g: 0 })
    expect(repairs.some((r) => /macros missing/.test(r))).toBe(true)
  })

  it('synthesises a +/-25% range when only grams_mid is given', () => {
    const raw = item() as Record<string, unknown>
    delete raw.grams_low
    delete raw.grams_high
    const i = ok(withItems([{ ...raw, grams_mid: 200 }])).estimate.items[0]!
    expect([i.grams_low, i.grams_mid, i.grams_high]).toEqual([150, 200, 250])
  })

  it('derives kcal_per_100g from macros when it is missing, and drops the item if macros are missing too', () => {
    const noDensity = item({ grams_mid: 100, grams_low: 80, grams_high: 120, protein_g: 10, carbs_g: 20, fat_g: 5 }) as Record<string, unknown>
    delete noDensity.kcal_per_100g
    expect(ok(withItems([noDensity])).estimate.items[0]?.kcal_per_100g).toBe(165) // 4*10 + 4*20 + 9*5 per 100 g
    const bare = { name: 'mystery', grams_mid: 100 }
    const result = parseEstimate(withItems([bare]))
    expect(result.ok).toBe(false)
  })

  it('maps odd confidence values and defaults a missing one to low', () => {
    expect(toConfidence('HIGH')).toBe('high')
    expect(toConfidence('Moderate')).toBe('medium')
    expect(toConfidence(0.2)).toBe('low')
    expect(toConfidence(85)).toBe('high')
    expect(toConfidence('banana')).toBeUndefined()
    const raw = item() as Record<string, unknown>
    delete raw.confidence
    expect(ok(withItems([raw])).estimate.items[0]?.confidence).toBe('low')
  })

  it('drops unusable hidden additions but keeps good ones', () => {
    const { estimate } = ok(withItems([item()], { hidden_additions: [{ name: 'butter', kcal: '70' }, { name: '', kcal: 5 }, { kcal: 9 }, 'oops', { name: 'syrup', kcal: -20 }] }))
    expect(estimate.hidden_additions).toEqual([{ name: 'butter', kcal: 70 }, { name: 'syrup', kcal: 0 }])
  })

  it('accepts an empty items list (nothing edible) with a note', () => {
    const { estimate } = ok(JSON.stringify({ reasoning: 'Nothing here.', items: [], hidden_additions: [], notes: 'No food visible.' }))
    expect(estimate.items).toEqual([])
    expect(estimate.notes).toBe('No food visible.')
  })

  it('toNumber edge cases', () => {
    expect(toNumber('1,200 g')).toBe(1200)
    expect(toNumber('12.5')).toBe(12.5)
    expect(toNumber('about')).toBeUndefined()
    expect(toNumber(Number.NaN)).toBeUndefined()
    expect(toNumber(null)).toBeUndefined()
  })
})

describe('parseEstimate: typed schema errors', () => {
  const cases: Array<[string, string]> = [
    ['empty reply', ''],
    ['whitespace', '   \n  '],
    ['plain prose', 'I think this is about 600 calories.'],
    ['truncated JSON', '{"reasoning":"ok","items":[{"name":"rice","grams_mid":'],
    ['no items key', '{"reasoning":"x","notes":""}'],
    ['items not a list', '{"reasoning":"x","items":"rice","notes":""}'],
    ['every item unusable', withItems([{ name: 'a' }, 'string', null, { name: 'b', grams_mid: 'lots' }])],
    ['a JSON string', '"hello"'],
  ]
  it.each(cases)('%s -> AiError kind "schema"', (_label, text) => {
    const result = parseEstimate(text)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('schema')
      expect(result.error.message).toMatch(/enter the meal manually/)
    }
  })

  it('never throws, whatever the input', () => {
    for (const text of ['{', '[', '}', '{"items":[[[[', '```json', '\u0000', 'null', '[null]', '{"items":[null]}']) {
      expect(() => parseEstimate(text)).not.toThrow()
    }
  })

  it('allowEmpty accepts a reply without items (second "what did I miss?" pass)', () => {
    expect(parseEstimate('{"reasoning":"nothing missed"}', { allowEmpty: true }).ok).toBe(true)
    expect(parseEstimate('{"reasoning":"nothing missed"}').ok).toBe(false)
  })
})
