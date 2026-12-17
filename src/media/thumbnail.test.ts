import { describe, expect, it, vi } from 'vitest'
import { MediaError } from './errors'
import type { DecodedImage, ImageBackend } from './imageBackend'
import { THUMB_EDGE_FACTOR, THUMB_MAX_BYTES, THUMB_MIN_EDGE, THUMB_QUALITIES, THUMB_START_EDGE, fitToBudget, makeThumb, planThumbSteps } from './thumbnail'

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
const jpegHeader = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])], { type: 'image/jpeg' })

/** Encoded size grows with pixel count and quality, like a real JPEG encoder (roughly). */
function sizedBackend(bytesPerPixelAtQ1: number, dims = { width: 3000, height: 2000 }) {
  const encodes: Array<{ w: number; h: number; q: number; size: number }> = []
  const image: DecodedImage = { ...dims, close: vi.fn() }
  const backend: ImageBackend = {
    async decode() {
      return image
    },
    async encodeJpeg(_i, w, h, q) {
      const size = Math.max(4, Math.round(w * h * q * bytesPerPixelAtQ1))
      encodes.push({ w, h, q, size })
      const bytes = new Uint8Array(size)
      bytes.set([0xff, 0xd8, 0xff, 0xd9])
      return new Blob([bytes], { type: 'image/jpeg' })
    },
  }
  return { backend, encodes, image }
}

describe('planThumbSteps (pure)', () => {
  it('runs the quality ladder at each size, then shrinks by 20% down to the minimum edge', () => {
    const steps = planThumbSteps(320, 96)
    expect(steps.slice(0, THUMB_QUALITIES.length)).toEqual(THUMB_QUALITIES.map((quality) => ({ edge: 320, quality })))
    const edges = [...new Set(steps.map((s) => s.edge))]
    expect(edges[0]).toBe(320)
    expect(edges[1]).toBe(Math.round(320 * THUMB_EDGE_FACTOR))
    expect(edges.at(-1)).toBe(96)
    for (let i = 1; i < edges.length; i++) expect(edges[i]).toBeLessThan(edges[i - 1]!)
    expect(steps.at(-1)).toEqual({ edge: 96, quality: THUMB_QUALITIES.at(-1) })
  })

  it('terminates and is finite for any start (including start below the minimum)', () => {
    expect(planThumbSteps(50, 96)).toHaveLength(THUMB_QUALITIES.length)
    expect(planThumbSteps(4000, 96).length).toBeLessThan(200)
  })
})

describe('fitToBudget (pure budget loop)', () => {
  const steps = [{ edge: 10, quality: 0.9 }, { edge: 8, quality: 0.8 }, { edge: 6, quality: 0.7 }, { edge: 4, quality: 0.6 }]

  it('returns the FIRST step that fits, and stops encoding there', async () => {
    const encode = vi.fn(async (step: { edge: number }) => ({ size: step.edge * 10 }))
    const result = await fitToBudget(steps, 70, encode)
    expect(result).toMatchObject({ size: 60, step: { edge: 6, quality: 0.7 }, attempts: 3 })
    expect(encode).toHaveBeenCalledTimes(3)
  })

  it('exactly at budget fits; one byte over does not', async () => {
    expect((await fitToBudget(steps, 100, async (s) => ({ size: s.edge * 10 })))?.attempts).toBe(1)
    expect((await fitToBudget(steps.slice(0, 1), 99, async (s) => ({ size: s.edge * 10 })))).toBeNull()
  })

  it('returns null when nothing fits and an empty plan yields null', async () => {
    expect(await fitToBudget(steps, 1, async () => ({ size: 1000 }))).toBeNull()
    expect(await fitToBudget([], 100, async () => ({ size: 1 }))).toBeNull()
  })

  it('propagates encoder errors', async () => {
    await expect(fitToBudget(steps, 100, async () => { throw new Error('boom') })).rejects.toThrow('boom')
  })
})

describe('makeThumb', () => {
  it('a typical photo fits the 50 KB budget on the first attempt at the start size', async () => {
    const { backend, encodes } = sizedBackend(0.15)
    const thumb = await makeThumb(jpegHeader, { backend })
    expect(thumb.size).toBeLessThanOrEqual(THUMB_MAX_BYTES)
    expect(thumb.type).toBe('image/jpeg')
    expect(encodes[0]).toMatchObject({ w: THUMB_START_EDGE, h: 213, q: THUMB_QUALITIES[0] })
  })

  it('a detailed photo iterates quality then size down until it fits', async () => {
    const { backend, encodes } = sizedBackend(0.9) // 320x213 q.72 = ~44k ok? make it heavier
    const heavy = sizedBackend(1.6)
    const thumb = await makeThumb(jpegHeader, { backend: heavy.backend })
    expect(thumb.size).toBeLessThanOrEqual(THUMB_MAX_BYTES)
    expect(heavy.encodes.length).toBeGreaterThan(1)
    expect(heavy.encodes.slice(0, -1).every((e) => e.size > THUMB_MAX_BYTES)).toBe(true)
    const qualitiesAtFirstEdge = heavy.encodes.filter((e) => e.w === THUMB_START_EDGE).map((e) => e.q)
    expect(qualitiesAtFirstEdge).toEqual([...THUMB_QUALITIES].slice(0, qualitiesAtFirstEdge.length))
    expect(encodes).toHaveLength(0)
    expect(backend).toBeDefined()
  })

  it('always stays within the budget for a spread of content densities', async () => {
    for (const density of [0.05, 0.3, 0.8, 1.5, 2.2]) {
      const { backend } = sizedBackend(density)
      expect((await makeThumb(jpegHeader, { backend })).size).toBeLessThanOrEqual(THUMB_MAX_BYTES)
    }
  })

  it('never upscales: a 100 px source stays at 100 px', async () => {
    const { backend, encodes } = sizedBackend(0.1, { width: 100, height: 80 })
    await makeThumb(jpegHeader, { backend })
    expect(encodes[0]).toMatchObject({ w: 100, h: 80 })
  })

  it('throws thumb-budget when even the smallest attempt is too big', async () => {
    const { backend, encodes } = sizedBackend(1000)
    const error = await makeThumb(jpegHeader, { backend }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MediaError)
    expect((error as MediaError).kind).toBe('thumb-budget')
    expect(Math.min(...encodes.map((e) => Math.max(e.w, e.h)))).toBe(THUMB_MIN_EDGE)
  })

  it('honours a custom budget and releases the decoded image', async () => {
    const { backend, image } = sizedBackend(0.5)
    const thumb = await makeThumb(jpegHeader, { backend, maxBytes: 8 * 1024 })
    expect(thumb.size).toBeLessThanOrEqual(8 * 1024)
    expect(image.close).toHaveBeenCalledTimes(1)
  })

  it('rejects HEIC and non-images like resizeForAi does', async () => {
    const { backend } = sizedBackend(0.1)
    const heic = new Blob([new Uint8Array([0, 0, 0, 24, ...ascii('ftypheic'), 0, 0, 0, 0, 0, 0, 0, 0])])
    await expect(makeThumb(heic, { backend })).rejects.toMatchObject({ kind: 'heic' })
    await expect(makeThumb(new Blob(['nope nope nope nope']), { backend })).rejects.toMatchObject({ kind: 'not-image' })
  })

  it('strips metadata from the thumbnail too', async () => {
    const payload = [...ascii('Exif'), 0, 0, ...ascii('GPS lat 40.7')]
    const exif = [0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload]
    const image: DecodedImage = { width: 500, height: 500, close: () => undefined }
    const backend: ImageBackend = {
      decode: async () => image,
      encodeJpeg: async () => new Blob([new Uint8Array([0xff, 0xd8, ...exif, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])], { type: 'image/jpeg' }),
    }
    const thumb = await makeThumb(jpegHeader, { backend })
    expect(String.fromCharCode(...new Uint8Array(await thumb.arrayBuffer()))).not.toContain('GPS')
  })

  it('fails closed if the encoder returns something that is not a parseable JPEG', async () => {
    const image: DecodedImage = { width: 500, height: 500, close: () => undefined }
    const notJpeg: ImageBackend = { decode: async () => image, encodeJpeg: async () => new Blob([new Uint8Array(64)], { type: 'image/jpeg' }) }
    await expect(makeThumb(jpegHeader, { backend: notJpeg })).rejects.toMatchObject({ kind: 'decode-failed' })
    const truncated: ImageBackend = { decode: async () => image, encodeJpeg: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2])], { type: 'image/jpeg' }) }
    await expect(makeThumb(jpegHeader, { backend: truncated })).rejects.toMatchObject({ kind: 'decode-failed' })
  })
})
