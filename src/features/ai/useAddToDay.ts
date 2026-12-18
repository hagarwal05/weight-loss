/**
 * The "Add to <meal>" step shared by Photo and Describe: which slot, whether to keep a thumbnail,
 * whether to also save the corrected meal, and the write itself. Not-yet-added state lives here so a
 * failed save (storage full) keeps the draft and the user's edits.
 */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { applyEdits, type DraftEdits, type MealDraft } from '@/ai'
import { closeSheet } from '@/app/sheets'
import type { DayKey, MealSlot } from '@/db/types'
import { slotLabel } from '@/features/diary/nutrition'
import { makeThumb } from '@/media'
import { addEstimatedMeal, draftIsEmpty, userMessage } from './addMeal'
import { suggestMealName } from './format'

export interface AddToDay {
  slot: MealSlot
  setSlot(slot: MealSlot): void
  keepThumb: boolean
  setKeepThumb(next: boolean): void
  saveMeal: boolean
  setSaveMeal(next: boolean): void
  mealName: string
  setMealName(name: string): void
  adding: boolean
  error: string | null
  empty: boolean
  label: string
  add(): Promise<void>
}

export function useAddToDay(input: {
  draft: MealDraft | null
  edits: DraftEdits
  date: DayKey
  initialSlot: MealSlot
  /** The resized photo, to make the optional thumbnail from. */
  photo?: Blob | null
  /** Called once the meal is stored, just before the sheet closes (drop any saved work). */
  onAdded?: () => void
}): AddToDay {
  const { draft, edits, date, initialSlot, photo, onAdded } = input
  const [slot, setSlot] = useState<MealSlot>(initialSlot)
  const [keepThumb, setKeepThumb] = useState(false)
  const [saveMeal, setSaveMeal] = useState(false)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const suggested = useMemo(() => (draft ? suggestMealName(applyEdits(draft, edits).items.map((item) => item.name)) : 'My meal'), [draft, edits])
  const mealName = typedName ?? suggested
  const empty = draft ? draftIsEmpty(draft, edits) : true

  const add = async () => {
    if (!draft || adding || empty) return
    setAdding(true)
    setError(null)
    try {
      let thumb: Blob | null = null
      let thumbFailed = false
      if (keepThumb && photo) {
        try {
          thumb = await makeThumb(photo)
        } catch {
          thumbFailed = true
        }
      }
      const result = await addEstimatedMeal({ draft, edits, date, slot, thumb, saveAs: saveMeal ? mealName : null })
      if (thumbFailed || result.thumbDropped) toast("The meal was added, but the thumbnail couldn't be saved.")
      onAdded?.()
      closeSheet()
    } catch (err) {
      setError(userMessage(err))
      setAdding(false)
    }
  }

  return {
    slot,
    setSlot,
    keepThumb,
    setKeepThumb,
    saveMeal,
    setSaveMeal,
    mealName,
    setMealName: setTypedName,
    adding,
    error,
    empty,
    label: slotLabel(slot),
    add,
  }
}
