import { useState, type ReactNode } from 'react'
import { ArrowLeft, Heart, Pencil, Trash2 } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { Button } from '@/components/ui/button'
import { foodRepo, useLiveState } from '@/db'
import type { Food, MealItem } from '@/db/types'
import { KeyboardLift, MacroTiles } from './bits'
import { deleteFood, updateFood } from './diaryActions'
import { fmtInt } from './dayLabel'
import { defaultGrams, itemFromFood } from './nutrition'
import { PortionPicker } from './PortionPicker'

const NO_FOOD: Food | null = null

/** One food: favourite, edit, delete, a portion picker with live numbers, and the Add button. */
export function FoodDetail({
  foodId,
  onBack,
  onEdit,
  onAdd,
  onRemoved,
  slotText,
  targetBar,
  busy,
}: {
  foodId: number
  onBack(): void
  onEdit(): void
  onAdd(item: MealItem, foodId: number): void
  onRemoved(): void
  slotText: string
  targetBar: ReactNode
  busy: boolean
}) {
  const { data: food, loading } = useLiveState(async () => (await foodRepo.get(foodId)) ?? NO_FOOD, [foodId], NO_FOOD)
  const [grams, setGrams] = useState<number | null>(null)

  if (!food) {
    return (
      <SheetFrame title={loading ? 'Loading' : 'Food not found'}>
        <Button variant="ghost" onClick={onBack} className="-ml-3">
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
        {loading ? null : <p className="mt-2 text-muted-foreground">That food isn't in your list any more.</p>}
      </SheetFrame>
    )
  }

  const start = defaultGrams(food)
  const amount = grams ?? start
  const item = itemFromFood(food, amount)

  return (
    <SheetFrame
      title={food.name}
      description={food.brand ?? undefined}
      footer={
        <KeyboardLift className="flex flex-col gap-3">
          {targetBar}
          <Button size="lg" onClick={() => onAdd(item, foodId)} disabled={busy || amount <= 0}>
            Add to {slotText}{' '}
            <span className="metric font-normal opacity-80">· {fmtInt(item.kcal)} kcal</span>
          </Button>
        </KeyboardLift>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="-ml-3 flex flex-wrap items-center gap-1">
          <Button variant="ghost" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            Back
          </Button>
          <Button variant="ghost" aria-pressed={food.favorite} onClick={() => void updateFood(foodId, { favorite: !food.favorite })}>
            <Heart aria-hidden="true" className={food.favorite ? 'fill-current' : undefined} />
            {food.favorite ? 'Favorite' : 'Add to favorites'}
          </Button>
          {food.source === 'user' ? (
            <Button variant="ghost" onClick={onEdit}>
              <Pencil aria-hidden="true" />
              Edit
            </Button>
          ) : null}
        </div>

        <div className="rounded-2xl border bg-card p-4">
          <p className="metric font-display text-[2rem] leading-none font-extrabold">
            {fmtInt(item.kcal)} <span className="text-lg font-semibold text-muted-foreground">kcal</span>
          </p>
          <p className="mt-1 mb-3 text-sm text-muted-foreground">
            <span className="metric">{Math.round(amount * 10) / 10} g</span> · {fmtInt(food.per100g.kcal)} kcal per 100 g
          </p>
          <MacroTiles protein={item.protein} carbs={item.carbs} fat={item.fat} />
        </div>

        <PortionPicker key={foodId} initialGrams={start} portions={food.portions} onChange={setGrams} idPrefix="food" />

        {food.source === 'user' ? (
          <Button
            variant="ghost"
            className="self-start text-muted-foreground"
            onClick={() => {
              void deleteFood(food).then((removed) => {
                if (removed) onRemoved()
              })
            }}
          >
            <Trash2 aria-hidden="true" />
            Delete this food
          </Button>
        ) : null}
      </div>
    </SheetFrame>
  )
}
