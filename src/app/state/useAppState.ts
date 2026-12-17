/**
 * The one place that turns stored rows into what the screens show: trend series, avatar params,
 * daily target, goal projection. SHARED by Home, You, the weigh-in sheet and the calendar, so every
 * screen agrees on the same numbers. Pure derivation over live Dexie queries; nothing is stored.
 */
import { useMemo } from 'react'
import { useActiveGoal, useAvatarConfig, useMealsForDay, useProfileState, useWeights } from '@/db'
import type { Goal, Meal, Profile, WeightEntry } from '@/db/types'
import type { AvatarConfig } from '@/avatar/config'
import {
  type AvatarParams,
  type DailyTarget,
  type GoalProjection,
  type TdeeEstimate,
  type TrendPoint,
  adultGate,
  ageFromBirthYear,
  computeAvatarParams,
  computeTrend,
  dailyTarget,
  estimateTdee,
  latestPoint,
  projectGoal,
  toDayKey,
  weeksUntil,
} from '@/domain'
import { useNow } from '@/lib/useNow'

export interface AppState {
  /** False until the first live query resolves (avoid flashing onboarding). */
  ready: boolean
  today: string
  profile: Profile | null
  weights: WeightEntry[]
  goal: Goal | null
  avatar: AvatarConfig
  series: TrendPoint[]
  trendKg: number | null
  latestWeight: WeightEntry | null
  todayMeals: Meal[]
  todayKcal: number
  loggedToday: boolean
  params: AvatarParams
  /** null when there is no profile/trend or the adult gate is closed. */
  tdee: TdeeEstimate | null
  target: DailyTarget | null
  projection: GoalProjection | null
  /** BMI categories and calorie targets are only shown to confirmed adults (REPORT §9.2). */
  adult: boolean
}

export function sumKcal(meals: readonly Meal[]): number {
  return meals.reduce((total, meal) => total + meal.items.reduce((sum, item) => sum + (Number.isFinite(item.kcal) ? item.kcal : 0), 0), 0)
}

export function useAppState(): AppState {
  const now = useNow()
  const profileState = useProfileState()
  const profile = profileState.data
  const today = toDayKey(now, { cutoffHour: profile?.dayCutoffHour })
  const weights = useWeights()
  const goal = useActiveGoal()
  const avatar = useAvatarConfig()
  const todayMeals = useMealsForDay(today)

  return useMemo(() => {
    const series = computeTrend(weights)
    const last = latestPoint(series)
    const trendKg = last?.trend ?? null
    const latestWeight = weights[weights.length - 1] ?? null
    const todayKcal = sumKcal(todayMeals)
    const loggedToday = todayMeals.length > 0 || latestWeight?.date === today
    const adult = profile ? adultGate(profile, today).allowed : false
    const params = computeAvatarParams({
      series,
      heightCm: profile?.heightCm ?? Number.NaN,
      today,
      goal: goal ? { startKg: goal.startKg, targetKg: goal.targetKg } : null,
      expressionMode: avatar.settings.expressionMode,
      ethnicityCutoffs: profile?.ethnicityCutoffs ?? false,
      loggedToday,
    })
    const tdee = profile && trendKg !== null && adult
      ? estimateTdee({
          kg: trendKg,
          heightCm: profile.heightCm,
          age: ageFromBirthYear(profile.birthYear, today),
          sex: profile.sex,
          pal: profile.pal,
        })
      : null
    const target = tdee && goal && trendKg !== null
      ? dailyTarget({
          trendKg,
          goalKg: goal.targetKg,
          weeks: weeksUntil(goal.targetDate, today),
          tdee: tdee.tdee,
          bmr: tdee.bmr,
          sex: profile?.sex ?? null,
        })
      : null
    const projection = goal ? projectGoal(series, goal.targetKg, today) : null
    return {
      ready: !profileState.loading,
      today,
      profile,
      weights,
      goal,
      avatar,
      series,
      trendKg,
      latestWeight,
      todayMeals,
      todayKcal,
      loggedToday,
      params,
      tdee,
      target,
      projection,
      adult,
    }
  }, [profileState.loading, profile, weights, goal, avatar, todayMeals, today])
}
