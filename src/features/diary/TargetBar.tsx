import { useId } from 'react'
import type { MealSlot } from '@/db/types'
import { SLOTS } from './nutrition'

/** "Add to [Lunch] Today": where the next add lands. A native select, so iOS gives its own wheel picker. */
export function TargetBar({ slot, onSlot, dayText }: { slot: MealSlot; onSlot(slot: MealSlot): void; dayText: string }) {
  const id = useId()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label htmlFor={id} className="text-base font-medium">
        Add to
      </label>
      <select
        id={id}
        value={slot}
        onChange={(event) => onSlot(event.target.value as MealSlot)}
        className="min-h-11 min-w-[7.5rem] flex-1 rounded-full border bg-card px-4 text-base font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
      >
        {SLOTS.map((def) => (
          <option key={def.slot} value={def.slot}>
            {def.label}
          </option>
        ))}
      </select>
      <span className="text-base text-muted-foreground">{dayText}</span>
    </div>
  )
}
