import { describe, expect, it } from 'vitest'
import { DEFAULT_AVATAR_LOOK, normalizeAvatarConfig, type AvatarLook } from './config'
import {
  ACCESSORIES,
  BACKGROUNDS,
  CLOTHING_COLORS,
  DEFAULT_IDS,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  SKIN_TONES,
  accessoryById,
  backgroundById,
  clothingById,
  facialHairById,
  hairColorById,
  hairStyleById,
  hatById,
  resolveLook,
  sanitizeLook,
  skinById,
} from './palettes'
import { HAIR_PARTS } from './head/BeanHead'

const HEX = /^#[0-9a-fA-F]{6}$/

describe('palette contents (REPORT 4.3)', () => {
  it('has the required option counts', () => {
    expect(SKIN_TONES.length).toBeGreaterThanOrEqual(8)
    expect(SKIN_TONES.length).toBeLessThanOrEqual(10)
    expect(HAIR_COLORS.length).toBeGreaterThanOrEqual(7)
    expect(HAIR_STYLES.length).toBeGreaterThanOrEqual(6)
    expect(CLOTHING_COLORS).toHaveLength(8)
    expect(BACKGROUNDS.length).toBeGreaterThanOrEqual(4)
    expect(BACKGROUNDS.length).toBeLessThanOrEqual(5)
    expect(FACIAL_HAIR.map((o) => o.id)).toEqual(['none', 'stubble', 'beard'])
    expect(ACCESSORIES.map((o) => o.id)).toEqual(['none', 'round', 'tiny', 'shades'])
    expect(HATS.map((o) => o.id)).toEqual(['none', 'beanie', 'turban'])
  })

  it('keeps all six upstream Bean Heads skin pairs verbatim', () => {
    const upstream = { light: ['#fdd2b2', '#f3ab98'], yellow: ['#FBE8B3', '#EDD494'], brown: ['#D8985D', '#C6854E'], dark: ['#A56941', '#8D5638'], red: ['#CC734C', '#B56241'], black: ['#754437', '#6B3D34'] }
    for (const [id, [base, shadow]] of Object.entries(upstream)) {
      const hit = SKIN_TONES.find((s) => s.id === id)
      expect([hit?.base, hit?.shadow]).toEqual([base, shadow])
    }
  })

  it('ids are unique, labelled, and colours are valid hex, with a shadow darker than the base', () => {
    for (const list of [SKIN_TONES, HAIR_COLORS, CLOTHING_COLORS]) {
      expect(new Set(list.map((o) => o.id)).size).toBe(list.length)
      for (const o of list) {
        expect(o.label.length).toBeGreaterThan(0)
        expect(o.base).toMatch(HEX)
        expect(o.shadow).toMatch(HEX)
      }
    }
    for (const list of [HAIR_STYLES, FACIAL_HAIR, ACCESSORIES, HATS, BACKGROUNDS]) {
      expect(new Set(list.map((o) => o.id)).size).toBe(list.length)
      for (const o of list) expect(o.label.length).toBeGreaterThan(0)
    }
    for (const s of [...SKIN_TONES, ...CLOTHING_COLORS]) expect(luma(s.shadow), s.id).toBeLessThanOrEqual(luma(s.base))
  })

  it('skin tones run light to dark', () => {
    const l = SKIN_TONES.map((s) => luma(s.base))
    for (let i = 1; i < l.length; i++) expect(l[i]!, SKIN_TONES[i]!.id).toBeLessThanOrEqual(l[i - 1]!)
    expect(l[0]!).toBeGreaterThan(l[l.length - 1]! + 100)
  })

  it('every hair style id maps to a real head part, and backgrounds are gradients or the host default', () => {
    for (const s of HAIR_STYLES) expect(HAIR_PARTS[s.value]).toBeDefined()
    expect(BACKGROUNDS[0]).toMatchObject({ id: 'default', stops: null })
    for (const b of BACKGROUNDS.slice(1)) {
      expect(b.stops).toHaveLength(2)
      for (const c of b.stops ?? []) expect(c).toMatch(HEX)
    }
  })

  it('teal is the default outfit and is the first one offered', () => {
    expect(CLOTHING_COLORS[0]?.id).toBe('teal')
    expect(CLOTHING_COLORS.map((c) => c.id)).toContain('coral')
    expect(CLOTHING_COLORS[0]?.base).toBe('#32b699')
  })
})

describe('defaults match config.ts', () => {
  it('DEFAULT_IDS equals DEFAULT_AVATAR_LOOK (apart from the body fields, which are not palette ids)', () => {
    const { bodyBase: _b, height: _h, shoulders: _s, hips: _p, build: _u, chest: _c, ...rest } = DEFAULT_AVATAR_LOOK
    expect(rest).toEqual(DEFAULT_IDS)
  })

  it('every default id exists in its palette', () => {
    expect(SKIN_TONES.some((o) => o.id === DEFAULT_IDS.skinTone)).toBe(true)
    expect(HAIR_STYLES.some((o) => o.id === DEFAULT_IDS.hairStyle)).toBe(true)
    expect(HAIR_COLORS.some((o) => o.id === DEFAULT_IDS.hairColor)).toBe(true)
    expect(FACIAL_HAIR.some((o) => o.id === DEFAULT_IDS.facialHair)).toBe(true)
    expect(ACCESSORIES.some((o) => o.id === DEFAULT_IDS.accessory)).toBe(true)
    expect(HATS.some((o) => o.id === DEFAULT_IDS.hat)).toBe(true)
    expect(CLOTHING_COLORS.some((o) => o.id === DEFAULT_IDS.clothingColor)).toBe(true)
    expect(BACKGROUNDS.some((o) => o.id === DEFAULT_IDS.background)).toBe(true)
  })
})

describe('unknown ids fall back to the default and never throw', () => {
  const junk: unknown[] = ['nope', '', 'BROWN', ' brown', undefined, null, 42, {}, [], NaN, '__proto__', 'constructor', 'toString']

  it.each(junk.map((j) => [String(j), j]))('lookups with %s', (_label, id) => {
    expect(skinById(id).id).toBe(id === 'brown' ? 'brown' : DEFAULT_IDS.skinTone)
    expect(hairColorById(id).id).toBe(DEFAULT_IDS.hairColor)
    expect(hairStyleById(id).id).toBe(DEFAULT_IDS.hairStyle)
    expect(facialHairById(id).id).toBe(DEFAULT_IDS.facialHair)
    expect(accessoryById(id).id).toBe(DEFAULT_IDS.accessory)
    expect(hatById(id).id).toBe(DEFAULT_IDS.hat)
    expect(clothingById(id).id).toBe(DEFAULT_IDS.clothingColor)
    expect(backgroundById(id).id).toBe(DEFAULT_IDS.background)
  })

  it('known ids resolve to themselves', () => {
    expect(skinById('bronze').id).toBe('bronze')
    expect(clothingById('coral').base).toBe('#f37e61')
    expect(hairStyleById('afro').value).toBe('afro')
    expect(facialHairById('beard').value).toBe('mediumBeard')
    expect(accessoryById('shades').value).toBe('shades')
    expect(hatById('turban').value).toBe('turban')
  })

  it('resolveLook handles null, undefined, empty and garbage objects', () => {
    for (const input of [null, undefined, {}, { skinTone: 'x', hairStyle: 5, bodyBase: 'sideways' }]) {
      const r = resolveLook(input as Partial<AvatarLook> | null | undefined)
      expect(r.skin.id).toBe(DEFAULT_IDS.skinTone)
      expect(r.hairStyle).toBe('short')
      expect(r.hat).toBe('none')
      expect(r.clothing.id).toBe('teal')
      expect(r.bodyBase).toBe('belly-forward')
      expect(r.background.stops).toBeNull()
    }
  })

  it('sanitizeLook rewrites every unknown id to a known one and keeps valid ones and bodyBase', () => {
    const out = sanitizeLook({ ...DEFAULT_AVATAR_LOOK, skinTone: 'zzz', hairStyle: 'zzz', hairColor: 'zzz', facialHair: 'zzz', accessory: 'zzz', hat: 'zzz', clothingColor: 'zzz', bodyBase: 'hip-forward', background: 'zzz' })
    expect(out).toEqual({ ...DEFAULT_AVATAR_LOOK, bodyBase: 'hip-forward' })
    expect(sanitizeLook({ ...DEFAULT_AVATAR_LOOK, skinTone: 'bronze', hat: 'beanie' })).toMatchObject({ skinTone: 'bronze', hat: 'beanie' })
  })

  it('an old backup with unknown ids still renders: normalizeAvatarConfig then resolveLook', () => {
    const cfg = normalizeAvatarConfig({ look: { skinTone: 'future-tone', hat: 'fez', bodyBase: 'neutral' }, settings: { healthStyle: 'rainbow' } })
    expect(cfg.settings.healthStyle).toBe('vitality')
    const look = resolveLook(cfg.look)
    expect(look.skin.id).toBe('brown')
    expect(look.hat).toBe('none')
    expect(look.bodyBase).toBe('neutral')
  })
})

const luma = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)
}
