/**
 * The only part of the media pipeline that touches canvas/ImageBitmap. Everything else takes an
 * ImageBackend, so jsdom tests (which have neither) inject a stub.
 */
import { MediaError } from './errors'

export interface DecodedImage {
  /** Pixel size AFTER EXIF orientation has been applied. */
  width: number
  height: number
  close(): void
}

export interface ImageBackend {
  /** Decode with EXIF rotation applied. Reject (any error) when the browser can't decode it. */
  decode(blob: Blob): Promise<DecodedImage>
  /** Draw `image` scaled to width x height on a white background and encode as JPEG. */
  encodeJpeg(image: DecodedImage, width: number, height: number, quality: number): Promise<Blob>
}

interface BitmapImage extends DecodedImage {
  source: CanvasImageSource
}

function hasOffscreenCanvas(): boolean {
  return typeof OffscreenCanvas !== 'undefined'
}

async function decodeWithBitmap(blob: Blob): Promise<BitmapImage> {
  // 'from-image' = honour EXIF Orientation (iPhone photos are often stored sideways).
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
}

/** Older Safari paths: <img> applies EXIF orientation by default (CSS image-orientation: from-image). */
async function decodeWithImageElement(blob: Blob): Promise<BitmapImage> {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => undefined,
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function createBrowserImageBackend(): ImageBackend {
  return {
    async decode(blob) {
      if (typeof createImageBitmap === 'function') {
        try {
          return await decodeWithBitmap(blob)
        } catch {
          // fall through to <img>
        }
      }
      if (typeof Image === 'undefined') throw new MediaError('decode-failed', "This browser can't open that photo.")
      return decodeWithImageElement(blob)
    },

    async encodeJpeg(image, width, height, quality) {
      const source = (image as BitmapImage).source
      if (hasOffscreenCanvas()) {
        const canvas = new OffscreenCanvas(width, height)
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new MediaError('decode-failed', "This browser can't process photos.")
        ctx.fillStyle = '#ffffff' // JPEG has no alpha: transparent PNGs would otherwise turn black
        ctx.fillRect(0, 0, width, height)
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(source, 0, 0, width, height)
        return canvas.convertToBlob({ type: 'image/jpeg', quality })
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new MediaError('decode-failed', "This browser can't process photos.")
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(source, 0, 0, width, height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      // Free the backing store: iOS Safari is stingy with canvas memory.
      canvas.width = 0
      canvas.height = 0
      if (!blob) throw new MediaError('decode-failed', "This browser couldn't encode the photo.")
      return blob
    },
  }
}
