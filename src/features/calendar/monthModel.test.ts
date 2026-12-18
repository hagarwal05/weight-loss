import { describe, expect, it } from 'vitest'
import type { DaySummary } from '@/db'
import { buildGrid, cellLabel, loggedDaysIn, monthLabel, ringFraction, sameMonth, shiftMonth } from './monthModel'

const summary = (patch: Partial<DaySummary> = {}): DaySummary => ({ date: '2026-12-15', kcal: 0, mealCount: 0, hasWeight: false, weightKg: null, ...patch })

describe('buildGrid', () => {
  // December 2026 starts on a Tuesday and has 31 days: 2 leading blanks, 5 trailing, 5 weeks.
  const grid = buildGrid({ y: 2026, m: 12 }, '2026-12-17')

  it('is Sunday-first with whole weeks and blank leading/trailing days', () => {
    expect(grid.weeks).toHaveLength(5)
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true)
    const flat = grid.weeks.flat()
    expect(flat.slice(0, 3).map((c) => [c.date, c.inMonth])).toEqual([
      ['2026-11-29', false],
      ['2026-11-30', false],
      ['2026-12-01', true],
    ])
    expect(flat.filter((c) => c.inMonth)).toHaveLength(31)
    expect(flat.at(-1)).toMatchObject({ date: '2027-01-02', inMonth: false })
    expect(grid.from).toBe('2026-11-29')
    expect(grid.to).toBe('2027-01-02')
  })

  it('marks today and dims everything after it', () => {
    const flat = grid.weeks.flat()
    expect(flat.filter((c) => c.isToday).map((c) => c.date)).toEqual(['2026-12-17'])
    expect(flat.find((c) => c.date === '2026-12-18')?.isFuture).toBe(true)
    expect(flat.find((c) => c.date === '2026-12-16')?.isFuture).toBe(false)
  })

  it('fits a four-week February starting on a Sunday', () => {
    const feb = buildGrid({ y: 2026, m: 2 }, '2026-12-17')
    expect(feb.weeks).toHaveLength(4)
    expect(feb.weeks[0]?.[0]).toMatchObject({ date: '2026-02-01', inMonth: true })
  })
})

describe('month arithmetic', () => {
  it('rolls over year ends both ways', () => {
    expect(shiftMonth({ y: 2026, m: 12 }, 1)).toEqual({ y: 2027, m: 1 })
    expect(shiftMonth({ y: 2026, m: 1 }, -1)).toEqual({ y: 2025, m: 12 })
    expect(shiftMonth({ y: 2026, m: 3 }, -15)).toEqual({ y: 2024, m: 12 })
    expect(sameMonth({ y: 2026, m: 3 }, { y: 2026, m: 3 })).toBe(true)
    expect(monthLabel({ y: 2026, m: 12 })).toMatch(/December/)
  })
})

describe('ringFraction', () => {
  it('draws nothing for a day with no food', () => {
    expect(ringFraction(undefined, 2000)).toBeNull()
    expect(ringFraction(summary(), 2000)).toBeNull()
  })

  it('fills in proportion to the target and caps at a full ring when over', () => {
    expect(ringFraction(summary({ mealCount: 2, kcal: 1000 }), 2000)).toBe(0.5)
    expect(ringFraction(summary({ mealCount: 2, kcal: 3500 }), 2000)).toBe(1)
  })

  it('shows a quiet full ring for a logged day when there is no target yet', () => {
    expect(ringFraction(summary({ mealCount: 1, kcal: 300 }), null)).toBe(1)
  })
})

describe('cellLabel', () => {
  const cell = { date: '2026-12-15', day: 15, inMonth: true, isToday: false, isFuture: false }

  it('reads out calories and the weigh-in without good/bad words', () => {
    const label = cellLabel(cell, summary({ mealCount: 3, kcal: 2200, hasWeight: true, weightKg: 80 }), 2000, '80.0 kg')
    expect(label).toContain('2,200 of 2,000 calories')
    expect(label).toContain('weighed in at 80.0 kg')
    expect(label).not.toMatch(/over|under|good|bad|failed/i)
  })

  it('says nothing was logged for a past empty day, and nothing for a future one', () => {
    expect(cellLabel(cell, summary(), 2000, null)).toContain('nothing logged')
    expect(cellLabel({ ...cell, isFuture: true }, undefined, 2000, null)).not.toContain('nothing logged')
  })
})

describe('loggedDaysIn', () => {
  const grid = buildGrid({ y: 2026, m: 12 }, '2026-12-17')

  it('counts only days of the shown month, not the blank cells of the neighbouring ones', () => {
    // Nov 30 is a leading blank in the December grid; Jan 1 is a trailing blank.
    const summaries = {
      '2026-11-30': summary({ date: '2026-11-30', mealCount: 2, kcal: 900 }),
      '2027-01-01': summary({ date: '2027-01-01', mealCount: 1, kcal: 300 }),
      '2026-12-03': summary({ date: '2026-12-03', mealCount: 1, kcal: 500 }),
      '2026-12-04': summary({ date: '2026-12-04', mealCount: 0, hasWeight: true, weightKg: 80 }),
    }
    expect(loggedDaysIn(grid, summaries)).toBe(1)
  })

  it('is 0 when only a neighbouring month has food', () => {
    expect(loggedDaysIn(grid, { '2026-11-30': summary({ date: '2026-11-30', mealCount: 1, kcal: 400 }) })).toBe(0)
  })
})
