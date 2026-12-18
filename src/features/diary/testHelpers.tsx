/** Shared by the diary and calendar tests: render the real app at a path, and seed rows. Test-only (never imported by app code). */
import { createMemoryHistory } from '@tanstack/react-router'
import { act, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { App } from '@/app/App'
import { createAppRouter } from '@/app/router'
import { closeSheet } from '@/app/sheets'
import type { Food, Meal, MealItem, MealSlot, WeightEntry } from '@/db/types'
import type { MirrorDB } from '@/db'
import { addDaysKey, toDayKey } from '@/domain'
import { diaryStore } from './diaryStore'

export const NOW = Date.now()
export const today = (): string => toDayKey(new Date(), { cutoffHour: 3 })

/** Mount the whole app (router, shell, sheet host, toast layer) into #root like src/main.tsx. */
export async function renderApp(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }))
  await act(async () => {
    await router.load()
  })
  const root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  render(<App router={router} />, { container: root })
  await screen.findByRole('navigation', { name: 'Main' })
  return router
}

/** Call from afterEach: nothing may leak into the next test. */
export function resetUi(): void {
  act(() => {
    toast.dismiss()
    closeSheet()
    diaryStore.set({ selected: null, onLog: false, tab: null })
  })
  document.getElementById('root')?.remove()
}

export const item = (name: string, kcal: number, grams = 100, extra: Partial<MealItem> = {}): MealItem => ({
  foodId: null,
  name,
  grams,
  kcal,
  protein: 5,
  carbs: 20,
  fat: 3,
  ...extra,
})

export const AI_ESTIMATE = { provider: 'gemini', model: 'gemini-test', confidence: 'medium' as const, kcalLow: 480, kcalHigh: 720, gramsLow: 240, gramsHigh: 360 }

export async function seedMeal(db: MirrorDB, date: string, slot: MealSlot, items: MealItem[], extra: Partial<Meal> = {}): Promise<number> {
  return db.meals.add({ userId: 'local', date, slot, items, createdAt: NOW, updatedAt: NOW, ...extra })
}

export async function seedFood(db: MirrorDB, food: Partial<Food> & { name: string }): Promise<number> {
  return db.foods.add({
    userId: 'local',
    brand: null,
    per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 },
    portions: [],
    source: 'user',
    favorite: false,
    lastUsedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...food,
  })
}

/** One weigh-in per day for `kgs.length` days ending `endOffset` days from today (oldest first). */
export async function seedWeights(db: MirrorDB, kgs: number[], endOffset = 0): Promise<void> {
  const end = addDaysKey(today(), endOffset)
  await db.weights.bulkPut(
    kgs.map(
      (kg, i): WeightEntry => ({ userId: 'local', date: addDaysKey(end, -(kgs.length - 1 - i)), kg, tz: 'UTC', source: 'manual', note: null, createdAt: NOW, updatedAt: NOW }),
    ),
  )
}

export async function seedGoal(db: MirrorDB, targetKg: number, startKg: number): Promise<void> {
  await db.goals.add({ userId: 'local', targetKg, targetDate: null, startKg, startDate: addDaysKey(today(), -60), active: true, createdAt: NOW, updatedAt: NOW })
}

export const ramp = (from: number, to: number, days: number): number[] => Array.from({ length: days }, (_, i) => from + ((to - from) * i) / (days - 1))
