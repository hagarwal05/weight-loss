import { describe, expect, it } from 'vitest'
import { sniffImageBytes } from './imageSniff'

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(values.flatMap((value) => (typeof value === 'string' ? [...value].map((c) => c.charCodeAt(0)) : [value])))

describe('sniffImageBytes', () => {
  it('detects common iPhone formats', () => {
    expect(sniffImageBytes(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg')
    expect(sniffImageBytes(bytes(0x89, 'PNG', 0x0d, 0x0a))).toBe('png')
    expect(sniffImageBytes(bytes(0, 0, 0, 0x18, 'ftypheic'))).toBe('heic')
    expect(sniffImageBytes(bytes(0, 0, 0, 0x18, 'ftypmif1'))).toBe('heif')
    expect(sniffImageBytes(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe('webp')
    expect(sniffImageBytes(bytes(1, 2, 3))).toBe('unknown')
  })
})
