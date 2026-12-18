import { LOCAL_USER, mealRepo, useLiveState, withDb, type Food, type Meal } from '@/db'
import type { DayKey } from '@/db/types'

const NO_MEALS: Meal[] = []
const NO_FOODS: Food[] = []

/** A day's meals with a loading flag, so the screen can show a skeleton instead of a false "empty day". */
export function useDayMeals(date: DayKey): { meals: Meal[]; loading: boolean } {
  const { data, loading } = useLiveState(() => mealRepo.forDay(date), [date], NO_MEALS)
  return { meals: data, loading }
}

/** Every food the user has, alphabetical ("My foods"). */
export function useAllFoods(): { foods: Food[]; loading: boolean } {
  const { data, loading } = useLiveState(
    () =>
      withDb(async (db) => {
        const rows = await db.foods.where('userId').equals(LOCAL_USER).toArray()
        return rows.sort((a, b) => a.name.localeCompare(b.name))
      }),
    [],
    NO_FOODS,
  )
  return { foods: data, loading }
}
