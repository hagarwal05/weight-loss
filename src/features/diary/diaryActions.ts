/**
 * Everything that writes to the diary, with the toast + Undo + avatar reaction each action earns.
 * UI components call these and never touch the repos for diary writes, so the behaviour (one brief
 * positive reaction per log, Undo restoring the same row id) is the same from every entry point.
 */
import { toast } from 'sonner'
import { LOCAL_USER, foodRepo, mealRepo, savedMealRepo, withDb, type Food, type Meal, type MealItem, type MealSlot } from '@/db'
import type { DayKey } from '@/db/types'
import { assertItems } from '@/db/validate'
import { LOGGED_REACTION_LINE } from '@/domain'
import { friendlyError } from '@/features/weight/friendlyError'
import { triggerAvatarReaction } from '@/features/weight/reaction'
import { locateItem, slotLabel } from './nutrition'

/** Undo windows in the diary last 8 s, not sonner's 4 s: a VoiceOver or switch user needs time to reach them (WCAG 2.2.1). */
export const UNDO_MS = 8000

/** Toast id per meal row so a second action on the same row replaces the first toast, not stacks. */
const toastId = (verb: string, id: number | undefined): string => `diary-${verb}-${id ?? 'new'}`

export async function undoMealAdd(meal: Meal): Promise<void> {
  if (meal.id === undefined) return
  try {
    await mealRepo.delete(meal.id)
  } catch (err) {
    toast.error(friendlyError(err, "Couldn't undo that."))
  }
}

export interface AddMealInput {
  date: DayKey
  slot: MealSlot
  items: MealItem[]
  /** Food ids to stamp as just used (Recent list). */
  usedFoodIds?: number[]
  savedMealId?: number
  thumb?: Blob | null
}

/**
 * Append items to a day's meal slot. One row per add (so Undo removes exactly what was added).
 * Returns the stored meal, or null after showing an error toast.
 */
export async function addToDiary(input: AddMealInput): Promise<Meal | null> {
  try {
    const meal = await mealRepo.add({ date: input.date, slot: input.slot, items: input.items, thumb: input.thumb })
    await Promise.all([
      ...(input.usedFoodIds ?? []).map((id) => foodRepo.touchUsed(id)),
      input.savedMealId !== undefined ? savedMealRepo.touchUsed(input.savedMealId) : Promise.resolve(),
    ]).catch(() => undefined) // "recently used" is a nicety; the meal is already saved
    triggerAvatarReaction('happy')
    toast(`Added to ${slotLabel(input.slot)}`, {
      id: toastId('add', meal.id),
      description: LOGGED_REACTION_LINE,
      duration: UNDO_MS,
      action: { label: 'Undo', onClick: () => void undoMealAdd(meal) },
    })
    return meal
  } catch (err) {
    toast.error(friendlyError(err))
    return null
  }
}

const CHANGED_COPY = 'That entry changed. Open it again.'

/** 'saved'; 'stale' = the entry changed or is gone (said so, nothing written); 'error' = storage failed (said so, worth retrying). */
export type UpdateResult = 'saved' | 'stale' | 'error'

/**
 * Replace one item of a meal (portion edit). `original` is the item as the editor opened it, and the
 * item is found again by value inside one transaction: the list can shift while the sheet is open
 * (an Undo, a copy), and a bare index would then overwrite a different entry.
 */
export async function updateMealItem(mealId: number, index: number, original: MealItem, next: MealItem): Promise<UpdateResult> {
  try {
    const outcome = await withDb((db) =>
      db.transaction('rw', db.meals, async () => {
        const fresh = await db.meals.get(mealId)
        if (!fresh || fresh.userId !== LOCAL_USER) return 'gone' as const
        const at = locateItem(fresh.items, original, index)
        if (at < 0) return 'changed' as const
        const items = fresh.items.map((item, i) => (i === at ? next : item))
        assertItems(items) // the repo's own sanity check (no NaN/negatives), since this write bypasses mealRepo.update
        await db.meals.put({ ...fresh, items, updatedAt: Date.now() })
        return 'ok' as const
      }),
    )
    if (outcome === 'ok') return 'saved'
    toast(outcome === 'gone' ? 'That entry was already removed.' : CHANGED_COPY)
    return 'stale'
  } catch (err) {
    toast.error(friendlyError(err))
    return 'error'
  }
}

/**
 * Delete one item (or the whole meal when it was the last). Undo puts back ONLY that item, where it
 * was, so edits made to the rest of the meal in the meantime survive; if the meal row itself is
 * gone by then the whole original row is restored under its id.
 */
export async function deleteMealItem(mealId: number, index: number, original: MealItem): Promise<boolean> {
  try {
    const removed = await withDb((db) =>
      db.transaction('rw', db.meals, async () => {
        const fresh = await db.meals.get(mealId)
        if (!fresh || fresh.userId !== LOCAL_USER) return 'gone' as const
        const at = locateItem(fresh.items, original, index)
        if (at < 0) return 'changed' as const
        if (fresh.items.length === 1) await db.meals.delete(mealId)
        else await db.meals.put({ ...fresh, items: fresh.items.filter((_, i) => i !== at), updatedAt: Date.now() })
        return { before: fresh, at }
      }),
    )
    if (removed === 'gone' || removed === 'changed') {
      toast(removed === 'gone' ? 'That entry was already removed.' : CHANGED_COPY)
      return false
    }
    const { before, at } = removed
    toast(`Removed ${original.name}`, {
      id: toastId('del', mealId),
      duration: UNDO_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          void restoreItem(before, at, original).catch((err: unknown) => toast.error(friendlyError(err, "Couldn't undo that.")))
        },
      },
    })
    return true
  } catch (err) {
    toast.error(friendlyError(err))
    return false
  }
}

/** Undo for deleteMealItem: reinsert one item into the meal as it is now, or bring the meal row back if it is gone. */
async function restoreItem(before: Meal, at: number, item: MealItem): Promise<void> {
  const id = before.id
  if (id === undefined) return
  await withDb((db) =>
    db.transaction('rw', db.meals, async () => {
      const now = await db.meals.get(id)
      if (!now) {
        await db.meals.put({ ...before, updatedAt: Date.now() })
        return
      }
      const items = [...now.items]
      items.splice(Math.min(at, items.length), 0, item)
      await db.meals.put({ ...now, items, updatedAt: Date.now() })
    }),
  )
}

/** "Same as yesterday": append the previous day's meals. Undo removes exactly the copies. */
export async function copyFromDay(fromDate: DayKey, toDate: DayKey): Promise<Meal[]> {
  try {
    const copies = await mealRepo.copyDay(fromDate, toDate)
    if (copies.length === 0) {
      toast("Nothing was logged on that day to copy.")
      return []
    }
    triggerAvatarReaction('happy')
    toast(`Copied ${copies.length} ${copies.length === 1 ? 'meal' : 'meals'}`, {
      id: toastId('copy', copies[0]?.id),
      duration: UNDO_MS,
      action: { label: 'Undo', onClick: () => void Promise.all(copies.map((m) => (m.id === undefined ? undefined : mealRepo.delete(m.id)))).catch(() => toast.error("Couldn't undo that.")) },
    })
    return copies
  } catch (err) {
    toast.error(friendlyError(err))
    return []
  }
}

/** Keep a section's items as a saved meal for one-tap logging later. */
export async function saveAsMeal(name: string, items: MealItem[]): Promise<boolean> {
  try {
    await savedMealRepo.create({ name, items })
    toast(`Saved "${name.trim()}"`, { description: 'Find it under Saved meals when you add food.' })
    return true
  } catch (err) {
    toast.error(friendlyError(err))
    return false
  }
}

/** Create a food and return it (so the sheet can go straight to its portion screen). */
export async function createFood(input: Parameters<typeof foodRepo.create>[0]): Promise<Food | null> {
  try {
    return await foodRepo.create(input)
  } catch (err) {
    toast.error(friendlyError(err, "That food didn't save. Check the numbers and try again."))
    return null
  }
}

/** Patch a food (editor save, favourite toggle). */
export async function updateFood(id: number, patch: Parameters<typeof foodRepo.update>[1]): Promise<Food | null> {
  try {
    return await foodRepo.update(id, patch)
  } catch (err) {
    toast.error(friendlyError(err, "That food didn't save. Check the numbers and try again."))
    return null
  }
}

/** Delete a food from My foods. Past meals keep their own copy of the numbers; Undo puts it back. */
export async function deleteFood(food: Food): Promise<boolean> {
  if (food.id === undefined) return false
  try {
    const removed = await foodRepo.delete(food.id)
    if (!removed) return false
    toast(`Removed ${food.name}`, {
      id: toastId('food', food.id),
      description: 'Meals you already logged are unchanged.',
      duration: UNDO_MS,
      action: { label: 'Undo', onClick: () => void foodRepo.restore(removed).catch(() => toast.error("Couldn't undo that.")) },
    })
    return true
  } catch (err) {
    toast.error(friendlyError(err))
    return false
  }
}
