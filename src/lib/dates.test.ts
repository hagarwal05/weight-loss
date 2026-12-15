import { describe, expect, it } from 'vitest'
import { lastNDays, monthGrid } from './dates'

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
})
