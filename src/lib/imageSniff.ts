/**
 * Identify an image by its magic bytes (iOS may hand over JPEG, HEIC, PNG...; REPORT §17.4 #6, D5).
 * Only the first 16 bytes are read, in memory; nothing is uploaded or stored.
 */
export type SniffedFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'heic' | 'heif' | 'avif' | 'unknown'

export function sniffImageBytes(bytes: Uint8Array): SniffedFormat {
  const at = (index: number) => bytes[index] ?? -1
  const ascii = (start: number, length: number) =>
    String.fromCharCode(...Array.from(bytes.subarray(start, start + length)))

  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'jpeg'
  if (at(0) === 0x89 && ascii(1, 3) === 'PNG') return 'png'
  if (ascii(0, 4) === 'GIF8') return 'gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp'
  if (ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 4)
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'].includes(brand)) return 'heic'
    if (['mif1', 'msf1'].includes(brand)) return 'heif'
    if (['avif', 'avis'].includes(brand)) return 'avif'
  }
  return 'unknown'
}

export async function sniffImageFile(file: Blob): Promise<SniffedFormat> {
  try {
    const buffer = await file.slice(0, 16).arrayBuffer()
    return sniffImageBytes(new Uint8Array(buffer))
  } catch {
    return 'unknown'
  }
}
