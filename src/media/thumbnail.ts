/**
 * Optional meal thumbnail (Meal.thumb): a JPEG of at most 50 KB, found by stepping quality and then
 * size down until the budget fits. The full photo is never stored.
 */
import { cleanJpeg } from './cleanJpeg'
import { MediaError } from './errors'
import type { ImageBackend } from './imageBackend'
import { assertDecodableImage, getDefaultBackend } from './resizeImage'
import { fitWithin } from './imageMath'

export const THUMB_MAX_BYTES = 50 * 1024
export const THUMB_START_EDGE = 320
export const THUMB_MIN_EDGE = 96
export const THUMB_QUALITIES = [0.72, 0.6, 0.5, 0.4, 0.3] as const
export const THUMB_EDGE_FACTOR = 0.8

export interface ThumbStep {
  edge: number
  quality: number
}

/**
 * The (edge, quality) attempts in order: full quality ladder at each size, then 80% of the size,
 * down to the minimum edge. Pure; exported for tests.
 */
export function planThumbSteps(
  startEdge: number = THUMB_START_EDGE,
  minEdge: number = THUMB_MIN_EDGE,
  qualities: readonly number[] = THUMB_QUALITIES,
  factor: number = THUMB_EDGE_FACTOR,
): ThumbStep[] {
  const steps: ThumbStep[] = []
  let edge = startEdge
  for (;;) {
    for (const quality of qualities) steps.push({ edge: Math.round(edge), quality })
    if (edge <= minEdge) break
    edge = Math.max(minEdge, edge * factor)
  }
  return steps
}

export interface BudgetResult<T> {
  value: T
  size: number
  step: ThumbStep
  attempts: number
}

/** Try each step until `encode` returns something within maxBytes. Returns null when none fit. */
export async function fitToBudget<T extends { size: number }>(
  steps: readonly ThumbStep[],
  maxBytes: number,
  encode: (step: ThumbStep) => Promise<T>,
): Promise<BudgetResult<T> | null> {
  let attempts = 0
  for (const step of steps) {
    attempts += 1
    const value = await encode(step)
    if (value.size <= maxBytes) return { value, size: value.size, step, attempts }
  }
  return null
}

export interface ThumbOptions {
  maxBytes?: number
  startEdge?: number
  backend?: ImageBackend
}

export async function makeThumb(source: Blob, options: ThumbOptions = {}): Promise<Blob> {
  const maxBytes = options.maxBytes ?? THUMB_MAX_BYTES
  await assertDecodableImage(source)
  const backend = options.backend ?? getDefaultBackend()
  let decoded
  try {
    decoded = await backend.decode(source)
  } catch {
    throw new MediaError('decode-failed', "That photo couldn't be opened for a thumbnail.")
  }
  try {
    const steps = planThumbSteps(options.startEdge ?? THUMB_START_EDGE)
    const found = await fitToBudget(steps, maxBytes, async (step) => {
      const size = fitWithin(decoded.width, decoded.height, step.edge)
      const encoded = await backend.encodeJpeg(decoded, size.width, size.height, step.quality)
      const bytes = await cleanJpeg(encoded)
      return new Blob([bytes as BlobPart], { type: 'image/jpeg' })
    })
    if (!found) throw new MediaError('thumb-budget', "Couldn't make a small enough thumbnail for that photo.")
    return found.value
  } finally {
    decoded.close()
  }
}
