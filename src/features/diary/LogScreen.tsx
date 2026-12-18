import { useMemo, useState } from 'react'
import { Copy, NotebookPen, Search } from 'lucide-react'
import { getLogAction, runLogAction } from '@/app/logActions'
import { useAppState } from '@/app/state/useAppState'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { useDaySummaries } from '@/db'
import type { MealItem, MealSlot } from '@/db/types'
import { addDaysKey } from '@/domain'
import { DateStrip } from './DateStrip'
import { DayRing, DayTotals } from './DayTotals'
import { ItemEditor } from './ItemEditor'
import { MealSection } from './MealSection'
import { SaveMealDialog } from './SaveMealDialog'
import { DbErrorNotice, Skeleton } from './bits'
import { dayLabel, longDayLabel } from './dayLabel'
import { copyFromDay } from './diaryActions'
import { selectDiaryDay, setSearchTab, useDiaryDate, useLogPresence, type SearchTab } from './diaryStore'
import { SLOTS, mealsTotals, rowsOf, slotLabel, type DiaryRow } from './nutrition'
import { useDayMeals } from './useDiary'

const SEARCH_ACTION = getLogAction('search')

const SHORTCUTS: readonly { tab: SearchTab; label: string }[] = [
  { tab: 'recent', label: 'Recent' },
  { tab: 'favorites', label: 'Favorites' },
  { tab: 'foods', label: 'My foods' },
  { tab: 'saved', label: 'Saved meals' },
]

interface Editing {
  mealId: number
  index: number
  original: MealItem
}

/** Log (REPORT §8.1): day strip, header ring, Recent / Favorites / My foods / Saved meals, then the day's meals. */
export function LogScreen() {
  useLogPresence()
  const { today, target } = useAppState()
  const date = useDiaryDate(today)
  const { meals, loading } = useDayMeals(date)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [saving, setSaving] = useState<{ label: string; items: MealItem[] } | null>(null)
  const [copying, setCopying] = useState(false)

  const previous = addDaysKey(date, -1)
  const previousLogged = (useDaySummaries(previous, previous)[previous]?.mealCount ?? 0) > 0

  const totals = useMemo(() => mealsTotals(meals), [meals])
  const rows = useMemo(() => rowsOf(meals), [meals])
  const bySlot = useMemo(() => {
    const map = new Map<MealSlot, DiaryRow[]>(SLOTS.map(({ slot }) => [slot, []]))
    for (const row of rows) map.get(row.meal.slot)?.push(row)
    return map
  }, [rows])

  const target_kcal = target ? Math.round(target.kcal) : null
  const isEmpty = !loading && meals.length === 0

  const openSearch = (slot?: MealSlot, tab?: SearchTab) => {
    if (tab) setSearchTab(tab)
    runLogAction(SEARCH_ACTION, { date, slot })
  }

  const copy = async () => {
    if (copying) return
    setCopying(true)
    await copyFromDay(previous, date)
    setCopying(false)
  }

  return (
    <div>
      <PageHeader
        title="Log"
        subtitle={<span aria-label={longDayLabel(date)}>{dayLabel(date, today)}</span>}
        aside={<DayRing kcal={totals.kcal} target={target_kcal} />}
      />

      <DateStrip today={today} selected={date} onSelect={(day) => selectDiaryDay(day, today)} />

      <div className="mt-4 flex flex-col gap-3 px-4">
        <DbErrorNotice />

        <button
          type="button"
          onClick={() => openSearch()}
          className="flex min-h-12 w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[24px] border bg-card px-4 py-2 text-left text-muted-foreground outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted"
        >
          <Search aria-hidden="true" className="size-[20px] shrink-0" />
          <span className="min-w-0 flex-auto">Search foods</span>
        </button>
        {/* One scrolling row (the fourth chip peeks) instead of two wrapped rows above the meals. */}
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" aria-label="Food shortcuts">
          {SHORTCUTS.map(({ tab, label }) => (
            <li key={tab} className="shrink-0">
              <button
                type="button"
                onClick={() => openSearch(undefined, tab)}
                className="min-h-11 rounded-full border bg-card px-4 text-base font-medium outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted"
              >
                {label}
              </button>
            </li>
          ))}
        </ul>

        {loading ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading your day">
            <Skeleton className="h-28" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : (
          <>
            {isEmpty ? (
              <EmptyState icon={NotebookPen} title={date === today ? 'Nothing logged yet today' : 'Nothing logged this day'}>
                {date === today ? 'Add what you eat, or start from a recent food.' : 'You can still add meals to this day.'}
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <Button onClick={() => openSearch()}>Add food</Button>
                  {previousLogged ? (
                    <Button variant="outline" onClick={() => void copy()} disabled={copying}>
                      <Copy aria-hidden="true" />
                      {date === today ? 'Copy yesterday' : 'Copy the day before'}
                    </Button>
                  ) : null}
                </div>
              </EmptyState>
            ) : (
              <DayTotals totals={totals} target={target_kcal} />
            )}

            <div className="flex flex-col gap-3">
              {SLOTS.map(({ slot }) => (
                <MealSection
                  key={slot}
                  slot={slot}
                  rows={bySlot.get(slot) ?? []}
                  onAdd={() => openSearch(slot)}
                  onOpenRow={(row) => row.meal.id !== undefined && setEditing({ mealId: row.meal.id, index: row.index, original: row.item })}
                  onSave={(items) => setSaving({ label: slotLabel(slot), items })}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* The item editor is local to this tab (the shared sheet host only knows the log flows). */}
      <Drawer open={editing !== null} onOpenChange={(open) => !open && setEditing(null)} showSwipeHandle>
        <DrawerContent className="text-base">
          {editing ? <ItemEditor key={`${editing.mealId}:${editing.index}`} {...editing} onClose={() => setEditing(null)} /> : null}
        </DrawerContent>
      </Drawer>

      <SaveMealDialog items={saving?.items ?? null} label={saving?.label ?? ''} onClose={() => setSaving(null)} />
    </div>
  )
}
