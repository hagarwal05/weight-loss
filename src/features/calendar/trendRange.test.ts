import { describe, expect, it } from 'vitest'
import { addDaysKey, computeTrend } from '@/domain'
import { pointsInRange, rangeWindow, readingsOf, staleAnchor, summarizeTrend, tableRows, yBounds } from './trendRange'

/** A daily series ending on `end`: starts at `from` kg and moves `perDay` each day. */
function series(end: string, days: number, from: number, perDay: number) {
  const readings = Array.from({ length: days }, (_, i) => ({ date: addDaysKey(end, i - days + 1), kg: from + perDay * i }))
  return computeTrend(readings)
}

describe('pointsInRange', () => {
  const all = series('2026-12-17', 200, 90, -0.05)

  it('keeps only the last N days for a bounded range', () => {
    const month = pointsInRange(all, '1M', '2026-12-17')
    expect(month[0]?.date).toBe('2026-11-17')
    expect(month.at(-1)?.date).toBe('2026-12-17')
    expect(pointsInRange(all, '3M', '2026-12-17').length).toBeGreaterThan(month.length)
  })

  it('All returns everything', () => {
    expect(pointsInRange(all, 'All', '2026-12-17')).toHaveLength(all.length)
  })

  it('slides the window back to a series that stopped a while ago, so it shows the readings instead of an empty chart', () => {
    const old = series('2026-06-01', 40, 85, -0.1)
    const points = pointsInRange(old, '1M', '2026-12-17')
    expect(points[0]?.date).toBe('2026-05-02')
    expect(points.at(-1)?.date).toBe('2026-06-01')
    expect(points.length).toBe(31)
    expect(staleAnchor(old, '1M', '2026-12-17')).toBe('2026-06-01')
  })

  it('keeps the normal today-anchored window while the newest reading is inside it', () => {
    const recent = series('2026-12-10', 60, 85, -0.1)
    expect(staleAnchor(recent, '3M', '2026-12-17')).toBeNull()
    expect(pointsInRange(recent, '3M', '2026-12-17').at(-1)?.date).toBe('2026-12-10')
    // 1M is 30 days back from today (Nov 17): the Dec 10 reading is inside it.
    expect(staleAnchor(recent, '1M', '2026-12-17')).toBeNull()
  })

  it('does not slide for All, and a future-dated newest reading still ends the window', () => {
    const old = series('2026-06-01', 40, 85, -0.1)
    expect(staleAnchor(old, 'All', '2026-12-17')).toBeNull()
    const future = series('2026-12-19', 20, 80, 0)
    expect(rangeWindow(future, '1M', '2026-12-17')).toEqual({ from: '2026-11-19', to: '2026-12-19', anchoredTo: null })
  })

  it('is empty for no data', () => {
    expect(pointsInRange([], '3M', '2026-12-17')).toEqual([])
  })
})

describe('summarizeTrend', () => {
  it('says which way the trend went, in the display unit', () => {
    const down = series('2026-12-17', 31, 90, -0.1)
    const text = summarizeTrend(down, 'metric')
    expect(text.direction).toBe('down')
    expect(text.text).toMatch(/^Trend down \d+\.\d kg over 30 days$/)
    expect(summarizeTrend(down, 'imperial').text).toMatch(/lb over 30 days$/)
  })

  it('says up for a rise', () => {
    expect(summarizeTrend(series('2026-12-17', 20, 70, 0.1), 'metric').direction).toBe('up')
  })

  it('calls a change that rounds to zero steady, never "up 0.0 kg"', () => {
    const flat = series('2026-12-17', 20, 80, 0.0001)
    expect(summarizeTrend(flat, 'metric')).toMatchObject({ direction: 'steady', text: 'Trend steady over 19 days' })
  })

  it('does not invent a trend from a single reading', () => {
    expect(summarizeTrend(series('2026-12-17', 1, 80, 0), 'metric')).toEqual({ text: 'Not enough weigh-ins for a trend yet.', direction: null })
    expect(summarizeTrend([], 'metric').direction).toBeNull()
  })
})

describe('tableRows', () => {
  it('lists real readings newest first with the trend change since the previous one', () => {
    const rows = tableRows(series('2026-12-17', 5, 80, -0.5), 'metric')
    expect(rows.map((r) => r.date)).toEqual(['2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14', '2026-12-13'])
    expect(rows[0]).toMatchObject({ weight: '78.0 kg' })
    expect(rows[0]?.change).toMatch(/^-0\.\d kg$/)
    expect(rows.at(-1)?.change).toBeNull()
  })

  it('leaves out interpolated days by default', () => {
    const gappy = computeTrend([
      { date: '2026-12-10', kg: 80 },
      { date: '2026-12-14', kg: 79 },
    ])
    expect(gappy).toHaveLength(5)
    expect(readingsOf(gappy)).toHaveLength(2)
    expect(tableRows(gappy, 'metric')).toHaveLength(2)
    expect(tableRows(gappy, 'metric', false)).toHaveLength(5)
  })
})

describe('yBounds', () => {
  it('pads the data and lands on whole-number bounds, in the display unit', () => {
    const b = yBounds([80, 82], 'metric')!
    expect(b.min).toBeLessThanOrEqual(79)
    expect(b.max).toBeGreaterThanOrEqual(83)
    expect(Number.isInteger(b.min) && Number.isInteger(b.max)).toBe(true)
    const lb = yBounds([80, 82], 'imperial')!
    expect(lb.min).toBeGreaterThan(170)
  })

  it('has no opinion about no data', () => {
    expect(yBounds([], 'metric')).toBeNull()
    expect(yBounds([Number.NaN], 'metric')).toBeNull()
  })
})
