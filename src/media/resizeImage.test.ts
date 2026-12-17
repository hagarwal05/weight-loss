import { describe, expect, it, vi } from 'vitest'
import { findJpegMetadata } from './imageMath'
import { MediaError } from './errors'
import type { DecodedImage, ImageBackend } from './imageBackend'
import { HEIC_MESSAGE, MAX_INPUT_BYTES, resizeForAi } from './resizeImage'

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
const segment = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload]

/** A "camera" JPEG with EXIF+GPS, as an iPhone would produce. */
function cameraJpeg(width = 4032, height = 3024, extraBytes = 0): Blob {
  const exif = segment(0xe1, [...ascii('Exif'), 0, 0, ...ascii('GPSLatitude 40.7128 GPSLongitude -74.0060 Make Apple')])
  const sof = segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0])
  const bytes = new Uint8Array([0xff, 0xd8, ...segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...exif, ...sof, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9, ...new Array(extraBytes).fill(0)])
  return new Blob([bytes], { type: 'image/jpeg' })
}

/**
 * Stub backend. `encoded` simulates a browser whose JPEG encoder LEAKS metadata (a worst case): the
 * pipeline must strip it anyway.
 */
function stubBackend(options: { width?: number; height?: number; leakMetadata?: boolean; decodeError?: unknown } = {}) {
  const calls: { encode: Array<{ w: number; h: number; q: number }>; closed: number } = { encode: [], closed: 0 }
  const image: DecodedImage = { width: options.width ?? 3024, height: options.height ?? 4032, close: () => void (calls.closed += 1) }
  const backend: ImageBackend = {
    async decode() {
      if (options.decodeError) throw options.decodeError
      return image
    },
    async encodeJpeg(_img, w, h, q) {
      calls.encode.push({ w, h, q })
      return options.leakMetadata ? cameraJpeg(w, h) : new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
    },
  }
  return { backend, calls }
}

async function expectMediaError(promise: Promise<unknown>, kind: MediaError['kind']) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(MediaError)
  expect((error as MediaError).kind).toBe(kind)
  return error as MediaError
}

describe('resizeForAi', () => {
  it('downscales a 3024x4032 portrait photo to 768x1024 JPEG (EXIF rotation is the backend\'s job; sizes come from the decoded, rotated image)', async () => {
    const { backend, calls } = stubBackend({ width: 3024, height: 4032 })
    const out = await resizeForAi(cameraJpeg(3024, 4032), { backend })
    expect(out).toMatchObject({ width: 768, height: 1024 })
    expect(out.blob.type).toBe('image/jpeg')
    expect(calls.encode).toEqual([{ w: 768, h: 1024, q: 0.8 }])
    expect(out.base64).toBeUndefined()
  })

  it('honours maxEdge and quality options and can return base64', async () => {
    const { backend, calls } = stubBackend({ width: 4000, height: 3000 })
    const out = await resizeForAi(cameraJpeg(4000, 3000), { backend, maxEdge: 512, quality: 0.6, base64: true })
    expect(out).toMatchObject({ width: 512, height: 384 })
    expect(calls.encode[0]).toEqual({ w: 512, h: 384, q: 0.6 })
    expect(out.base64).toBe('/9j/2Q==') // ff d8 ff d9
  })

  it('never upscales a small photo', async () => {
    const { backend, calls } = stubBackend({ width: 640, height: 480 })
    const out = await resizeForAi(cameraJpeg(640, 480), { backend })
    expect(out).toMatchObject({ width: 640, height: 480 })
    expect(calls.encode[0]).toMatchObject({ w: 640, h: 480 })
  })

  it('EXIF/GPS never reach the output, even if the browser encoder leaks them', async () => {
    const { backend } = stubBackend({ leakMetadata: true, width: 4032, height: 3024 })
    const out = await resizeForAi(cameraJpeg(), { backend, base64: true })
    const bytes = new Uint8Array(await out.blob.arrayBuffer())
    expect(findJpegMetadata(bytes)).toEqual([])
    const flat = String.fromCharCode(...bytes)
    for (const needle of ['GPSLatitude', '40.7128', 'Exif', 'Apple']) expect(flat).not.toContain(needle)
    expect(atob(out.base64!)).not.toContain('GPS')
    expect(bytes[0]).toBe(0xff)
    expect(bytes[1]).toBe(0xd8)
  })

  it('fails closed if the browser encoder returns something that is not a parseable JPEG', async () => {
    const { backend } = stubBackend()
    backend.encodeJpeg = async () => new Blob([new Uint8Array(32)], { type: 'image/jpeg' })
    await expectMediaError(resizeForAi(cameraJpeg(), { backend }), 'decode-failed')
    backend.encodeJpeg = async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2])], { type: 'image/jpeg' })
    await expectMediaError(resizeForAi(cameraJpeg(), { backend }), 'decode-failed')
  })

  it('frees the decoded image on success and on encode failure', async () => {
    const ok = stubBackend()
    await resizeForAi(cameraJpeg(), { backend: ok.backend })
    expect(ok.calls.closed).toBe(1)
    const failing = stubBackend()
    failing.backend.encodeJpeg = async () => {
      throw new Error('canvas broke')
    }
    await expectMediaError(resizeForAi(cameraJpeg(), { backend: failing.backend }), 'decode-failed')
    expect(failing.calls.closed).toBe(1)
  })

  it('rejects HEIC and HEIF by magic bytes with the friendly message, before decoding', async () => {
    const heic = new Blob([new Uint8Array([0, 0, 0, 24, ...ascii('ftypheic'), 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'image/heic' })
    const { backend } = stubBackend()
    const decode = vi.spyOn(backend, 'decode')
    const error = await expectMediaError(resizeForAi(heic, { backend }), 'heic')
    expect(error.message).toBe(HEIC_MESSAGE)
    expect(error.message).toMatch(/camera button/)
    expect(decode).not.toHaveBeenCalled()
    const mif1 = new Blob([new Uint8Array([0, 0, 0, 24, ...ascii('ftypmif1'), 0, 0, 0, 0, 0, 0, 0, 0])])
    await expectMediaError(resizeForAi(mif1, { backend }), 'heic')
  })

  it('a HEIC file mislabelled image/jpeg is still caught (bytes decide, not the MIME type)', async () => {
    const sneaky = new Blob([new Uint8Array([0, 0, 0, 24, ...ascii('ftypheix'), 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'image/jpeg' })
    await expectMediaError(resizeForAi(sneaky, { backend: stubBackend().backend }), 'heic')
  })

  it.each([
    ['plain text', new Blob(['hello world, definitely not an image'], { type: 'text/plain' })],
    ['a PDF', new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])], { type: 'application/pdf' })],
    ['an image-labelled non-image', new Blob(['<html>login</html>'], { type: 'image/jpeg' })],
    ['an empty file', new Blob([], { type: 'image/jpeg' })],
  ])('rejects %s as not-image', async (_label, blob) => {
    await expectMediaError(resizeForAi(blob, { backend: stubBackend().backend }), 'not-image')
  })

  it('rejects files over 25 MB without reading them into the decoder', async () => {
    const { backend } = stubBackend()
    const decode = vi.spyOn(backend, 'decode')
    const huge = cameraJpeg(100, 100, 0)
    Object.defineProperty(huge, 'size', { value: MAX_INPUT_BYTES + 1 })
    const error = await expectMediaError(resizeForAi(huge, { backend }), 'too-large')
    expect(error.message).toMatch(/25 MB/)
    expect(decode).not.toHaveBeenCalled()
  })

  it('accepts a file just under the limit', async () => {
    const edge = cameraJpeg(100, 100, 0)
    Object.defineProperty(edge, 'size', { value: MAX_INPUT_BYTES })
    await expect(resizeForAi(edge, { backend: stubBackend({ width: 100, height: 100 }).backend })).resolves.toBeDefined()
  })

  it('rejects a pixel-bomb (declared dimensions far beyond what a phone can decode)', async () => {
    const { backend } = stubBackend()
    const decode = vi.spyOn(backend, 'decode')
    await expectMediaError(resizeForAi(cameraJpeg(20000, 20000), { backend }), 'too-many-pixels')
    expect(decode).not.toHaveBeenCalled()
  })

  it('a decoder failure becomes a friendly decode-failed error', async () => {
    const error = await expectMediaError(resizeForAi(cameraJpeg(), { backend: stubBackend({ decodeError: new DOMException('bad', 'EncodingError') }).backend }), 'decode-failed')
    expect(error.message).toMatch(/couldn't be opened/)
  })

  it('validates options', async () => {
    const { backend } = stubBackend()
    await expect(resizeForAi(cameraJpeg(), { backend, maxEdge: 10 })).rejects.toThrow(RangeError)
    await expect(resizeForAi(cameraJpeg(), { backend, maxEdge: 99999 })).rejects.toThrow(RangeError)
    await expect(resizeForAi(cameraJpeg(), { backend, quality: 0 })).rejects.toThrow(RangeError)
    await expect(resizeForAi(cameraJpeg(), { backend, quality: 1.5 })).rejects.toThrow(RangeError)
  })

  it('PNG input is accepted (flattened on white by the backend) and gets the same treatment', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), 0, 0, 0x08, 0, 0, 0, 0x06, 0, 8, 6, 0, 0, 0])], { type: 'image/png' })
    const { backend } = stubBackend({ width: 2048, height: 1536 })
    expect(await resizeForAi(png, { backend })).toMatchObject({ width: 1024, height: 768 })
  })
})
