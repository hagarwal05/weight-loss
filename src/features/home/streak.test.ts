import { describe, expect, it } from 'vitest'
import type { DaySummary } from '@/db'
import { currentStreak, daysSinceLastLog, loggedDaysOf } from './streak'

const TODAY = '2026-12-17'

describe('currentStreak', () => {
  const cases: [string, string[], number][] = [
    ['nothing logged', [], 0],
    ['only today', ['2026-12-17'], 1],
    ['today and the 4 days before', ['2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14', '2026-12-13'], 5],
    ['today not logged yet: the count ends yesterday', ['2026-12-16', '2026-12-15', '2026-12-14'], 3],
    ['a single missed day starts a fresh count', ['2026-12-17', '2026-12-16', '2026-12-14', '2026-12-13'], 2],
    ['yesterday and the day before, today empty', ['2026-12-16', '2026-12-15'], 2],
    ['last log two days ago: nothing current', ['2026-12-15', '2026-12-14'], 0],
    ['future days never count', ['2026-12-18', '2026-12-19'], 0],
    ['crosses a month and year boundary', ['2026-12-17', '2026-12-16', '2026-12-15', '2026-12-14', '2026-12-13', '2026-12-12', '2026-12-11', '2026-12-10', '2026-12-09', '2026-12-08', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30'], 18],
  ]
  it.each(cases)('%s', (_name, days, expected) => {
    expect(currentStreak(days, TODAY)).toBe(expected)
  })

  it('accepts a Set and counts a leap day', () => {
    const days = new Set(['2028-03-01', '2028-02-29', '2028-02-28'])
    expect(currentStreak(days, '2028-03-01')).toBe(3)
  })

  it('is not decayed or reduced by older history: an old long streak does not carry over a gap', () => {
    const old = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`)
    expect(currentStreak([...old, '2026-12-17'], TODAY)).toBe(1)
  })
})

describe('daysSinceLastLog', () => {
  it('is null when nothing was ever logged', () => {
    expect(daysSinceLastLog([], TODAY)).toBeNull()
  })
  it('is 0 today, counts back otherwise and ignores future days', () => {
    expect(daysSinceLastLog(['2026-12-17'], TODAY)).toBe(0)
    expect(daysSinceLastLog(['2026-12-10', '2026-12-14'], TODAY)).toBe(3)
    expect(daysSinceLastLog(['2026-12-20'], TODAY)).toBeNull()
  })
})

describe('loggedDaysOf', () => {
  const summary = (date: string, over: Partial<DaySummary>): DaySummary => ({ date, kcal: 0, mealCount: 0, hasWeight: false, weightKg: null, ...over })
  it('keeps days with a meal or a weigh-in and drops empty days', () => {
    const days = loggedDaysOf({
      '2026-12-15': summary('2026-12-15', { mealCount: 2, kcal: 900 }),
      '2026-12-16': summary('2026-12-16', {}),
      '2026-12-17': summary('2026-12-17', { hasWeight: true, weightKg: 80 }),
    })
    expect([...days].sort()).toEqual(['2026-12-15', '2026-12-17'])
  })
})
