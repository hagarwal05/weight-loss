/**
 * Work in progress for the Photo and Describe sheets, kept in memory only. Leaving a sheet (AI
 * settings, the dimmed backdrop, Escape, a swipe) must not throw away a photo taken with the camera
 * (iOS does not keep those in Photos) or a finished estimate that cost a free-tier request. It is
 * restored when the sheet reopens, and dropped on Add, "Start fresh", or after a few hours. Nothing
 * here is written to disk, so a reload clears it, and the photo is never persisted.
 */
import type { DraftEdits } from '@/ai'
import type { MealSlot } from '@/db/types'
import type { ResizedImage } from '@/media'
import type { EstimateOutcome } from './runtime'

export type PendingKind = 'photo' | 'describe'

export interface PendingWork {
  /** The resized JPEG that is sent (and, if asked, shrunk into the thumbnail). The original file is not kept. */
  photo?: { resized: ResizedImage }
  hint?: string
  text?: string
  slot?: MealSlot
  outcome?: EstimateOutcome
  edits?: DraftEdits
  /** A correction typed but not sent yet. */
  correction?: string
}

/** Long enough to cover a meal and a trip to settings, short enough that yesterday's lunch never greets you. */
export const PENDING_TTL_MS = 3 * 60 * 60 * 1000

interface Entry {
  work: PendingWork
  savedAt: number
}

const entries = new Map<PendingKind, Entry>()
/** After Add the sheet is closing; a last render must not write the finished meal back. */
const closed = new Set<PendingKind>()

const hasContent = (work: PendingWork): boolean => Boolean(work.photo || work.outcome || (work.text && work.text.trim() !== ''))

export function loadPending(kind: PendingKind, now: number = Date.now()): PendingWork | null {
  closed.delete(kind)
  const entry = entries.get(kind)
  if (!entry) return null
  if (now - entry.savedAt > PENDING_TTL_MS) {
    entries.delete(kind)
    return null
  }
  return entry.work
}

/** Keep the sheet's current state. A state with nothing worth keeping removes the entry. */
export function savePending(kind: PendingKind, work: PendingWork, now: number = Date.now()): void {
  if (closed.has(kind)) return
  if (!hasContent(work)) entries.delete(kind)
  else entries.set(kind, { work, savedAt: now })
}

/** Forget this work: it was added to the diary, or the user chose to start fresh. */
export function clearPending(kind: PendingKind, options: { final?: boolean } = {}): void {
  entries.delete(kind)
  if (options.final) closed.add(kind)
}

/** Forget every kept photo, estimate and typed meal: the data wipe and a restore must not hand them to whoever starts next. */
export function clearAllPending(): void {
  entries.clear()
  closed.clear()
}

/** Tests only. */
export const resetPending = clearAllPending
