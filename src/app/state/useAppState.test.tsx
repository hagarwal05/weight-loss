import 'fake-indexeddb/auto'
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { goalRepo, weightRepo, type MirrorDB } from '@/db'
import { addDaysKey, toDayKey } from '@/domain'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { useAppState } from './useAppState'

const today = () => toDayKey(new Date(), { cutoffHour: 3 })

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb({ sex: 'male' })
})
afterEach(async () => {
  await disposeDb(db)
})

async function weigh(kgs: number[]) {
  for (const [i, kg] of kgs.entries()) await weightRepo.upsert({ date: addDaysKey(today(), -(kgs.length - 1 - i)), kg, note: null })
}

describe('useAppState target (the budget Home, Log and Calendar all read)', () => {
  it('budgets a deficit toward a usable goal', async () => {
    await weigh(Array.from({ length: 10 }, () => 90))
    await goalRepo.setActiveGoal({ startKg: 90, targetKg: 80, startDate: today(), targetDate: addDaysKey(today(), 150) })
    const { result } = renderHook(() => useAppState())
    await waitFor(() => expect(result.current.target).not.toBeNull())
    expect(result.current.target!.kcal).toBeLessThan(result.current.tdee!.tdee)
  })

  it('budgets nothing for a goal the app refuses (implied BMI under 18.5)', async () => {
    await weigh(Array.from({ length: 10 }, () => 70))
    // 175 cm: 52 kg is BMI 17.0, which D2 refuses.
    await goalRepo.setActiveGoal({ startKg: 70, targetKg: 52, startDate: today(), targetDate: addDaysKey(today(), 120) })
    const { result } = renderHook(() => useAppState())
    await waitFor(() => expect(result.current.params.goalRefused).toBe(true))
    expect(result.current.tdee).not.toBeNull()
    expect(result.current.target).toBeNull()
  })

  it('never gives an underweight trend a deficit', async () => {
    await weigh(Array.from({ length: 10 }, () => 52))
    await goalRepo.setActiveGoal({ startKg: 60, targetKg: 58, startDate: today(), targetDate: addDaysKey(today(), 60) })
    const { result } = renderHook(() => useAppState())
    await waitFor(() => expect(result.current.params.underweight).toBe(true))
    await waitFor(() => expect(result.current.tdee).not.toBeNull())
    expect(result.current.target!.kcal).toBeGreaterThanOrEqual(result.current.tdee!.tdee)
    expect(result.current.target!.deficitKcal).toBe(0)
  })
})

describe('useAppState goal and projection (what Home and Calendar both draw)', () => {
  const setGoal = (startKg: number, targetKg: number) => goalRepo.setActiveGoal({ startKg, targetKg, startDate: addDaysKey(today(), -40), targetDate: null })
  const ramp = (from: number, to: number, days: number) => Array.from({ length: days }, (_, i) => from + ((to - from) * i) / (days - 1))

  it('keeps a usable loss goal and projects a date toward it', async () => {
    await weigh(ramp(90, 84, 28))
    await setGoal(90, 75)
    const { result } = renderHook(() => useAppState())
    await waitFor(() => expect(result.current.projection?.status).toBe('ok'))
    expect(result.current.usableGoal?.targetKg).toBe(75)
  })

  it('drops a goal the app refuses (implied BMI under 18.5) and projects nothing, even with a falling low trend', async () => {
    // 175 cm: 60 -> 55 kg is BMI ~18, and 50 kg (BMI 16.3) is refused. A later height fix or an old backup can leave this pair.
    await weigh(ramp(60, 55, 28))
    await setGoal(60, 50)
    const { result } = renderHook(() => useAppState())
    await waitFor(() => expect(result.current.params.goalRefused).toBe(true))
    expect(result.current.params.underweight).toBe(true)
    expect(result.current.goal).not.toBeNull()
    expect(result.current.usableGoal).toBeNull()
    expect(result.current.projection).toBeNull()
  })

  it('pauses an accepted loss goal once the trend is in the low range: no goal line, no date', async () => {
    // 58 kg is BMI 18.9 (accepted), but the trend is already at BMI ~18.
    await weigh(ramp(60, 55, 28))
    await setGoal(62, 58)
    const { result } = renderHook(() => useAppState())
    await waitFor(() => expect(result.current.params.underweight).toBe(true))
    expect(result.current.params.goalRefused).toBe(false)
    expect(result.current.usableGoal).toBeNull()
    expect(result.current.projection).toBeNull()
  })

  it('keeps a gain goal while underweight, and leaves out the "heading away" nag when the trend falls', async () => {
    await weigh(ramp(56, 54, 28))
    await setGoal(56, 60)
    const { result } = renderHook(() => useAppState())
    await waitFor(() => expect(result.current.params.underweight).toBe(true))
    expect(result.current.usableGoal?.targetKg).toBe(60)
    // projectGoal itself says 'wrong-direction' here; Home deliberately stays quiet and so does every other screen.
    expect(result.current.projection).toBeNull()
  })
})
