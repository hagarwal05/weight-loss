import { MediaError } from './errors'
import { stripJpegMetadata } from './imageMath'

/**
 * Encoder output -> metadata-free JPEG bytes. Fails closed: an encoder result that isn't a
 * parseable JPEG is an error, never something we pass along unchecked.
 */
export async function cleanJpeg(encoded: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await encoded.arrayBuffer())
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new MediaError('decode-failed', "This browser couldn't encode the photo as a JPEG.")
  }
  try {
    return stripJpegMetadata(bytes)
  } catch {
    throw new MediaError('decode-failed', "That photo couldn't be prepared safely. Try taking it again.")
  }
}
