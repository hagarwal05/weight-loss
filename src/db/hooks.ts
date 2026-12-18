import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback } from 'react'
import { z } from 'zod'
import { DEFAULT_AVATAR_CONFIG, type AvatarConfig } from '@/avatar/config'
import { avatarRepo } from './avatarRepo'
import { backupNudge, type BackupNudge } from './backupState'
import { daySummaries, EMPTY_DAY_SUMMARIES, type DaySummary } from './daySummaries'
import { foodRepo } from './foodRepo'
import { goalRepo } from './goalRepo'
import { mealRepo } from './mealRepo'
import { profileRepo } from './profileRepo'
import { savedMealRepo } from './savedMealRepo'
import { getSetting, setSetting } from './settingsRepo'
import { classifyDbError } from './errors'
import { reportDbError } from './status'
import { weightRepo } from './weightRepo'
import { LOCAL_USER, type DayKey, type Food, type Goal, type Meal, type Profile, type SavedMeal, type UserId, type WeightEntry } from './types'

export interface LiveState<T> {
  data: T
  /** True until the first query result arrives (data is the fallback until then). */
  loading: boolean
}

interface Keyed<T> {
  key: string
  value: T
}

/**
 * useLiveQuery with a guaranteed value. Two things the raw hook doesn't give you:
 *  - results are tagged with the deps they were computed for, so when deps change (a new day) you
 *    get `fallback` + loading, never the previous day's data;
 *  - failures never throw into React (which would blank the screen). Recognised storage failures are
 *    published to the db status store (useDbStatus) for one shared banner; anything else is a bug and
 *    is logged. Either way the caller keeps getting `fallback`.
 */
export function useLiveState<T>(querier: () => Promise<T> | T, deps: unknown[], fallback: T): LiveState<T> {
  const key = JSON.stringify(deps)
  const result = useLiveQuery<Keyed<T>, null>(
    async () => {
      try {
        return { key, value: await querier() }
      } catch (err) {
        const storage = classifyDbError(err)
        if (storage) reportDbError(storage)
        else console.error('Live query failed:', err instanceof Error ? err.message : 'unknown error')
        return { key, value: fallback }
      }
    },
    deps,
    null,
  )
  return result && result.key === key ? { data: result.value, loading: false } : { data: fallback, loading: true }
}

const NO_WEIGHTS: WeightEntry[] = []
const NO_MEALS: Meal[] = []
const NO_FOODS: Food[] = []
const NO_SAVED: SavedMeal[] = []

/** Profile row, or null when none exists yet (also while loading; use useProfileState to tell). */
export function useProfileState(userId: UserId = LOCAL_USER): LiveState<Profile | null> {
  return useLiveState(async () => (await profileRepo.get(userId)) ?? null, [userId], null)
}

export function useProfile(userId: UserId = LOCAL_USER): Profile | null {
  return useProfileState(userId).data
}

/** Every weigh-in, oldest first. */
export function useWeights(userId: UserId = LOCAL_USER): WeightEntry[] {
  return useLiveState(() => weightRepo.listAll(userId), [userId], NO_WEIGHTS).data
}

export function useWeightOn(date: DayKey, userId: UserId = LOCAL_USER): WeightEntry | null {
  return useLiveState(async () => (await weightRepo.getByDay(date, userId)) ?? null, [date, userId], null).data
}

export function useActiveGoal(userId: UserId = LOCAL_USER): Goal | null {
  return useLiveState(async () => (await goalRepo.getActiveGoal(userId)) ?? null, [userId], null).data
}

export function useMealsForDay(date: DayKey, userId: UserId = LOCAL_USER): Meal[] {
  return useLiveState(() => mealRepo.forDay(date, userId), [date, userId], NO_MEALS).data
}

/** Per-day kcal totals and weigh-in flags for [from, to], one entry per day (calendar grid). */
export function useDaySummaries(from: DayKey, to: DayKey, userId: UserId = LOCAL_USER): Record<DayKey, DaySummary> {
  return useLiveState(() => daySummaries(from, to, userId), [from, to, userId], EMPTY_DAY_SUMMARIES as Record<DayKey, DaySummary>).data
}

export function useFavoriteFoods(userId: UserId = LOCAL_USER): Food[] {
  return useLiveState(() => foodRepo.favorites(userId), [userId], NO_FOODS).data
}

export function useRecentFoods(limit = 20, userId: UserId = LOCAL_USER): Food[] {
  return useLiveState(() => foodRepo.recents(limit, userId), [limit, userId], NO_FOODS).data
}

export function useSavedMeals(userId: UserId = LOCAL_USER): SavedMeal[] {
  return useLiveState(() => savedMealRepo.list(userId), [userId], NO_SAVED).data
}

/** Always a valid config (defaults until the row loads or when none exists). */
export function useAvatarConfig(userId: UserId = LOCAL_USER): AvatarConfig {
  return useLiveState(() => avatarRepo.get(userId), [userId], DEFAULT_AVATAR_CONFIG).data
}

/**
 * A stored setting with a fallback, plus a setter: `const [done, setDone] = useSetting('onboardingDone', false)`.
 * With a Zod schema the stored value is parsed; an invalid or missing one yields `fallback`.
 *
 * Pitfall: without a schema the stored value must have the same JS type as the fallback, or the
 * fallback wins (a guard against a corrupt backup handing a string to code expecting a number). A
 * `null` fallback therefore only ever matches a stored `null`: for a nullable number or string, pass a
 * schema (`z.number().nullable().catch(null)`), as BackupCard does for lastBackupAt.
 */
export function useSetting<T>(key: string, fallback: T, userId?: UserId): [T, (value: T) => Promise<void>]
export function useSetting<S extends z.ZodType>(key: string, schema: S, fallback: z.output<S>, userId?: UserId): [z.output<S>, (value: z.output<S>) => Promise<void>]
export function useSetting(key: string, second: unknown, third?: unknown, fourth?: UserId): [unknown, (value: never) => Promise<void>] {
  const schema = second instanceof z.ZodType ? second : null
  const fallback = schema ? third : second
  const userId = (schema ? fourth : (third as UserId | undefined)) ?? LOCAL_USER
  const { data } = useLiveState(
    async () => {
      const value = schema ? await getSetting(key, schema, userId) : await getSetting(key, fallback, userId)
      return value === undefined ? fallback : value
    },
    [key, userId],
    fallback,
  )
  const set = useCallback((value: never) => setSetting(key, value as unknown, userId), [key, userId])
  return [data, set]
}

const NO_NUDGE: BackupNudge = { due: false, reason: 'never' }

/** Live backup reminder (re-evaluates when entries are added or a backup is marked). */
export function useBackupNudge(userId: UserId = LOCAL_USER): BackupNudge {
  return useLiveState(() => backupNudge(Date.now(), userId), [userId], NO_NUDGE).data
}
