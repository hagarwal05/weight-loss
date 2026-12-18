import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { NumberField, parseDecimal } from '@/components/NumberField'
import { Button } from '@/components/ui/button'
import { foodRepo, useLiveState } from '@/db'
import type { Food, MealItem } from '@/db/types'
import { ESTIMATE_ACCURACY_COPY } from '@/ai/presets'
import { EstimateBadge, KeyboardLift, MacroTiles } from './bits'
import { deleteMealItem, updateMealItem } from './diaryActions'
import { fmtInt } from './dayLabel'
import { isScalable, kcalRange, scaleItem, withKcal } from './nutrition'
import { PortionPicker } from './PortionPicker'

const NO_FOOD: Food | null = null

/**
 * Edit one logged item: change the amount (kcal and macros follow proportionally, AI range
 * included) or, for a kcal-only entry, the calories; or remove it. Scaling always starts from the
 * item as it was when the sheet opened, so going up and back down is exact.
 */
export function ItemEditor({ mealId, index, original, onClose }: { mealId: number; index: number; original: MealItem; onClose(): void }) {
  const [grams, setGrams] = useState(original.grams)
  const [kcalText, setKcalText] = useState(String(original.kcal))
  const [saving, setSaving] = useState(false)
  // The food's own portions (slice, cup, ...) when the item came from one of the user's foods.
  const { data: food } = useLiveState(async () => (original.foodId ? ((await foodRepo.get(original.foodId)) ?? NO_FOOD) : NO_FOOD), [original.foodId ?? 0], NO_FOOD)

  const scalable = isScalable(original)
  const kcalValue = parseDecimal(kcalText)
  const preview = scalable ? scaleItem(original, grams) : withKcal(original, kcalValue ?? original.kcal)
  const invalid = scalable ? grams <= 0 : kcalValue === null || kcalValue > 10_000
  const range = kcalRange(preview)
  const changed = scalable ? preview.grams !== original.grams : preview.kcal !== original.kcal

  const save = async () => {
    if (invalid || saving) return
    setSaving(true)
    const result = await updateMealItem(mealId, index, original, preview)
    setSaving(false)
    // A stale entry already said why; closing shows what the list holds now. A storage error stays open to retry.
    if (result !== 'error') onClose()
  }

  const remove = async () => {
    if (saving) return
    setSaving(true)
    await deleteMealItem(mealId, index, original)
    setSaving(false)
    onClose()
  }

  return (
    <SheetFrame
      title={original.name}
      description={scalable ? 'Change the amount; calories follow.' : 'Change the calories.'}
      footer={
        <KeyboardLift className="flex flex-col gap-2">
          <Button size="lg" onClick={() => void save()} disabled={saving || invalid || !changed}>
            Save
          </Button>
          <Button variant="ghost" size="lg" onClick={() => void remove()} disabled={saving}>
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        </KeyboardLift>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border bg-card p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="metric font-display text-[2rem] leading-none font-extrabold" aria-live="polite">
                {fmtInt(preview.kcal)} <span className="text-lg font-semibold text-muted-foreground">kcal</span>
              </p>
              {preview.estimate ? <EstimateBadge className="mt-2" /> : null}
            </div>
            {range ? (
              <p className="metric text-right text-sm text-muted-foreground">
                Likely
                <br />
                <span className="text-base font-semibold text-foreground">
                  {fmtInt(range.low)}–{fmtInt(range.high)}
                </span>
              </p>
            ) : null}
          </div>
          <MacroTiles className="mt-3" protein={preview.protein} carbs={preview.carbs} fat={preview.fat} />
          {preview.estimate ? <p className="mt-3 text-sm text-muted-foreground">{ESTIMATE_ACCURACY_COPY}</p> : null}
        </div>

        {scalable ? (
          <PortionPicker key={food?.id ?? 'none'} initialGrams={original.grams} portions={food?.portions ?? []} onChange={setGrams} idPrefix="edit" />
        ) : (
          <NumberField label="Calories" unit="kcal" value={kcalText} onChange={setKcalText} step={10} min={0} max={10000} />
        )}
      </div>
    </SheetFrame>
  )
}
