import type { ReactNode } from 'react'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { Button } from '@/components/ui/button'
import { savedMealRepo, useLiveState } from '@/db'
import type { MealItem, SavedMeal } from '@/db/types'
import { friendlyError } from '@/features/weight/friendlyError'
import { EstimateBadge } from './bits'
import { UNDO_MS } from './diaryActions'
import { fmtInt } from './dayLabel'
import { itemsTotals } from './nutrition'

const NONE: SavedMeal | null = null

/** A saved meal: its items, then add the whole thing to the chosen meal in one tap. */
export function SavedMealDetail({
  id,
  onBack,
  onAdd,
  onRemoved,
  slotText,
  targetBar,
  busy,
}: {
  id: number
  onBack(): void
  onAdd(items: MealItem[], savedMealId: number): void
  onRemoved(): void
  slotText: string
  targetBar: ReactNode
  busy: boolean
}) {
  const { data: saved, loading } = useLiveState(async () => (await savedMealRepo.get(id)) ?? NONE, [id], NONE)

  if (!saved) {
    return (
      <SheetFrame title={loading ? 'Loading' : 'Saved meal not found'}>
        <Button variant="ghost" onClick={onBack} className="-ml-3">
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
      </SheetFrame>
    )
  }

  const totals = itemsTotals(saved.items)

  const remove = async () => {
    try {
      const removed = await savedMealRepo.delete(id)
      if (!removed) return
      toast(`Removed "${saved.name}"`, {
        id: `diary-saved-${id}`,
        duration: UNDO_MS,
        action: { label: 'Undo', onClick: () => void savedMealRepo.restore(removed).catch(() => toast.error("Couldn't undo that.")) },
      })
      onRemoved()
    } catch (err) {
      toast.error(friendlyError(err))
    }
  }

  return (
    <SheetFrame
      title={saved.name}
      description={`${saved.items.length} ${saved.items.length === 1 ? 'item' : 'items'} · ${fmtInt(totals.kcal)} kcal`}
      footer={
        <div className="flex flex-col gap-3">
          {targetBar}
          <Button size="lg" onClick={() => onAdd(saved.items, id)} disabled={busy}>
            Add to {slotText}{' '}
            <span className="metric font-normal opacity-80">· {fmtInt(totals.kcal)} kcal</span>
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <Button variant="ghost" onClick={onBack} className="-ml-3 self-start">
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
        <ul className="flex flex-col overflow-hidden rounded-xl border bg-card" aria-label="Items in this meal">
          {saved.items.map((item, index) => (
            <li key={`${item.name}-${index}`} className="flex min-h-14 items-center gap-3 border-b px-4 py-2 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{item.name}</p>
                <p className="metric flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  {item.grams > 0 ? `${item.grams} g` : 'No weight'}
                  {item.estimate ? <EstimateBadge /> : null}
                </p>
              </div>
              <span className="metric shrink-0 font-semibold">{fmtInt(item.kcal)} kcal</span>
            </li>
          ))}
        </ul>
        <Button variant="ghost" className="self-start text-muted-foreground" onClick={() => void remove()}>
          <Trash2 aria-hidden="true" />
          Delete this saved meal
        </Button>
      </div>
    </SheetFrame>
  )
}
