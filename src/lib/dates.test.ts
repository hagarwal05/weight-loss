import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSameDay, lastNDays, monthGrid, startOfDay } from './dates'

describe('dates', () => {
  it('builds full Sunday-first weeks for a month', () => {
    const weeks = monthGrid(new Date(2026, 11, 15)) // December 2026 starts on a Tuesday
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(weeks[0]![0]!.date.getDay()).toBe(0)
    expect(weeks[0]![2]!.date.getDate()).toBe(1)
    expect(weeks.flat().filter((cell) => cell.inMonth)).toHaveLength(31)
  })

  it('lists the last N days ending today', () => {
    const days = lastNDays(new Date(2026, 11, 15, 18), 7)
    expect(days).toHaveLength(7)
    expect(days[6]!.getDate()).toBe(15)
    expect(days[0]!.getDate()).toBe(9)
  })

  describe('zones where DST skips local midnight', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    // Regression: startOfDay is the first instant of the day, which is 01:00 on these days. The
    // calendar helpers must still produce the right calendar dates.
    it.each([
      ['America/Havana', [2026, 2, 8]],
      ['America/Santiago', [2026, 8, 6]],
    ] as const)('keeps calendar dates correct in %s', (tz, [y, m, d]) => {
      vi.stubEnv('TZ', tz)
      const start = startOfDay(new Date(y, m, d, 15))
      expect(start.getHours()).toBe(1)
      expect([start.getFullYear(), start.getMonth(), start.getDate()]).toEqual([y, m, d])
      expect(isSameDay(start, new Date(y, m, d, 23))).toBe(true)
      const days = lastNDays(new Date(y, m, d + 2, 12), 5)
      expect(days.map((day) => day.getDate())).toEqual(Array.from({ length: 5 }, (_, i) => new Date(y, m, d - 2 + i).getDate()))
      const cells = monthGrid(new Date(y, m, d)).flat().filter((cell) => cell.inMonth)
      expect(cells).toHaveLength(new Date(y, m + 1, 0).getDate())
    })
  })
})
