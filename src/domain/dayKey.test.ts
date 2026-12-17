import { describe, expect, it } from 'vitest'
import {
  addDaysKey,
  calendarDayKey,
  compareDayKeys,
  dayKeyToDate,
  dayKeysBetween,
  diffDays,
  isDayKey,
  normalizeCutoffHour,
  parseDayKey,
  toDayKey,
  zonedParts,
} from './dayKey'

const NY = 'America/New_York'

describe('dayKey parsing and arithmetic', () => {
  it.each(['2026-02-30', '2026-13-01', '2026-00-10', '2026-1-5', '2026-01-00', '26-01-01', '', 'x', '2026-01-01T00:00'])(
    'rejects %j',
    (key) => {
      expect(isDayKey(key)).toBe(false)
    },
  )

  it('accepts leap days only in leap years', () => {
    expect(isDayKey('2028-02-29')).toBe(true)
    expect(isDayKey('2026-02-29')).toBe(false)
    expect(isDayKey('2100-02-29')).toBe(false)
    expect(parseDayKey('2026-12-16')).toEqual({ y: 2026, m: 12, d: 16 })
    expect(isDayKey(20261216)).toBe(false)
  })

  it('adds days across month, year and leap boundaries', () => {
    expect(addDaysKey('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysKey('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDaysKey('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDaysKey('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDaysKey('2026-12-16', 0)).toBe('2026-12-16')
    expect(addDaysKey('2026-01-01', 365)).toBe('2027-01-01')
  })

  it('diffs whole days with no DST error', () => {
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2) // spring-forward in the US
    expect(diffDays('2026-10-31', '2026-11-02')).toBe(2) // fall-back
    expect(diffDays('2026-12-16', '2026-12-10')).toBe(-6)
    expect(diffDays('2026-12-16', '2026-12-16')).toBe(0)
    expect(diffDays('2024-01-01', '2029-01-01')).toBe(1827)
  })

  it('throws a clear error on a bad key instead of returning NaN dates', () => {
    expect(() => addDaysKey('nope', 1)).toThrow(RangeError)
    expect(() => diffDays('2026-02-30', '2026-03-01')).toThrow(RangeError)
    expect(() => dayKeyToDate('nope')).toThrow(RangeError)
  })

  it('lists inclusive ranges and compares', () => {
    expect(dayKeysBetween('2026-02-27', '2026-03-02')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02'])
    expect(dayKeysBetween('2026-03-02', '2026-03-02')).toEqual(['2026-03-02'])
    expect(dayKeysBetween('2026-03-03', '2026-03-02')).toEqual([])
    expect(compareDayKeys('2026-01-01', '2026-01-02')).toBe(-1)
    expect(compareDayKeys('2026-01-02', '2026-01-02')).toBe(0)
  })

  it('makes a noon Date that keeps its calendar day', () => {
    const date = dayKeyToDate('2026-03-08')
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 2, 8, 12])
  })
})

describe('toDayKey (03:00 late-night cutoff)', () => {
  it('attributes 00:00-02:59 local to the previous day and 03:00 onward to today', () => {
    // 2026-12-16 in New York is UTC-5.
    expect(toDayKey(new Date('2026-12-16T07:59:00Z'), { tz: NY })).toBe('2026-12-15') // 02:59
    expect(toDayKey(new Date('2026-12-16T08:00:00Z'), { tz: NY })).toBe('2026-12-16') // 03:00
    expect(toDayKey(new Date('2026-12-16T05:00:00Z'), { tz: NY })).toBe('2026-12-15') // 00:00
    expect(toDayKey(new Date('2026-12-16T04:59:00Z'), { tz: NY })).toBe('2026-12-15') // 23:59 the day before
    expect(toDayKey(new Date('2026-12-17T04:59:59Z'), { tz: NY })).toBe('2026-12-16') // 23:59:59
  })

  it('crosses month and year boundaries', () => {
    expect(toDayKey(new Date('2027-01-01T06:00:00Z'), { tz: NY })).toBe('2026-12-31') // 01:00 Jan 1
    expect(toDayKey(new Date('2028-03-01T06:00:00Z'), { tz: NY })).toBe('2028-02-29') // 01:00 Mar 1, leap year
  })

  it('honours a custom cutoff, 0 (plain midnight) and bad values', () => {
    const at0130 = new Date('2026-12-16T06:30:00Z') // 01:30 in New York
    expect(toDayKey(at0130, { tz: NY, cutoffHour: 0 })).toBe('2026-12-16')
    expect(toDayKey(at0130, { tz: NY, cutoffHour: 1 })).toBe('2026-12-16')
    expect(toDayKey(at0130, { tz: NY, cutoffHour: 2 })).toBe('2026-12-15')
    expect(toDayKey(at0130, { tz: NY, cutoffHour: Number.NaN })).toBe('2026-12-15') // default 3
    expect(toDayKey(at0130, { tz: NY, cutoffHour: -4 })).toBe('2026-12-16') // clamped to 0
    expect(normalizeCutoffHour(99)).toBe(6)
    expect(normalizeCutoffHour(undefined)).toBe(3)
    expect(normalizeCutoffHour(2.9)).toBe(2)
  })

  it('handles spring-forward (02:00 -> 03:00 on 2026-03-08 in New York)', () => {
    expect(zonedParts(new Date('2026-03-08T05:00:00Z'), NY).hour).toBe(0)
    expect(zonedParts(new Date('2026-03-08T06:59:00Z'), NY).hour).toBe(1)
    expect(zonedParts(new Date('2026-03-08T07:00:00Z'), NY).hour).toBe(3) // 02:xx never exists
    expect(toDayKey(new Date('2026-03-08T06:59:00Z'), { tz: NY })).toBe('2026-03-07') // 01:59 EST
    expect(toDayKey(new Date('2026-03-08T07:00:00Z'), { tz: NY })).toBe('2026-03-08') // 03:00 EDT
  })

  it('handles fall-back (01:30 happens twice on 2026-11-01 in New York)', () => {
    const first = new Date('2026-11-01T05:30:00Z') // 01:30 EDT
    const second = new Date('2026-11-01T06:30:00Z') // 01:30 EST
    expect(zonedParts(first, NY).hour).toBe(1)
    expect(zonedParts(second, NY).hour).toBe(1)
    expect(toDayKey(first, { tz: NY })).toBe('2026-10-31')
    expect(toDayKey(second, { tz: NY })).toBe('2026-10-31')
    expect(toDayKey(new Date('2026-11-01T08:00:00Z'), { tz: NY })).toBe('2026-11-01') // 03:00 EST
  })

  it('reads hour 0, never 24, at local midnight', () => {
    expect(zonedParts(new Date('2026-12-16T05:00:00Z'), NY)).toEqual({ y: 2026, m: 12, d: 16, hour: 0 })
  })

  it('works for half-hour and far-east zones', () => {
    // 2026-12-16T21:30Z is 03:00 on the 17th in Kolkata (+5:30) and 11:30 on the 17th in Kiritimati (+14).
    expect(toDayKey(new Date('2026-12-16T21:30:00Z'), { tz: 'Asia/Kolkata' })).toBe('2026-12-17')
    expect(toDayKey(new Date('2026-12-16T21:29:00Z'), { tz: 'Asia/Kolkata' })).toBe('2026-12-16')
    expect(toDayKey(new Date('2026-12-16T21:30:00Z'), { tz: 'Pacific/Kiritimati' })).toBe('2026-12-17')
    expect(toDayKey(new Date('2026-12-16T12:59:00Z'), { tz: 'Pacific/Kiritimati' })).toBe('2026-12-16') // 02:59 on the 17th
  })

  it('falls back to the device zone for an unknown IANA id instead of throwing', () => {
    expect(() => toDayKey(new Date('2026-12-16T12:00:00Z'), { tz: 'Mars/Olympus' })).not.toThrow()
  })

  it('throws on an invalid Date rather than returning garbage', () => {
    expect(() => toDayKey(new Date(Number.NaN))).toThrow(RangeError)
  })

  it('calendarDayKey ignores the cutoff', () => {
    expect(calendarDayKey(new Date('2026-12-16T06:30:00Z'), NY)).toBe('2026-12-16')
  })
})
