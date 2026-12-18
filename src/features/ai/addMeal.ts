/**
 * Turn an edited AI draft into a diary meal: items carry their AiEstimateMeta (range, confidence,
 * provider), an optional <=50 KB thumbnail rides along, and "Save as a meal" stores a copy for
 * relogging without AI. Logging always earns the avatar's brief positive reaction (REPORT §8.8).
 */
import { toast } from 'sonner'
import { applyEdits, draftToMealItems, type DraftEdits, type MealDraft } from '@/ai'
import { DbError, mealRepo, savedMealRepo } from '@/db'
import type { DayKey, Meal, MealItem, MealSlot, SavedMeal } from '@/db/types'
import { undoMealAdd } from '@/features/diary/diaryActions'
import { slotLabel } from '@/features/diary/nutrition'
import { triggerAvatarReaction } from '@/features/weight/reaction'
import { formatRange } from './format'

export interface AddEstimatedMealInput {
  draft: MealDraft
  edits: DraftEdits
  date: DayKey
  slot: MealSlot
  thumb?: Blob | null
  /** Also store the meal under this name (Saved meals), so it can be relogged without AI. */
  saveAs?: string | null
}

export interface AddEstimatedMealResult {
  meal: Meal
  items: MealItem[]
  /** Set when the meal was added but the extra "save as a meal" copy failed. */
  savedMealError?: string
  /** The meal was added, but the thumbnail could not be stored (some private-browsing modes refuse Blobs). */
  thumbDropped?: boolean
}

export const userMessage = (error: unknown, fallback = "That didn't save. Please try again."): string =>
  error instanceof DbError ? error.message : fallback

/** Nothing to add: no items and no included hidden addition survived the edits. */
export function draftIsEmpty(draft: MealDraft, edits: DraftEdits): boolean {
  return draftToMealItems(draft, edits).length === 0
}

/** Write the meal (and the optional saved-meal copy), react, and toast with Undo. Throws if the meal write fails. */
export async function addEstimatedMeal(input: AddEstimatedMealInput): Promise<AddEstimatedMealResult> {
  const items = draftToMealItems(input.draft, input.edits)
  if (items.length === 0) throw new RangeError('There is nothing to add.')

  let meal: Meal
  let thumbDropped = false
  try {
    meal = await mealRepo.add({ date: input.date, slot: input.slot, items, thumb: input.thumb ?? null })
  } catch (error) {
    if (!input.thumb) throw error
    // A thumbnail the browser refuses to store must not stop the meal itself: add it without.
    meal = await mealRepo.add({ date: input.date, slot: input.slot, items, thumb: null })
    thumbDropped = true
  }

  const result: AddEstimatedMealResult = { meal, items }
  if (thumbDropped) result.thumbDropped = true
  const name = input.saveAs?.trim()
  let saved: SavedMeal | null = null
  if (name) {
    try {
      saved = await savedMealRepo.create({ name, items })
    } catch (error) {
      result.savedMealError = userMessage(error, "The meal was added, but it couldn't be saved for next time.")
    }
  }

  triggerAvatarReaction('happy')
  const totals = applyEdits(input.draft, input.edits).totals
  toast.success(`Added to ${slotLabel(input.slot)}`, {
    id: `diary-add-${meal.id ?? 'new'}`,
    description: `About ${formatRange(totals.kcalLow, totals.kcalHigh)} kcal (estimate)`,
    duration: 6000,
    action: {
      label: 'Undo',
      onClick: () => {
        void undoMealAdd(meal)
        // One tap undoes the whole add, including the saved copy made by the same tap.
        if (saved?.id !== undefined) void savedMealRepo.delete(saved.id).catch(() => toast.error("Couldn't remove the saved meal."))
      },
    },
  })
  if (result.savedMealError) toast.error(result.savedMealError)
  return result
}
