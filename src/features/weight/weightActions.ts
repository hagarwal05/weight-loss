import { toast } from 'sonner'
import { weightRepo } from '@/db'
import type { DayKey, UnitsPref, WeightEntry } from '@/db/types'
import { formatWeight } from '@/domain'
import { friendlyError } from './friendlyError'
import { triggerAvatarReaction } from './reaction'

/** Put a day back the way it was: the replaced row, or no row if the weigh-in was new. */
export async function undoWeighIn(date: DayKey, previous: WeightEntry | undefined): Promise<void> {
  if (previous) await weightRepo.restore(previous)
  else await weightRepo.delete(date)
}

/**
 * Write a weigh-in and celebrate it: the avatar's positive reaction and a toast with Undo. Returns the
 * row that was replaced (undefined for a new day). Throws if the write fails; the caller shows it.
 */
export async function saveWeighIn(input: { date: DayKey; kg: number; note: string | null; units: UnitsPref }): Promise<WeightEntry | undefined> {
  const previous = await weightRepo.getByDay(input.date)
  await weightRepo.upsert({ date: input.date, kg: input.kg, note: input.note })
  triggerAvatarReaction('happy')
  toast.success('Weighed in', {
    description: formatWeight(input.kg, input.units),
    duration: 6000,
    action: {
      label: 'Undo',
      onClick: () => {
        undoWeighIn(input.date, previous).catch((err: unknown) => toast.error(friendlyError(err, "Couldn't undo that.")))
      },
    },
  })
  return previous
}

/** Delete a weigh-in with an Undo toast (no confirm dialog: undo is the safety net). */
export async function deleteWeighIn(date: DayKey): Promise<void> {
  const removed = await weightRepo.delete(date)
  if (!removed) return
  toast('Weigh-in deleted', {
    duration: 6000,
    action: {
      label: 'Undo',
      onClick: () => {
        weightRepo.restore(removed).catch((err: unknown) => toast.error(friendlyError(err, "Couldn't undo that.")))
      },
    },
  })
}
