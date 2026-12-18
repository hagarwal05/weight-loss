import { useId } from 'react'
import { BookmarkPlus, ImageIcon } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { MealSlot } from '@/db/types'
import { addDaysKey, dayKeyToDate } from '@/domain'
import { SLOTS } from '@/features/diary/nutrition'
import { Segmented } from '@/features/settings/Segmented'

export function dayPhrase(date: string, today: string): string {
  if (date === today) return 'today'
  if (date === addDaysKey(today, -1)) return 'yesterday'
  return dayKeyToDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

const SLOT_OPTIONS = SLOTS.map((def) => ({ value: def.slot, label: def.slot === 'snack' ? 'Snack' : def.label }))

/** Which meal this goes in. Defaults by time of day in the sheet; the user can change it. */
export function SlotPicker({ value, onChange }: { value: MealSlot; onChange(slot: MealSlot): void }) {
  const labelId = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <span id={labelId} className="text-base font-medium">
        Which meal?
      </span>
      <Segmented value={value} onChange={onChange} options={SLOT_OPTIONS} aria-labelledby={labelId} className="w-full" />
    </div>
  )
}

function SwitchRow({ icon: Icon, label, hint, checked, onChange }: { icon: typeof ImageIcon; label: string; hint: string; checked: boolean; onChange(next: boolean): void }) {
  return (
    <label className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card px-[16px] py-2">
      <Icon aria-hidden="true" className="size-[20px] shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  )
}

export interface ResultOptionsProps {
  slot: MealSlot
  onSlot(slot: MealSlot): void
  /** Photo flow only. */
  thumb?: { checked: boolean; onChange(next: boolean): void }
  saveMeal: { checked: boolean; onChange(next: boolean): void; name: string; onName(name: string): void }
  disabled?: boolean
}

/** The "Add" section under a draft: meal slot, optional thumbnail, optional saved-meal copy. */
export function ResultOptions({ slot, onSlot, thumb, saveMeal, disabled }: ResultOptionsProps) {
  const nameId = useId()
  return (
    <section aria-label="Add to your day" className="flex flex-col gap-3 border-t pt-4">
      <h3 className="font-display text-lg font-bold">Add to your day</h3>
      <SlotPicker value={slot} onChange={onSlot} />
      {thumb ? (
        <SwitchRow icon={ImageIcon} label="Save a small thumbnail" hint="A tiny picture stays on this phone. The full photo is never kept." checked={thumb.checked} onChange={thumb.onChange} />
      ) : null}
      <SwitchRow
        icon={BookmarkPlus}
        label="Save as a meal"
        hint="Add it again next time without using AI."
        checked={saveMeal.checked}
        onChange={saveMeal.onChange}
      />
      {saveMeal.checked ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className="text-base font-medium">
            Meal name
          </label>
          <Input
            id={nameId}
            value={saveMeal.name}
            maxLength={60}
            disabled={disabled}
            onChange={(event) => saveMeal.onName(event.target.value)}
            autoComplete="off"
            className="h-12 rounded-xl px-3"
          />
        </div>
      ) : null}
    </section>
  )
}
