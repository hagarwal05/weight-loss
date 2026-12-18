import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { MealItem } from '@/db/types'
import { LabeledInput } from './bits'
import { saveAsMeal } from './diaryActions'
import { fmtInt } from './dayLabel'
import { itemsTotals } from './nutrition'

/** The name suggested for a saved meal: the section name plus what is in it. */
export function suggestMealName(label: string, items: readonly MealItem[]): string {
  const names = items.slice(0, 2).map((item) => item.name)
  const more = items.length > 2 ? ` +${items.length - 2}` : ''
  return names.length > 0 ? `${names.join(' + ')}${more}` : label
}

/** "Save as meal": name it, keep it for one-tap logging. Items are copied, so later edits to the day don't change it. */
export function SaveMealDialog({ items, label, onClose }: { items: MealItem[] | null; label: string; onClose(): void }) {
  return (
    <Dialog open={items !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>{items ? <SaveMealForm key={label} items={items} label={label} onClose={onClose} /> : null}</DialogContent>
    </Dialog>
  )
}

function SaveMealForm({ items, label, onClose }: { items: MealItem[]; label: string; onClose(): void }) {
  const [name, setName] = useState(() => suggestMealName(label, items))
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const totals = itemsTotals(items)

  const submit = async () => {
    setTried(true)
    if (name.trim() === '' || saving) return
    setSaving(true)
    const ok = await saveAsMeal(name, items)
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <DialogHeader>
        <DialogTitle className="font-display text-xl font-extrabold">Save as meal</DialogTitle>
        <DialogDescription className="text-base">
          {items.length} {items.length === 1 ? 'item' : 'items'} · {fmtInt(totals.kcal)} kcal. Add it back in one tap from Add food.
        </DialogDescription>
      </DialogHeader>
      <LabeledInput label="Name" value={name} onChange={(e) => setName(e.target.value)} error={tried && name.trim() === '' ? 'Give the meal a name.' : null} maxLength={80} autoComplete="off" autoFocus />
      <div className="flex flex-col gap-2">
        <Button type="submit" size="lg" disabled={saving}>
          Save meal
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
