/**
 * Calendar days as local 'YYYY-MM-DD' strings (DayKey). All day arithmetic goes through UTC
 * midnights of the key's y/m/d, never epoch differences of local Dates (DST days are 23/25 h, and
 * some zones skip local midnight, so startOfDay() can be 01:00).
 */
import type { DayKey } from '@/db/types'

export const DEFAULT_CUTOFF_HOUR = 3
const MAX_CUTOFF_HOUR = 6
const MS_PER_DAY = 86_400_000

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const pad = (value: number, width: number): string => String(value).padStart(width, '0')

export const formatDayKey = (y: number, m: number, d: number): DayKey => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`

export interface YmdParts {
  y: number
  m: number
  d: number
}

/** Strict parse: rejects '2026-02-30', '2026-13-01', '2026-1-5' and years before 1000. */
export function parseDayKey(key: string): YmdParts | null {
  const match = typeof key === 'string' ? DAY_KEY_RE.exec(key) : null
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (y < 1000 || m < 1 || m > 12 || d < 1) return null
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null
  return { y, m, d }
}

export const isDayKey = (value: unknown): value is DayKey => typeof value === 'string' && parseDayKey(value) !== null

function utcMs(key: DayKey): number {
  const parts = parseDayKey(key)
  if (!parts) throw new RangeError(`Invalid day key: ${String(key)}`)
  return Date.UTC(parts.y, parts.m - 1, parts.d)
}

export function addDaysKey(key: DayKey, days: number): DayKey {
  if (!Number.isFinite(days)) throw new RangeError(`Invalid day offset: ${String(days)}`)
  const date = new Date(utcMs(key) + Math.trunc(days) * MS_PER_DAY)
  return formatDayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

/** Whole days from a to b (positive when b is later). */
export const diffDays = (a: DayKey, b: DayKey): number => Math.round((utcMs(b) - utcMs(a)) / MS_PER_DAY)

/** 'YYYY-MM-DD' compares correctly as a string; this just names the intent. */
export const compareDayKeys = (a: DayKey, b: DayKey): number => (a < b ? -1 : a > b ? 1 : 0)

/** Inclusive list of days from..to (empty if to < from). */
export function dayKeysBetween(from: DayKey, to: DayKey): DayKey[] {
  const count = diffDays(from, to) + 1
  return count > 0 ? Array.from({ length: count }, (_, i) => addDaysKey(from, i)) : []
}

/** Local noon: a Date for display/formatting that can't fall in a DST gap or slip a day. */
export function dayKeyToDate(key: DayKey): Date {
  const parts = parseDayKey(key)
  if (!parts) throw new RangeError(`Invalid day key: ${String(key)}`)
  return new Date(parts.y, parts.m - 1, parts.d, 12)
}

export function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone
}

const PARTS_OPTIONS: Intl.DateTimeFormatOptions = Object.freeze({
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
})
const formatters = new Map<string, Intl.DateTimeFormat>()
const badZones = new Set<string>()

/**
 * Cached by resolved zone name, and the device zone is re-read on every call: a PWA kept in memory
 * must follow the phone to a new zone, as the Date getters in src/lib/dates.ts do.
 */
function formatterFor(tz: string | undefined): Intl.DateTimeFormat {
  const zone = tz && !badZones.has(tz) ? tz : deviceTimeZone()
  const cached = formatters.get(zone)
  if (cached) return cached
  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat('en-US', zone ? { ...PARTS_OPTIONS, timeZone: zone } : PARTS_OPTIONS)
  } catch {
    // An unknown IANA id (old backup, odd browser) falls back to the device zone, not a crash.
    if (zone === tz) {
      badZones.add(zone)
      return formatterFor(undefined)
    }
    formatter = new Intl.DateTimeFormat('en-US', PARTS_OPTIONS)
  }
  formatters.set(zone, formatter)
  return formatter
}

export interface ZonedParts extends YmdParts {
  hour: number
}

/** Wall-clock y/m/d/hour of an instant in an IANA zone (device zone when omitted). */
export function zonedParts(date: Date, tz?: string): ZonedParts {
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid date')
  const out: ZonedParts = { y: 0, m: 0, d: 0, hour: 0 }
  for (const part of formatterFor(tz).formatToParts(date)) {
    if (part.type === 'year') out.y = Number(part.value)
    else if (part.type === 'month') out.m = Number(part.value)
    else if (part.type === 'day') out.d = Number(part.value)
    else if (part.type === 'hour') out.hour = Number(part.value) % 24
  }
  return out
}

/** Anything unusable becomes the default (3); the range is 0 (plain midnight) to 6. */
export function normalizeCutoffHour(hour: unknown): number {
  if (typeof hour !== 'number' || !Number.isFinite(hour)) return DEFAULT_CUTOFF_HOUR
  return Math.min(MAX_CUTOFF_HOUR, Math.max(0, Math.floor(hour)))
}

export interface DayKeyOptions {
  /** IANA zone the entry was made in; default = device zone. */
  tz?: string
  /** Wall-clock hours before this count as the previous day. Default 3; 0 disables. */
  cutoffHour?: number
}

/**
 * The day an entry made at `date` belongs to: the local calendar date, minus one day when the
 * local hour is before the cutoff. Decided on wall-clock fields, so DST needs no special case
 * (01:30 happens twice on fall-back and both land on the previous day; 02:xx never exists on
 * spring-forward).
 */
export function toDayKey(date: Date, options: DayKeyOptions = {}): DayKey {
  const parts = zonedParts(date, options.tz)
  const key = formatDayKey(parts.y, parts.m, parts.d)
  return parts.hour < normalizeCutoffHour(options.cutoffHour) ? addDaysKey(key, -1) : key
}

/** Plain local calendar date of a Date (e.g. a calendar-grid cell), with no late-night cutoff. */
export const calendarDayKey = (date: Date, tz?: string): DayKey => toDayKey(date, { tz, cutoffHour: 0 })
