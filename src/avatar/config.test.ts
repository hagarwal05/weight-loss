import { describe, expect, it } from 'vitest'
import { avatarLookSchema, clampBuild, clampProportion, DEFAULT_AVATAR_LOOK, normalizeAvatarConfig } from './config'
import { resolveLook, sanitizeLook } from './palettes'

describe('body fields in the stored look', () => {
  it('defaults to the default figure', () => {
    expect(DEFAULT_AVATAR_LOOK).toMatchObject({ height: 0, shoulders: 0, hips: 0, build: 0, chest: 'flat' })
  })

  it('parses an old row (no body fields) and an empty one without touching the rest', () => {
    const old = { skinTone: 'tan', hairStyle: 'bob', hairColor: 'black', facialHair: 'none', accessory: 'none', hat: 'none', clothingColor: 'plum', bodyBase: 'hip-forward', background: 'mint' }
    expect(avatarLookSchema.parse(old)).toEqual({ ...old, height: 0, shoulders: 0, hips: 0, build: 0, chest: 'flat' })
    expect(normalizeAvatarConfig({ look: old }).look).toMatchObject({ skinTone: 'tan', height: 0, chest: 'flat' })
    expect(normalizeAvatarConfig(null).look).toEqual(DEFAULT_AVATAR_LOOK)
  })

  it('keeps valid values', () => {
    const look = avatarLookSchema.parse({ height: 0.4, shoulders: -0.75, hips: 1, build: -2.5, chest: 'bust' })
    expect(look).toMatchObject({ height: 0.4, shoulders: -0.75, hips: 1, build: -2.5, chest: 'bust' })
  })

  it('clamps out-of-range numbers instead of resetting them', () => {
    const look = avatarLookSchema.parse({ height: 7, shoulders: -3, hips: 1.0001, build: 9, chest: 'bust' })
    expect(look).toMatchObject({ height: 1, shoulders: -1, hips: 1, build: 5 })
    expect(avatarLookSchema.parse({ build: -100 }).build).toBe(-5)
    expect(avatarLookSchema.parse({ height: Infinity, shoulders: -Infinity })).toMatchObject({ height: 1, shoulders: -1 })
  })

  it('snaps build to the 0.5 step and normalises -0', () => {
    expect(clampBuild(2.26)).toBe(2.5)
    expect(clampBuild(-0.2)).toBe(0)
    expect(Object.is(clampBuild(-0.2), 0)).toBe(true)
    expect(Object.is(clampProportion(-0), 0)).toBe(true)
  })

  it('resets junk (not numbers) to the default', () => {
    const look = avatarLookSchema.parse({ height: 'tall', shoulders: null, hips: Number.NaN, build: {}, chest: 'sideways' })
    expect(look).toMatchObject({ height: 0, shoulders: 0, hips: 0, build: 0, chest: 'flat' })
  })

  it('carries through resolveLook and sanitizeLook (and repairs a hand-edited look)', () => {
    const resolved = resolveLook({ height: 3, shoulders: -0.5, hips: Number.NaN, build: 4.8, chest: 'bust' })
    expect(resolved).toMatchObject({ height: 1, shoulders: -0.5, hips: 0, build: 5, chest: 'bust' })
    expect(resolveLook({ chest: 'nope' as never }).chest).toBe('flat')
    expect(resolveLook(null)).toMatchObject({ height: 0, shoulders: 0, hips: 0, build: 0, chest: 'flat' })
    const sane = sanitizeLook({ ...DEFAULT_AVATAR_LOOK, height: 5, build: -9, chest: 'x' as never })
    expect(sane).toMatchObject({ height: 1, build: -5, chest: 'flat' })
  })
})
