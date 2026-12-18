import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BookmarkCheck, Plus, Search, X, Zap } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { closeSheet } from '@/app/sheets'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { foodRepo, useFavoriteFoods, useLiveState, useProfile, useRecentFoods, useSavedMeals, type Food, type MealItem, type MealSlot, type SavedMeal } from '@/db'
import type { DayKey } from '@/db/types'
import { FoodDetail } from './FoodDetail'
import { FoodForm, type FoodDraft } from './FoodForm'
import { Pills, Skeleton } from './bits'
import { QuickAdd } from './QuickAdd'
import { SavedMealDetail } from './SavedMealDetail'
import { TargetBar } from './TargetBar'
import { addToDiary, createFood, updateFood } from './diaryActions'
import { clearSearchTab, currentLogDate, peekSearchTab, type SearchTab } from './diaryStore'
import { dayLabel, fmtInt } from './dayLabel'
import { defaultGrams, defaultSlotFor, itemFromFood, itemsTotals, slotLabel } from './nutrition'
import { useAllFoods } from './useDiary'
import { useToday } from './useToday'

type View = { kind: 'list' } | { kind: 'food'; id: number } | { kind: 'saved'; id: number } | { kind: 'quick' } | { kind: 'create'; name?: string } | { kind: 'edit'; id: number }

const TABS: readonly { value: SearchTab; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'favorites', label: 'Favorites' },
  { value: 'foods', label: 'My foods' },
  { value: 'saved', label: 'Saved meals' },
]

const NO_FOODS: Food[] = []

/** Food search results, best match first (prefix, word start, anywhere; ties by favourite then recency). */
function useFoodSearch(query: string): { foods: Food[]; loading: boolean } {
  const needle = query.trim()
  const { data, loading } = useLiveState(() => foodRepo.search(needle), [needle], NO_FOODS)
  return { foods: needle === '' ? NO_FOODS : data, loading: needle !== '' && loading }
}

/**
 * The sheet swaps whole views (list, food, quick add, ...), so the button you tapped is unmounted and
 * focus falls to <body>, outside the dialog, with the new title never announced. After each swap, send
 * focus to the row that opened the view when you come back to the list, else to the new view's title
 * (unless a field already took focus, like Quick add's calories).
 */
function useViewFocus(kind: View['kind'], openedRow: string | null) {
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    if (!dialog) return
    if (document.activeElement && document.activeElement !== document.body && dialog.contains(document.activeElement)) return
    const row = kind === 'list' && openedRow ? dialog.querySelector<HTMLElement>(`[data-row="${openedRow}"]`) : null
    const target = row ?? dialog.querySelector<HTMLElement>('[data-slot="drawer-title"]')
    if (!target) return
    if (!row) target.tabIndex = -1 // a heading isn't focusable by default
    target.focus({ preventScroll: true })
  }, [kind, openedRow])
}

function FoodRow({ food, onOpen, onQuickAdd, slotText, disabled }: { food: Food; onOpen(): void; onQuickAdd(): void; slotText: string; disabled: boolean }) {
  const grams = defaultGrams(food)
  const portion = food.portions.find((p) => p.grams === grams)
  const kcal = itemFromFood(food, grams).kcal
  return (
    <li className="flex items-stretch border-b last:border-b-0">
      <button type="button" data-row={`food-${food.id}`} onClick={onOpen} className="flex min-h-14 min-w-0 flex-1 flex-col justify-center px-4 py-2 text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset active:bg-muted">
        <span className="truncate font-medium">{food.name}</span>
        <span className="metric truncate text-sm text-muted-foreground">
          {food.brand ? `${food.brand} · ` : ''}
          {portion ? `${portion.label} (${grams} g)` : `${grams} g`} · {fmtInt(kcal)} kcal
        </span>
      </button>
      <button
        type="button"
        aria-label={`Add ${food.name} to ${slotText}`}
        disabled={disabled}
        onClick={onQuickAdd}
        className="flex w-[56px] shrink-0 items-center justify-center text-brand-ink outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset active:bg-muted disabled:opacity-50"
      >
        <span aria-hidden="true" className="flex size-[36px] items-center justify-center rounded-full bg-brand-soft">
          <Plus className="size-[20px]" strokeWidth={2.4} />
        </span>
      </button>
    </li>
  )
}

function SavedRow({ meal, onOpen, onQuickAdd, slotText, disabled }: { meal: SavedMeal; onOpen(): void; onQuickAdd(): void; slotText: string; disabled: boolean }) {
  const totals = itemsTotals(meal.items)
  return (
    <li className="flex items-stretch border-b last:border-b-0">
      <button type="button" data-row={`saved-${meal.id}`} onClick={onOpen} className="flex min-h-14 min-w-0 flex-1 flex-col justify-center px-4 py-2 text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset active:bg-muted">
        <span className="truncate font-medium">{meal.name}</span>
        <span className="metric truncate text-sm text-muted-foreground">
          {meal.items.length} {meal.items.length === 1 ? 'item' : 'items'} · {fmtInt(totals.kcal)} kcal
        </span>
      </button>
      <button
        type="button"
        aria-label={`Add ${meal.name} to ${slotText}`}
        disabled={disabled}
        onClick={onQuickAdd}
        className="flex w-[56px] shrink-0 items-center justify-center text-brand-ink outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:ring-inset active:bg-muted disabled:opacity-50"
      >
        <span aria-hidden="true" className="flex size-[36px] items-center justify-center rounded-full bg-brand-soft">
          <Plus className="size-[20px]" strokeWidth={2.4} />
        </span>
      </button>
    </li>
  )
}

function ListShell({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col overflow-hidden rounded-xl border bg-card">
      {children}
    </ul>
  )
}

function Empty({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-foreground/15 px-5 py-6 text-center">
      <p className="font-display text-lg font-bold">{title}</p>
      <div className="text-balance text-muted-foreground">{children}</div>
      {actions ? <div className="mt-1 flex flex-wrap justify-center gap-2">{actions}</div> : null}
    </div>
  )
}

/** Search / quick add (REPORT §8.1, §8.2): your foods, saved meals, quick kcal and create-a-food, for any meal and day. */
export function SearchSheet({ date, slot }: { date?: DayKey; slot?: MealSlot }) {
  const today = useToday()
  const cutoffHour = useProfile()?.dayCutoffHour
  const [view, setView] = useState<View>({ kind: 'list' })
  // Which list row opened the current view, so Back can hand focus to it.
  const [openedRow, setOpenedRow] = useState<string | null>(null)
  useViewFocus(view.kind, openedRow)
  const [tab, setTab] = useState<SearchTab>(() => peekSearchTab() ?? 'recent')
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<MealSlot>(() => slot ?? defaultSlotFor(new Date(), cutoffHour))
  const [busy, setBusy] = useState(false)
  // State lags a fast second tap or Enter by a render; the ref closes that gap so nothing saves twice.
  const working = useRef(false)
  const guarded = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    if (working.current) return undefined
    working.current = true
    setBusy(true)
    try {
      return await work()
    } finally {
      working.current = false
      setBusy(false)
    }
  }
  // Opened from the FAB while the Log tab is on another day: add to the day on screen.
  const [day] = useState<DayKey | undefined>(() => date ?? currentLogDate())
  const logDate = day ?? today

  useEffect(() => {
    clearSearchTab()
  }, [])

  const slotText = slotLabel(target)
  const targetBar = <TargetBar slot={target} onSlot={setTarget} dayText={dayLabel(logDate, today)} />

  const recents = useRecentFoods(20)
  const favorites = useFavoriteFoods()
  const all = useAllFoods()
  const saved = useSavedMeals()
  const results = useFoodSearch(query)

  const add = async (items: MealItem[], extra: { foodId?: number; savedMealId?: number } = {}) => {
    const meal = await guarded(() =>
      addToDiary({
        date: logDate,
        slot: target,
        items,
        usedFoodIds: extra.foodId !== undefined ? [extra.foodId] : undefined,
        savedMealId: extra.savedMealId,
      }),
    )
    if (meal) closeSheet()
  }

  const backToList = () => setView({ kind: 'list' })

  if (view.kind === 'quick') {
    return <QuickAdd onBack={backToList} onAdd={(item) => void add([item])} slotText={slotText} targetBar={targetBar} busy={busy} />
  }
  if (view.kind === 'create') {
    return (
      <FoodForm
        busy={busy}
        presetName={view.name}
        onBack={backToList}
        onSave={(draft: FoodDraft) => {
          void guarded(() => createFood({ name: draft.name, brand: draft.brand, per100g: draft.per100g, portions: draft.portions })).then((food) => {
            if (food?.id !== undefined) setView({ kind: 'food', id: food.id })
          })
        }}
      />
    )
  }
  if (view.kind === 'edit') {
    return <EditFood id={view.id} busy={busy} guarded={guarded} onDone={() => setView({ kind: 'food', id: view.id })} />
  }
  if (view.kind === 'food') {
    return (
      <FoodDetail
        foodId={view.id}
        onBack={backToList}
        onEdit={() => setView({ kind: 'edit', id: view.id })}
        onRemoved={backToList}
        onAdd={(item, foodId) => void add([item], { foodId })}
        slotText={slotText}
        targetBar={targetBar}
        busy={busy}
      />
    )
  }
  if (view.kind === 'saved') {
    return (
      <SavedMealDetail
        id={view.id}
        onBack={backToList}
        onRemoved={backToList}
        onAdd={(items, savedMealId) => void add(items, { savedMealId })}
        slotText={slotText}
        targetBar={targetBar}
        busy={busy}
      />
    )
  }

  const searching = query.trim() !== ''
  const foodRows = (foods: readonly Food[], label: string) => (
    <ListShell label={label}>
      {foods.map((food) => (
        <FoodRow
          key={food.id}
          food={food}
          slotText={slotText}
          disabled={busy}
          onOpen={() => {
            setOpenedRow(`food-${food.id}`)
            setView({ kind: 'food', id: food.id! })
          }}
          onQuickAdd={() => void add([itemFromFood(food, defaultGrams(food))], { foodId: food.id })}
        />
      ))}
    </ListShell>
  )

  let body: ReactNode
  if (searching) {
    body = results.loading ? (
      <Skeleton className="h-28" />
    ) : results.foods.length > 0 ? (
      foodRows(results.foods, 'Search results')
    ) : (
      <Empty
        title="No match in your foods"
        actions={
          <Button variant="outline" onClick={() => setView({ kind: 'create', name: query.trim() })}>
            Create “{query.trim()}”
          </Button>
        }
      >
        Create it once and it's one tap next time. Food database search comes later.
      </Empty>
    )
  } else if (tab === 'recent') {
    body =
      recents.length > 0 ? (
        foodRows(recents, 'Recent foods')
      ) : (
        <Empty title="Nothing here yet">
          Foods you add show up here, so logging them again is one tap.
        </Empty>
      )
  } else if (tab === 'favorites') {
    body =
      favorites.length > 0 ? (
        foodRows(favorites, 'Favorite foods')
      ) : (
        <Empty title="No favorites yet">Open a food and tap the heart to keep it here.</Empty>
      )
  } else if (tab === 'foods') {
    body = all.loading ? (
      <Skeleton className="h-28" />
    ) : all.foods.length > 0 ? (
      foodRows(all.foods, 'My foods')
    ) : (
      <Empty title="No foods yet">
        Foods you create live here. Food database search comes later.
      </Empty>
    )
  } else {
    body =
      saved.length > 0 ? (
        <ListShell label="Saved meals">
          {saved.map((meal) => (
            <SavedRow
              key={meal.id}
              meal={meal}
              slotText={slotText}
              disabled={busy}
              onOpen={() => {
                setOpenedRow(`saved-${meal.id}`)
                setView({ kind: 'saved', id: meal.id! })
              }}
              onQuickAdd={() => void add(meal.items, { savedMealId: meal.id })}
            />
          ))}
        </ListShell>
      ) : (
        <Empty title="No saved meals yet">On the Log tab, tap the bookmark on a meal to save it, then add it back here in one tap.</Empty>
      )
  }

  return (
    <SheetFrame title="Add food" footer={targetBar}>
      <div className="flex flex-col gap-4">
        <div className="relative">
          {/* px, not rem: the field's padding is px so the text keeps its room at large text sizes, and the icon must not outgrow it. */}
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-[16px] size-[20px] -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search your foods"
            placeholder="Search foods"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-12 rounded-full pr-[48px] pl-[44px] text-base md:text-base [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute top-1/2 right-[4px] flex size-[44px] -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
            >
              <X aria-hidden="true" className="size-[20px]" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setView({ kind: 'quick' })}>
            <Zap aria-hidden="true" />
            Quick add
          </Button>
          <Button variant="outline" onClick={() => setView({ kind: 'create' })}>
            <Plus aria-hidden="true" />
            Create food
          </Button>
        </div>

        {searching ? null : (
          <Pills<SearchTab> label="Food lists" value={tab} onChange={setTab} options={TABS} />
        )}
        {searching ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <BookmarkCheck aria-hidden="true" className="size-4 shrink-0" />
            Searching your foods. Food database search comes later.
          </p>
        ) : null}

        {body}
      </div>
    </SheetFrame>
  )
}

/** Edit a food you made. */
function EditFood({ id, busy, guarded, onDone }: { id: number; busy: boolean; guarded<T>(work: () => Promise<T>): Promise<T | undefined>; onDone(): void }) {
  const { data: food, loading } = useLiveState(async () => (await foodRepo.get(id)) ?? null, [id], null as Food | null)
  if (!food) {
    return (
      <SheetFrame title={loading ? 'Loading' : 'Food not found'}>
        <Button variant="ghost" onClick={onDone} className="-ml-3">
          Back
        </Button>
      </SheetFrame>
    )
  }
  return (
    <FoodForm
      initial={food}
      busy={busy}
      onBack={onDone}
      onSave={(draft) => {
        void guarded(() => updateFood(id, { name: draft.name, brand: draft.brand, per100g: draft.per100g, portions: draft.portions })).then((saved) => {
          if (saved) onDone()
        })
      }}
    />
  )
}
