import { afterEach, describe, expect, it, vi } from 'vitest'
import { MediaError } from './errors'
import { createBrowserImageBackend, type DecodedImage } from './imageBackend'

const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubCanvas() {
  const ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), imageSmoothingQuality: '' }
  const convertToBlob = vi.fn(async (opts: { type: string; quality: number }) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: opts.type }))
  const instances: Array<{ width: number; height: number }> = []
  class FakeOffscreenCanvas {
    width: number
    height: number
    constructor(width: number, height: number) {
      this.width = width
      this.height = height
      instances.push(this)
    }
    getContext() {
      return ctx
    }
    convertToBlob = convertToBlob
  }
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
  return { ctx, convertToBlob, instances }
}

describe('createBrowserImageBackend: decode', () => {
  it('uses createImageBitmap with imageOrientation "from-image" (EXIF rotation) and reports the rotated size', async () => {
    const close = vi.fn()
    const createImageBitmap = vi.fn(async () => ({ width: 3024, height: 4032, close }))
    vi.stubGlobal('createImageBitmap', createImageBitmap)
    const image = await createBrowserImageBackend().decode(blob)
    expect(createImageBitmap).toHaveBeenCalledWith(blob, { imageOrientation: 'from-image' })
    expect(image).toMatchObject({ width: 3024, height: 4032 })
    image.close()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('falls back to an <img> element (which applies EXIF orientation itself) when createImageBitmap rejects', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new TypeError('unsupported option') }))
    const created = vi.fn(() => 'blob:fake')
    const revoked = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked }))
    class FakeImage {
      decoding = ''
      src = ''
      naturalWidth = 800
      naturalHeight = 600
      async decode() {}
    }
    vi.stubGlobal('Image', FakeImage)
    const image = await createBrowserImageBackend().decode(blob)
    expect(image).toMatchObject({ width: 800, height: 600 })
    expect(created).toHaveBeenCalledWith(blob)
    expect(revoked).toHaveBeenCalledWith('blob:fake') // object URL never leaks
  })

  it('throws a typed error when neither decoder exists', async () => {
    vi.stubGlobal('createImageBitmap', undefined)
    vi.stubGlobal('Image', undefined)
    const error = await createBrowserImageBackend().decode(blob).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MediaError)
    expect((error as MediaError).kind).toBe('decode-failed')
  })
})

describe('createBrowserImageBackend: encodeJpeg', () => {
  const image: DecodedImage & { source: object } = { width: 4032, height: 3024, close: () => undefined, source: { tag: 'bitmap' } }

  it('draws onto a white background at the target size and encodes image/jpeg at the given quality', async () => {
    const { ctx, convertToBlob, instances } = stubCanvas()
    const out = await createBrowserImageBackend().encodeJpeg(image, 1024, 768, 0.8)
    expect(instances[0]).toMatchObject({ width: 1024, height: 768 })
    expect(ctx.fillStyle).toBe('#ffffff')
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1024, 768)
    expect(ctx.drawImage).toHaveBeenCalledWith(image.source, 0, 0, 1024, 768)
    expect(ctx.fillRect.mock.invocationCallOrder[0]!).toBeLessThan(ctx.drawImage.mock.invocationCallOrder[0]!) // white first, then the photo
    expect(convertToBlob).toHaveBeenCalledWith({ type: 'image/jpeg', quality: 0.8 })
    expect(out.type).toBe('image/jpeg')
  })

  it('without OffscreenCanvas it uses a DOM canvas and releases its backing store', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    const ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), imageSmoothingQuality: '' }
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (cb: (b: Blob | null) => void, type: string, quality: number) => cb(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: `${type}` + (quality ? '' : '') })),
    }
    vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLElement)
    const out = await createBrowserImageBackend().encodeJpeg(image, 640, 480, 0.7)
    expect(out.type).toBe('image/jpeg')
    expect(ctx.drawImage).toHaveBeenCalledWith(image.source, 0, 0, 640, 480)
    expect(canvas.width).toBe(0) // freed: iOS Safari is stingy with canvas memory
    expect(canvas.height).toBe(0)
  })

  it('a null toBlob result is a typed error, not a crash', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    const ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), imageSmoothingQuality: '' }
    vi.spyOn(document, 'createElement').mockReturnValue({ getContext: () => ctx, toBlob: (cb: (b: Blob | null) => void) => cb(null) } as unknown as HTMLElement)
    await expect(createBrowserImageBackend().encodeJpeg(image, 10, 10, 0.5)).rejects.toMatchObject({ kind: 'decode-failed' })
  })
})
