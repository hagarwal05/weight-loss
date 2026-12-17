/**
 * Pure image helpers (no canvas, no DOM) so the resize pipeline's logic is unit-testable in jsdom:
 * fit-to-box maths, JPEG/PNG dimension sniffing and JPEG metadata (EXIF/GPS/XMP) detection and
 * stripping.
 *
 * Privacy: re-encoding through a canvas already drops EXIF/GPS, because the canvas holds only
 * pixels. resizeForAi still runs stripJpegMetadata() on the encoder output as a belt-and-braces
 * step, so the guarantee does not depend on a browser's encoder behaviour.
 */

export interface Size {
  width: number
  height: number
}

/** Scale down to fit maxEdge on the longer side; never upscales; never returns a zero side. */
export function fitWithin(width: number, height: number, maxEdge: number): Size {
  if (![width, height, maxEdge].every((n) => Number.isFinite(n) && n > 0)) {
    throw new RangeError('fitWithin needs positive finite numbers')
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

// ---------- JPEG segments ----------

export interface JpegSegment {
  /** Second marker byte, e.g. 0xe1 for APP1. */
  marker: number
  /** Offset of the 0xFF byte. */
  offset: number
  /** Total bytes including marker and length field. */
  length: number
}

const isSof = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

/** Header segments from SOI up to (not including) SOS, plus where the entropy-coded data starts. */
export function listJpegSegments(bytes: Uint8Array): { segments: JpegSegment[]; scanStart: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  const segments: JpegSegment[] = []
  let i = 2
  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) return null
    let marker = bytes[i + 1]!
    let offset = i
    while (marker === 0xff && i + 2 < bytes.length) {
      // fill bytes before a marker
      i += 1
      offset = i
      marker = bytes[i + 1]!
    }
    if (marker === 0xda || marker === 0xd9) return { segments, scanStart: offset }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      segments.push({ marker, offset, length: 2 })
      i = offset + 2
      continue
    }
    if (offset + 3 >= bytes.length) return null
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!
    if (length < 2 || offset + 2 + length > bytes.length) return null
    segments.push({ marker, offset, length: length + 2 })
    i = offset + 2 + length
  }
  return null
}

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...Array.from(bytes.subarray(start, start + length)))

const isIccApp2 = (bytes: Uint8Array, segment: JpegSegment) =>
  segment.marker === 0xe2 && ascii(bytes, segment.offset + 4, 11) === 'ICC_PROFILE'

/** Segments that can carry personal data: APP1 (EXIF/XMP), APP3-15 (e.g. Photoshop/IPTC), COM. APP0 JFIF and ICC are fine. */
function isMetadata(bytes: Uint8Array, segment: JpegSegment): boolean {
  if (segment.marker === 0xfe) return true
  if (segment.marker >= 0xe1 && segment.marker <= 0xef) return !isIccApp2(bytes, segment)
  return false
}

export type JpegMetadataKind = 'exif' | 'xmp' | 'other'

/** What personal-data segments a JPEG carries (empty = clean). */
export function findJpegMetadata(bytes: Uint8Array): JpegMetadataKind[] {
  const parsed = listJpegSegments(bytes)
  if (!parsed) return []
  const found: JpegMetadataKind[] = []
  for (const segment of parsed.segments) {
    if (!isMetadata(bytes, segment)) continue
    if (segment.marker === 0xe1) {
      const head = ascii(bytes, segment.offset + 4, 29)
      found.push(head.startsWith('Exif\0') ? 'exif' : head.startsWith('http://ns.adobe.com/xap') ? 'xmp' : 'other')
    } else found.push('other')
  }
  return found
}

export function hasJpegMetadata(bytes: Uint8Array): boolean {
  return findJpegMetadata(bytes).length > 0
}

/**
 * Copy of the JPEG without EXIF/GPS/XMP/IPTC/comment segments. Bytes that are not a JPEG at all
 * (no SOI) are returned unchanged. A JPEG whose header can't be parsed THROWS instead of passing
 * through: this runs on encoder output as the last privacy check, so it must fail closed.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes
  const parsed = listJpegSegments(bytes)
  if (!parsed) throw new RangeError('malformed JPEG header')
  const drop = parsed.segments.filter((segment) => isMetadata(bytes, segment))
  if (drop.length === 0) return bytes
  const removed = drop.reduce((sum, segment) => sum + segment.length, 0)
  const out = new Uint8Array(bytes.length - removed)
  let write = 0
  let read = 0
  for (const segment of drop) {
    out.set(bytes.subarray(read, segment.offset), write)
    write += segment.offset - read
    read = segment.offset + segment.length
  }
  out.set(bytes.subarray(read), write)
  return out
}

// ---------- dimensions ----------

/** Pixel size from a JPEG's SOF segment (needs the header bytes only, not the whole file). */
export function readJpegSize(bytes: Uint8Array): Size | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let i = 2
  while (i + 8 < bytes.length) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1]!
    if (marker === 0xff) {
      i += 1
      continue
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2
      continue
    }
    const length = (bytes[i + 2]! << 8) | bytes[i + 3]!
    if (isSof(marker)) {
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!
      return width > 0 && height > 0 ? { width, height } : null
    }
    if (marker === 0xda || length < 2) return null
    i += 2 + length
  }
  return null
}

export function readPngSize(bytes: Uint8Array): Size | null {
  if (bytes.length < 24 || bytes[0] !== 0x89 || ascii(bytes, 1, 3) !== 'PNG' || ascii(bytes, 12, 4) !== 'IHDR') return null
  const u32 = (at: number) => ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0
  const width = u32(16)
  const height = u32(20)
  return width > 0 && height > 0 ? { width, height } : null
}
