export type MediaErrorKind =
  | 'heic' // HEIC/HEIF picked from the Files app
  | 'not-image'
  | 'too-large' // file bytes over the cap
  | 'too-many-pixels' // decompression-bomb guard
  | 'decode-failed'
  | 'thumb-budget' // could not get under the byte budget

/** Typed, user-presentable error for the photo pipeline. */
export class MediaError extends Error {
  readonly kind: MediaErrorKind
  constructor(kind: MediaErrorKind, message: string) {
    super(message)
    this.name = 'MediaError'
    this.kind = kind
  }
}

export function isMediaError(value: unknown): value is MediaError {
  return value instanceof MediaError || (value instanceof Error && value.name === 'MediaError')
}
