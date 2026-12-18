import { describe, expect, it } from 'vitest'
import { dailyTarget, estimateTdee } from '@/domain'
import { safeTarget } from './safeTarget'

const tdee = estimateTdee({ kg: 80, heightCm: 175, age: 36, sex: 'male', pal: 1.55 })!
const losing = dailyTarget({ trendKg: 80, goalKg: 70, weeks: 20, tdee: tdee.tdee, bmr: tdee.bmr, sex: 'male' })

describe('safeTarget', () => {
  it('passes a usable goal through untouched', () => {
    expect(safeTarget({ target: losing, tdee, goalUsable: true, underweight: false })).toBe(losing)
  })

  it('budgets nothing for a goal the app refuses, however the shared target was computed', () => {
    expect(losing.kcal).toBeLessThan(tdee.tdee)
    expect(safeTarget({ target: losing, tdee, goalUsable: false, underweight: false })).toBeNull()
  })

  it('has no target when there is none to filter', () => {
    expect(safeTarget({ target: null, tdee, goalUsable: true, underweight: false })).toBeNull()
  })

  it('never shows an underweight trend a deficit: it holds at maintenance instead', () => {
    const shown = safeTarget({ target: losing, tdee, goalUsable: true, underweight: true })!
    expect(shown.kcal).toBeGreaterThanOrEqual(tdee.tdee)
    expect(shown.deficitKcal).toBe(0)
    expect(shown.appliedRateKgPerWeek).toBe(0)
    expect(shown.warnings).toEqual([])
  })

  it('holds a paused goal at maintenance even when the trend sits below it (no surplus chasing a paused goal)', () => {
    const chasing = dailyTarget({ trendKg: 52.8, goalKg: 60, weeks: null, tdee: tdee.tdee, bmr: tdee.bmr, sex: 'male' })
    expect(chasing.kcal).toBeGreaterThan(tdee.tdee)
    const shown = safeTarget({ target: chasing, tdee, goalUsable: true, underweight: true, goalPaused: true })!
    expect(shown.kcal).toBe(tdee.tdee)
    expect(shown.appliedRateKgPerWeek).toBe(0)
  })

  it('leaves a gain target alone when underweight (eating more is the opposite of the risk)', () => {
    const gaining = dailyTarget({ trendKg: 55, goalKg: 60, weeks: 10, tdee: tdee.tdee, bmr: tdee.bmr, sex: 'male' })
    expect(safeTarget({ target: gaining, tdee, goalUsable: true, underweight: true })).toBe(gaining)
  })

  it('falls back to the calorie floor when the energy estimate is missing', () => {
    const shown = safeTarget({ target: losing, tdee: null, goalUsable: true, underweight: true })!
    expect(shown.kcal).toBe(losing.floor)
    expect(shown.deficitKcal).toBe(0)
  })
})
