/**
 * Prepare a photo for the AI (REPORT §17.4 D5): decode with EXIF rotation, downscale to at most
 * maxEdge on the long side (never upscale), re-encode as JPEG. The canvas round trip drops EXIF,
 * GPS, XMP and every other metadata block, and stripJpegMetadata() double-checks the output bytes.
 *
 * Rejects (typed MediaError): HEIC/HEIF by magic bytes, non-images, files over 25 MB, and images
 * with an absurd pixel count (decoding one could exhaust iOS Safari's memory).
 *
 * Known limit: the image is decoded at full size before scaling. A 12 MP iPhone photo is fine; a
 * 48 MP one briefly needs ~190 MB. The pixel cap keeps worst cases bounded.
 */
import { sniffImageFile, type SniffedFormat } from '@/lib/imageSniff'
import { bytesToBase64 } from './base64'
import { MediaError } from './errors'
import { createBrowserImageBackend, type ImageBackend } from './imageBackend'
import { fitWithin, readJpegSize, readPngSize } from './imageMath'
import { cleanJpeg } from './cleanJpeg'

export const MAX_INPUT_BYTES = 25 * 1024 * 1024
export const MAX_INPUT_PIXELS = 120_000_000
export const DEFAULT_MAX_EDGE = 1024
export const DEFAULT_QUALITY = 0.8

const DECODABLE: readonly SniffedFormat[] = ['jpeg', 'png', 'webp', 'gif', 'avif']

export interface ResizeOptions {
  maxEdge?: number
  quality?: number
  /** Also return the JPEG as base64 (no data: prefix). */
  base64?: boolean
  backend?: ImageBackend
}

export interface ResizedImage {
  blob: Blob
  width: number
  height: number
  base64?: string
}

export const HEIC_MESSAGE =
  "That photo is in HEIC format, which this app can't read. Take the picture with the camera button instead, or on iPhone choose Settings > Camera > Formats > Most Compatible, or export the photo as a JPEG."

let defaultBackend: ImageBackend | undefined
export function getDefaultBackend(): ImageBackend {
  defaultBackend ??= createBrowserImageBackend()
  return defaultBackend
}

/** Shared by resizeForAi and makeThumb: format, byte and pixel checks before any decoding. */
export async function assertDecodableImage(file: Blob): Promise<SniffedFormat> {
  if (!(file instanceof Blob) || file.size === 0) throw new MediaError('not-image', "That file is empty, so there's no photo to use.")
  if (file.size > MAX_INPUT_BYTES) {
    throw new MediaError('too-large', `That photo is ${(file.size / 1024 / 1024).toFixed(0)} MB, which is too large (the limit is ${MAX_INPUT_BYTES / 1024 / 1024} MB). Pick a smaller one.`)
  }
  const format = await sniffImageFile(file)
  if (format === 'heic' || format === 'heif') throw new MediaError('heic', HEIC_MESSAGE)
  if (!DECODABLE.includes(format)) throw new MediaError('not-image', "That file isn't a photo this app can read. Pick a JPEG or PNG picture.")

  if (format === 'jpeg' || format === 'png') {
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
    const size = format === 'jpeg' ? readJpegSize(head) : readPngSize(head)
    if (size && size.width * size.height > MAX_INPUT_PIXELS) {
      throw new MediaError('too-many-pixels', `That picture is ${size.width} x ${size.height} pixels, which is too big to process safely. Pick a smaller one.`)
    }
  }
  return format
}

function assertOptions(maxEdge: number, quality: number) {
  if (!Number.isFinite(maxEdge) || maxEdge < 64 || maxEdge > 4096) throw new RangeError('maxEdge must be between 64 and 4096')
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) throw new RangeError('quality must be in (0, 1]')
}

export async function resizeForAi(file: Blob, options: ResizeOptions = {}): Promise<ResizedImage> {
  const maxEdge = options.maxEdge ?? DEFAULT_MAX_EDGE
  const quality = options.quality ?? DEFAULT_QUALITY
  assertOptions(maxEdge, quality)
  await assertDecodableImage(file)

  const backend = options.backend ?? getDefaultBackend()
  let decoded
  try {
    decoded = await backend.decode(file)
  } catch (error) {
    if (error instanceof MediaError) throw error
    throw new MediaError('decode-failed', "That photo couldn't be opened. It may be damaged; try taking it again.")
  }
  try {
    const target = fitWithin(decoded.width, decoded.height, maxEdge)
    let encoded: Blob
    try {
      encoded = await backend.encodeJpeg(decoded, target.width, target.height, quality)
    } catch (error) {
      if (error instanceof MediaError) throw error
      throw new MediaError('decode-failed', "That photo couldn't be prepared. Try taking it again.")
    }
    // The canvas drops metadata already; strip again so the privacy claim never depends on that.
    const bytes = await cleanJpeg(encoded)
    const blob = new Blob([bytes as BlobPart], { type: 'image/jpeg' })
    const result: ResizedImage = { blob, width: target.width, height: target.height }
    if (options.base64) result.base64 = bytesToBase64(bytes)
    return result
  } finally {
    decoded.close()
  }
}
