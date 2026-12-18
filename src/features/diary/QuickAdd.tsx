import { useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { parseDecimal } from '@/components/NumberField'
import { Button } from '@/components/ui/button'
import type { MealItem } from '@/db/types'
import { KeyboardLift, LabeledInput } from './bits'
import { quickItem } from './nutrition'

const MAX_KCAL = 10_000
const MAX_MACRO = 2_000

/** Optional grams field: blank = 0, anything else must be a sensible non-negative number. */
function macro(text: string): { value: number; ok: boolean } {
  if (text.trim() === '') return { value: 0, ok: true }
  const n = parseDecimal(text)
  return n === null || n > MAX_MACRO ? { value: 0, ok: false } : { value: n, ok: true }
}

/** Quick add: calories (and optionally a name and macros) without picking a food. */
export function QuickAdd({
  onBack,
  onAdd,
  slotText,
  targetBar,
  busy,
}: {
  onBack(): void
  onAdd(item: MealItem): void
  slotText: string
  targetBar: ReactNode
  busy: boolean
}) {
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState('')
  const [protein, setProtein] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fat, setFat] = useState('')
  const [tried, setTried] = useState(false)

  const kcalValue = parseDecimal(kcal)
  const kcalError = tried && (kcalValue === null || kcalValue > MAX_KCAL) ? (kcal.trim() === '' ? 'Add the calories to continue.' : `Enter a number up to ${MAX_KCAL.toLocaleString('en-US')}.`) : null
  const p = macro(protein)
  const c = macro(carbs)
  const f = macro(fat)
  const macroError = tried && !(p.ok && c.ok && f.ok) ? `Macros are grams from 0 to ${MAX_MACRO.toLocaleString('en-US')}.` : null

  const submit = () => {
    setTried(true)
    if (kcalValue === null || kcalValue > MAX_KCAL || !(p.ok && c.ok && f.ok)) return
    onAdd(quickItem({ name, kcal: kcalValue, protein: p.value, carbs: c.value, fat: f.value }))
  }

  return (
    <SheetFrame
      title="Quick add"
      description="Know the calories but not the food? Add them here."
      footer={
        <KeyboardLift className="flex flex-col gap-3">
          {targetBar}
          <Button size="lg" onClick={submit} disabled={busy}>
            Add to {slotText}
          </Button>
        </KeyboardLift>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
        noValidate
      >
        <Button type="button" variant="ghost" onClick={onBack} className="-ml-3 self-start">
          <ArrowLeft aria-hidden="true" />
          Back to search
        </Button>
        <LabeledInput label="Calories (kcal)" inputMode="decimal" autoComplete="off" enterKeyHint="done" value={kcal} onChange={(e) => setKcal(e.target.value)} error={kcalError} autoFocus />
        <LabeledInput label="Name (optional)" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="Quick add" maxLength={80} />
        <fieldset className="flex flex-col gap-2">
          <legend className="text-base font-medium">Macros in grams (optional)</legend>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))] gap-3">
            <LabeledInput label="Protein" inputMode="decimal" autoComplete="off" value={protein} onChange={(e) => setProtein(e.target.value)} />
            <LabeledInput label="Carbs" inputMode="decimal" autoComplete="off" value={carbs} onChange={(e) => setCarbs(e.target.value)} />
            <LabeledInput label="Fat" inputMode="decimal" autoComplete="off" value={fat} onChange={(e) => setFat(e.target.value)} />
          </div>
          {macroError ? (
            <p role="alert" className="text-sm font-medium">
              {macroError}
            </p>
          ) : null}
        </fieldset>
        {/* Enter submits from the keyboard on iOS (enterKeyHint="done"). */}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
          Add
        </button>
      </form>
    </SheetFrame>
  )
}
