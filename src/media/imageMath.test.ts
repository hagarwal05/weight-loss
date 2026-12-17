import { describe, expect, it } from 'vitest'
import { base64DecodedSize, base64ToBytes, blobToBase64, bytesToBase64 } from './base64'
import { findJpegMetadata, fitWithin, hasJpegMetadata, listJpegSegments, readJpegSize, readPngSize, stripJpegMetadata } from './imageMath'

describe('fitWithin', () => {
  const table: Array<[string, [number, number, number], { width: number; height: number }]> = [
    ['landscape 4032x3024 -> 1024', [4032, 3024, 1024], { width: 1024, height: 768 }],
    ['portrait 3024x4032 -> 1024', [3024, 4032, 1024], { width: 768, height: 1024 }],
    ['square', [2000, 2000, 1024], { width: 1024, height: 1024 }],
    ['exactly at the limit is untouched', [1024, 700, 1024], { width: 1024, height: 700 }],
    ['smaller than the limit is NEVER upscaled', [640, 480, 1024], { width: 640, height: 480 }],
    ['tiny stays tiny', [10, 10, 1024], { width: 10, height: 10 }],
    ['extreme panorama keeps at least 1px', [20000, 10, 1024], { width: 1024, height: 1 }],
    ['rounds to nearest', [1001, 3, 500], { width: 500, height: 1 }],
    ['odd ratio rounding', [3000, 2001, 1024], { width: 1024, height: 683 }],
  ]
  it.each(table)('%s', (_label, [w, h, max], expected) => {
    expect(fitWithin(w, h, max)).toEqual(expected)
  })

  it('preserves aspect ratio within rounding for many sizes, and never exceeds maxEdge', () => {
    for (const [w, h] of [[4032, 3024], [3024, 4032], [1920, 1080], [1080, 1920], [5000, 3333], [777, 1234]] as const) {
      const out = fitWithin(w, h, 1024)
      expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(1024)
      expect(Math.abs(out.width / out.height - w / h)).toBeLessThan(0.01)
    }
  })

  it.each([[0, 10, 10], [10, 0, 10], [-1, 10, 10], [10, 10, 0], [Number.NaN, 1, 1], [1, Number.POSITIVE_INFINITY, 1]] as const)('rejects invalid input %s,%s,%s', (w, h, m) => {
    expect(() => fitWithin(w, h, m)).toThrow(RangeError)
  })
})

describe('base64', () => {
  it('round trips arbitrary bytes, including > 32 KB (chunked)', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 31 + 7) & 0xff)
    const encoded = bytesToBase64(bytes)
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+=*$/)
    expect(base64ToBytes(encoded)).toEqual(bytes)
    expect(base64DecodedSize(encoded)).toBe(bytes.length)
  })
  it('known vectors', () => {
    expect(bytesToBase64(new Uint8Array([]))).toBe('')
    expect(bytesToBase64(new Uint8Array([102]))).toBe('Zg==')
    expect(bytesToBase64(new Uint8Array([102, 111]))).toBe('Zm8=')
    expect(bytesToBase64(new Uint8Array([102, 111, 111]))).toBe('Zm9v')
    expect(base64DecodedSize('Zg==')).toBe(1)
    expect(base64DecodedSize('Zm8=')).toBe(2)
  })
  it('blobToBase64', async () => {
    expect(await blobToBase64(new Blob([new Uint8Array([102, 111, 111])]))).toBe('Zm9v')
  })
})

// ---- JPEG fixtures built by hand ----

const SOI = [0xff, 0xd8]
const EOI = [0xff, 0xd9]
function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2
  return [0xff, marker, length >> 8, length & 0xff, ...payload]
}
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
const JFIF = segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])
/** EXIF block that contains GPS-looking bytes. */
const EXIF = segment(0xe1, [...ascii('Exif'), 0, 0, ...ascii('II*\0GPSLatitudeRef N 40.7128 GPSLongitudeRef W 74.0060')])
const XMP = segment(0xe1, [...ascii('http://ns.adobe.com/xap/1.0/'), 0, ...ascii('<x:xmpmeta>photographer</x:xmpmeta>')])
const ICC = segment(0xe2, [...ascii('ICC_PROFILE'), 0, 1, 1, ...new Array(16).fill(7)])
const IPTC = segment(0xed, [...ascii('Photoshop 3.0'), 0, ...ascii('8BIM caption')])
const COMMENT = segment(0xfe, ascii('shot at 123 Example Street'))
const DQT = segment(0xdb, [0, ...new Array(64).fill(8)])
function sof(width: number, height: number) {
  return segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0])
}
const SOS = segment(0xda, [1, 1, 0, 0, 63, 0])
const SCAN = [0x12, 0x34, 0xff, 0x00, 0x56] // entropy-coded data (with a stuffed 0xFF00)

function jpeg(...parts: number[][]): Uint8Array {
  return new Uint8Array([...SOI, ...parts.flat(), ...SOS, ...SCAN, ...EOI])
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const text = (bytes: Uint8Array) => String.fromCharCode(...bytes)

describe('JPEG metadata detection and stripping (EXIF/GPS never leave the device)', () => {
  const dirty = jpeg(JFIF, EXIF, XMP, ICC, IPTC, COMMENT, DQT, sof(4032, 3024))

  it('finds EXIF, XMP and other personal-data segments but not JFIF/ICC/tables', () => {
    expect(findJpegMetadata(dirty)).toEqual(['exif', 'xmp', 'other', 'other'])
    expect(hasJpegMetadata(dirty)).toBe(true)
    expect(hasJpegMetadata(jpeg(JFIF, ICC, DQT, sof(10, 10)))).toBe(false)
  })

  it('strip removes every personal-data segment, including GPS text, XMP, IPTC and comments', () => {
    const clean = stripJpegMetadata(dirty)
    expect(findJpegMetadata(clean)).toEqual([])
    const flat = text(clean)
    for (const needle of ['GPSLatitude', 'GPSLongitude', '40.7128', 'photographer', 'Photoshop', 'Example Street', 'Exif']) expect(flat).not.toContain(needle)
    expect(clean.length).toBeLessThan(dirty.length)
  })

  it('strip keeps everything needed to display the image: SOI, JFIF, ICC, tables, SOF, scan data, EOI', () => {
    const clean = stripJpegMetadata(dirty)
    expect(hex(clean.subarray(0, 2))).toBe('ffd8')
    expect(hex(clean.subarray(-2))).toBe('ffd9')
    expect(text(clean)).toContain('JFIF')
    expect(text(clean)).toContain('ICC_PROFILE')
    expect(readJpegSize(clean)).toEqual({ width: 4032, height: 3024 })
    expect(hex(clean)).toContain('1234ff0056') // entropy data intact
    expect(listJpegSegments(clean)?.segments.map((s) => s.marker)).toEqual([0xe0, 0xe2, 0xdb, 0xc0])
  })

  it('the result still parses with the same structure when stripped twice (idempotent)', () => {
    const once = stripJpegMetadata(dirty)
    expect(stripJpegMetadata(once)).toEqual(once)
  })

  it('a clean JPEG is returned as-is, and non-JPEG bytes are returned unchanged', () => {
    const clean = jpeg(JFIF, DQT, sof(8, 8))
    expect(stripJpegMetadata(clean)).toBe(clean)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
    expect(stripJpegMetadata(png)).toBe(png)
    expect(findJpegMetadata(png)).toEqual([])
  })

  it('fails CLOSED on a malformed JPEG header (throws rather than passing unchecked bytes along); readers never throw', () => {
    const malformed = [new Uint8Array([0xff, 0xd8]), new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2]), dirty.slice(0, 40), new Uint8Array([0xff, 0xd8, 0x00, 0x00])]
    for (const bytes of malformed) {
      expect(() => stripJpegMetadata(bytes)).toThrow(RangeError)
      expect(() => findJpegMetadata(bytes)).not.toThrow()
      expect(() => readJpegSize(bytes)).not.toThrow()
    }
    for (const bytes of [new Uint8Array([]), new Uint8Array([0xff])]) expect(stripJpegMetadata(bytes)).toBe(bytes)
  })

  it('readJpegSize reads the SOF dimensions and skips APP segments; readPngSize reads IHDR', () => {
    expect(readJpegSize(dirty)).toEqual({ width: 4032, height: 3024 })
    expect(readJpegSize(new Uint8Array([1, 2, 3]))).toBeNull()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), 0, 0, 0x07, 0x80, 0, 0, 0x04, 0x38, 8, 6, 0, 0, 0])
    expect(readPngSize(png)).toEqual({ width: 1920, height: 1080 })
    expect(readPngSize(new Uint8Array(30))).toBeNull()
  })
})

describe('against a REAL JPEG (64x48, produced by macOS sips, not hand-built)', () => {
  // Guards against the hand-built fixtures above sharing a misreading of the format.
  const HEX = 'ffd8ffe000104a46494600010100004800480000ffe1004c4578696600004d4d002a00000008000187690004000000010000001a000000000003a00100030000000100010000a00200040000000100000040a0030004000000010000003000000000ffc00011080030004003012200021101031101ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffc4001f0100030101010101010101010000000000000102030405060708090a0bffc400b51100020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9faffdb004300020202020202030202030503030305060505050506080606060606080a0808080808080a0a0a0a0a0a0a0a0c0c0c0c0c0c0e0e0e0e0e0f0f0f0f0f0f0f0f0f0fffdb00430102020204040407040407100b090b1010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010ffdd00040004ffda000c03010002110311003f00fa228a28afe773f780a4240ea6bdafe11fc23b9f88370fa96a4ef6ba2db3ed775e1e671c94427a63f89bb741cf4fb7b43f02f843c376eb6fa3e936f00518ddb03487dd9db2c7f135f559470a56c5415593e58bdbbbf91f359a71351c3cfd9c573496fe47e5b020f434b5fa91aef817c21e24b76b7d6349b79c30c6ed81641eeaeb861f81af887e2e7c23b9f87d709a969aef75a2dcbed476e5e173c84723839fe16efd0f3d6737e15ad8587b54f9a3d7cbe43cab8968e267ecdae597e678ad14515f2e7d21ffd0fa2290e70714b4873838afe773f783f533c11a15bf86bc25a568b6cbb45bdba6ef79186e763f5624d7e5d4b3fed25ff0d20554eabfda1fdab80bfbdfb0fd87cdf4ff0055e4795dff00f66afd45f046bb6fe25f09695ad5b3061716e9bb1da451b5d4fd18115d4d7edb8acb2189a749c26e2a366add51fce5c41934b17523cf51c5c65776eac2b95f1be856fe24f096aba2dca861716efb7da451b9187d18035d5572be38d76dfc37e12d575ab860a2deddf6fbc8c36a28fab102bd2c6727b29fb4dacefe963dcc2f37b48f26f756f53f2d0671cd2d20ce39a5afc00fdc4fffd1fa228a28afe773f783dabe127c5cb9f87d70fa6ea48d75a2dcbee745e5e173c17407839fe25efd473d7eded0bc77e0ff00125badc68fab5bce187ddf302c8becc8d861f88afcb7a4c03d457d4653c555f0b0f66d7347a5fa7ccf9ccd386a8e267ed13e597e7f23f5235df1df83fc376ed71ac6ad6f00519d81c348deca8b963f80af887e2dfc5cb9f883709a769c8d6ba2db36e446e1e671c07703818fe15edd4f3d3c57007414b539bf14d7c543d9db963e5d7e63caf86e8e1a5ed1be697e5f20a28a2be64fa23fffd9'
  const real = new Uint8Array(HEX.match(/../g)!.map((pair) => Number.parseInt(pair, 16)))
  const exifPayload = [...ascii('Exif'), 0, 0, ...ascii('MM'), 0, 42, ...ascii('GPSLatitude40.7128GPSLongitude-74.0060 Make Apple')]
  const injected = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, (exifPayload.length + 2) >> 8, (exifPayload.length + 2) & 0xff, ...exifPayload, ...real.subarray(2)])

  it('parses the real header and reads its true size', () => {
    expect(real[0]).toBe(0xff)
    expect(real[1]).toBe(0xd8)
    expect(readJpegSize(real)).toEqual({ width: 64, height: 48 })
    expect(listJpegSegments(real)?.segments.length).toBeGreaterThan(3)
  })

  it('removes an injected EXIF/GPS block and every other APP block, keeps size and a valid JPEG ending', () => {
    expect(findJpegMetadata(injected)).toContain('exif')
    const clean = stripJpegMetadata(injected)
    expect(findJpegMetadata(clean)).toEqual([])
    expect(readJpegSize(clean)).toEqual({ width: 64, height: 48 })
    expect(text(clean)).not.toContain('GPSLatitude')
    expect(clean.at(-2)).toBe(0xff)
    expect(clean.at(-1)).toBe(0xd9)
    const scan = (bytes: Uint8Array) => hex(bytes.subarray(listJpegSegments(bytes)!.scanStart))
    expect(scan(clean)).toBe(scan(real)) // entropy-coded image data untouched
  })
})
