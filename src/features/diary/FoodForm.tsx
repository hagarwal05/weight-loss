import { useState } from 'react'
import { ArrowLeft, Plus, X } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { parseDecimal } from '@/components/NumberField'
import { Button } from '@/components/ui/button'
import type { Food, Portion } from '@/db/types'
import { KeyboardLift, LabeledInput } from './bits'

export interface FoodDraft {
  name: string
  brand: string | null
  per100g: { kcal: number; protein: number; carbs: number; fat: number }
  portions: Portion[]
}

interface PortionRow {
  key: number
  label: string
  grams: string
}

const MAX_KCAL_PER_100G = 900 // pure fat is ~900; anything above is a typo
const MAX_MACRO_PER_100G = 100

const fmt = (n: number): string => String(Math.round(n * 10) / 10)

/**
 * Create or edit a food: name, brand, per-100 g numbers and portions like "1 slice = 30 g". The
 * per-100 g basis is what makes every portion scale correctly, so it's the only basis offered.
 */
export function FoodForm({
  initial,
  presetName,
  onBack,
  onSave,
  busy,
}: {
  initial?: Food
  /** Name to start a new food with (what the user just searched for). */
  presetName?: string
  onBack(): void
  onSave(draft: FoodDraft): void
  busy: boolean
}) {
  const [name, setName] = useState(initial?.name ?? presetName ?? '')
  const [brand, setBrand] = useState(initial?.brand ?? '')
  const [kcal, setKcal] = useState(initial ? fmt(initial.per100g.kcal) : '')
  const [protein, setProtein] = useState(initial ? fmt(initial.per100g.protein) : '')
  const [carbs, setCarbs] = useState(initial ? fmt(initial.per100g.carbs) : '')
  const [fat, setFat] = useState(initial ? fmt(initial.per100g.fat) : '')
  const [rows, setRows] = useState<PortionRow[]>(() => (initial?.portions ?? []).map((p, i) => ({ key: i, label: p.label, grams: fmt(p.grams) })))
  const [nextKey, setNextKey] = useState(rows.length)
  const [tried, setTried] = useState(false)

  const kcalValue = parseDecimal(kcal)
  const macroValue = (text: string): number | null => (text.trim() === '' ? 0 : parseDecimal(text))
  const p = macroValue(protein)
  const c = macroValue(carbs)
  const f = macroValue(fat)

  const errors = {
    name: name.trim() === '' ? 'Give the food a name.' : null,
    kcal: kcalValue === null ? 'Add the calories per 100 g.' : kcalValue > MAX_KCAL_PER_100G ? `Per 100 g, calories top out around ${MAX_KCAL_PER_100G}.` : null,
    macros:
      [p, c, f].some((v) => v === null || v > MAX_MACRO_PER_100G) ? `Macros are grams per 100 g, from 0 to ${MAX_MACRO_PER_100G}.` : null,
  }
  const portionErrors = rows.map((row) => {
    if (row.label.trim() === '' && row.grams.trim() === '') return null // an untouched row is ignored
    const grams = parseDecimal(row.grams)
    if (row.label.trim() === '') return 'Name this portion (for example "slice").'
    return grams === null || grams <= 0 || grams > 5000 ? 'Enter the grams (more than 0).' : null
  })
  const valid = !errors.name && !errors.kcal && !errors.macros && portionErrors.every((e) => e === null)

  const submit = () => {
    if (busy) return // Enter in a field submits the form even while the footer button is disabled
    setTried(true)
    if (!valid || kcalValue === null) return
    onSave({
      name: name.trim(),
      brand: brand.trim() || null,
      per100g: { kcal: kcalValue, protein: p ?? 0, carbs: c ?? 0, fat: f ?? 0 },
      portions: rows.flatMap((row) => {
        const grams = parseDecimal(row.grams)
        return row.label.trim() && grams ? [{ label: row.label.trim(), grams }] : []
      }),
    })
  }

  const updateRow = (key: number, patch: Partial<PortionRow>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))

  return (
    <SheetFrame
      title={initial ? 'Edit food' : 'Create food'}
      description="Numbers per 100 g, as printed on the label."
      footer={
        <KeyboardLift>
          <Button size="lg" onClick={submit} disabled={busy} className="w-full">
            {initial ? 'Save changes' : 'Save food'}
          </Button>
        </KeyboardLift>
      }
    >
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Button type="button" variant="ghost" onClick={onBack} className="-ml-3 self-start">
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
        <LabeledInput label="Name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} error={tried ? errors.name : null} maxLength={80} autoFocus={!initial} />
        <LabeledInput label="Brand (optional)" autoComplete="off" value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
        <LabeledInput label="Calories per 100 g" inputMode="decimal" autoComplete="off" value={kcal} onChange={(e) => setKcal(e.target.value)} error={tried ? errors.kcal : null} />
        <fieldset className="flex flex-col gap-2">
          <legend className="text-base font-medium">Per 100 g, in grams (optional)</legend>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))] gap-3">
            <LabeledInput label="Protein" inputMode="decimal" autoComplete="off" value={protein} onChange={(e) => setProtein(e.target.value)} />
            <LabeledInput label="Carbs" inputMode="decimal" autoComplete="off" value={carbs} onChange={(e) => setCarbs(e.target.value)} />
            <LabeledInput label="Fat" inputMode="decimal" autoComplete="off" value={fat} onChange={(e) => setFat(e.target.value)} />
          </div>
          {tried && errors.macros ? (
            <p role="alert" className="text-sm font-medium">
              {errors.macros}
            </p>
          ) : null}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="text-base font-medium">Portions (optional)</legend>
          <p className="text-sm text-muted-foreground">For example 1 slice = 30 g, so you can log "2 slices" in one tap.</p>
          {rows.map((row, index) => (
            <div key={row.key} className="flex flex-col gap-1.5">
              <div className="flex items-end gap-2">
                <LabeledInput className="flex-[2]" label={`Portion ${index + 1} name`} autoComplete="off" value={row.label} onChange={(e) => updateRow(row.key, { label: e.target.value })} placeholder="1 slice" maxLength={40} />
                <LabeledInput className="flex-1" label="Grams" inputMode="decimal" autoComplete="off" value={row.grams} onChange={(e) => updateRow(row.key, { grams: e.target.value })} placeholder="30" />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove portion ${index + 1}`} onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}>
                  <X aria-hidden="true" />
                </Button>
              </div>
              {tried && portionErrors[index] ? (
                <p role="alert" className="text-sm font-medium">
                  {portionErrors[index]}
                </p>
              ) : null}
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => {
              setRows((current) => [...current, { key: nextKey, label: '', grams: '' }])
              setNextKey((k) => k + 1)
            }}
          >
            <Plus aria-hidden="true" />
            Add a portion
          </Button>
        </fieldset>
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
          Save
        </button>
      </form>
    </SheetFrame>
  )
}
