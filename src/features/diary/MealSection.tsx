import { useId, useState } from 'react'
import { BookmarkPlus, ChevronDown, Coffee, Cookie, Plus, Sandwich, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import type { MealItem, MealSlot } from '@/db/types'
import { cn } from '@/lib/utils'
import { EstimateBadge, KcalCell, MealThumb } from './bits'
import { fmtInt } from './dayLabel'
import { itemDetail, itemsTotals, slotLabel, type DiaryRow } from './nutrition'

const ICONS: Record<MealSlot, LucideIcon> = { breakfast: Coffee, lunch: Sandwich, dinner: UtensilsCrossed, snack: Cookie }

/** Row actions are ordinary buttons; the whole row opens the editor. */
function Row({ row, onOpen }: { row: DiaryRow; onOpen(): void }) {
  const { item, meal, index } = row
  return (
    <li className="border-t first:border-t-0">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Edit ${item.name}, ${fmtInt(item.kcal)} calories`}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset active:bg-muted"
      >
        {index === 0 ? <MealThumb meal={meal} /> : null}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium break-words">{item.name}</span>
          <span className="metric flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {itemDetail(item)}
            {item.estimate ? <EstimateBadge /> : null}
          </span>
        </span>
        <KcalCell item={item} />
      </button>
    </li>
  )
}

/**
 * One meal of the day: header with subtotal, an add button, an optional save-as-meal button, and
 * the rows. Collapsing hides the rows only; the subtotal stays so a closed section still adds up.
 */
export function MealSection({
  slot,
  rows,
  onAdd,
  onOpenRow,
  onSave,
}: {
  slot: MealSlot
  rows: DiaryRow[]
  onAdd(): void
  onOpenRow(row: DiaryRow): void
  onSave(items: MealItem[]): void
}) {
  const [open, setOpen] = useState(true)
  const bodyId = useId()
  const Icon = ICONS[slot]
  const label = slotLabel(slot)
  const items = rows.map((row) => row.item)
  const subtotal = itemsTotals(items).kcal
  const has = rows.length > 0

  return (
    <section aria-label={label} className="overflow-hidden rounded-xl border bg-card">
      <div className="flex min-h-14 items-stretch">
        {/* Accordion pattern: the button lives inside the heading, so VoiceOver's heading rotor finds each meal. */}
        <h2 className="flex min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={has ? open : undefined}
            aria-controls={has ? bodyId : undefined}
            disabled={!has}
            onClick={() => setOpen((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset disabled:cursor-default"
          >
            <Icon aria-hidden="true" className="size-[20px] shrink-0 text-brand-ink" />
            {/* Wraps under the title at large text instead of squeezing it. */}
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-display text-lg font-bold break-words">{label}</span>{' '}
              <span className="metric text-base whitespace-nowrap font-normal text-muted-foreground">{has ? `${fmtInt(subtotal)} kcal` : 'Nothing yet'}</span>
            </span>
            {has ? <ChevronDown aria-hidden="true" className={cn('size-[20px] shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open ? 'rotate-180' : '')} /> : null}
          </button>
        </h2>
        <button
          type="button"
          aria-label={`Add to ${label}`}
          onClick={onAdd}
          className="flex w-[56px] shrink-0 items-center justify-center text-brand-ink outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset active:bg-muted"
        >
          <span aria-hidden="true" className="flex size-[36px] items-center justify-center rounded-full bg-brand-soft">
            <Plus className="size-[20px]" strokeWidth={2.4} />
          </span>
        </button>
      </div>
      {has ? (
        <div id={bodyId} hidden={!open}>
          <ul aria-label={`${label} items`} className="border-t">
            {rows.map((row) => (
              <Row key={row.key} row={row} onOpen={() => onOpenRow(row)} />
            ))}
          </ul>
          <button
            type="button"
            onClick={() => onSave(items)}
            className="flex min-h-11 w-full items-center gap-2 border-t px-4 text-left text-base font-medium text-muted-foreground outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset active:bg-muted"
          >
            <BookmarkPlus aria-hidden="true" className="size-[20px] shrink-0" />
            Save as meal
          </button>
        </div>
      ) : null}
    </section>
  )
}
