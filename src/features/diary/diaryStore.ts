/**
 * Which day the Log tab shows, plus a couple of one-shot hints for the search sheet. A tiny store
 * rather than a URL param: the date is app state (the day sheet sets it, then navigates to #/log),
 * and the shared sheet requests (src/app/sheets.ts) carry no room for a tab or focus hint.
 */
import { useEffect } from 'react'
import type { DayKey } from '@/db/types'
import { createStore, useStore } from '@/lib/createStore'

export type SearchTab = 'recent' | 'favorites' | 'foods' | 'saved'

interface DiaryState {
  /** null = follow "today" (it rolls over at the day cutoff on its own). */
  selected: DayKey | null
  /** True while the Log screen is mounted; the FAB's search sheet only inherits the day then. */
  onLog: boolean
  /** One-shot: which tab the next search sheet opens on. */
  tab: SearchTab | null
}

export const diaryStore = createStore<DiaryState>({ selected: null, onLog: false, tab: null })

/** Show `date` in the Log tab (the day sheet calls this, then navigates). */
export function selectDiaryDay(date: DayKey, today: DayKey): void {
  diaryStore.set({ selected: date === today ? null : date })
}

export function useDiaryDate(today: DayKey): DayKey {
  const { selected } = useStore(diaryStore)
  return selected && selected <= today ? selected : today
}

/** The day a search sheet opened without a date should add to: the one on screen, if Log is open. */
export function currentLogDate(): DayKey | undefined {
  const { selected, onLog } = diaryStore.get()
  return onLog && selected ? selected : undefined
}

/**
 * Marks the Log screen as open. Leaving it forgets the chosen day (the tab reopens on today), but
 * deferred, so React StrictMode's mount/unmount/mount in dev and a quick re-entry don't lose a day
 * the day sheet just selected.
 */
export function useLogPresence(): void {
  useEffect(() => {
    diaryStore.set({ onLog: true })
    return () => {
      diaryStore.set({ onLog: false })
      window.setTimeout(() => {
        if (!diaryStore.get().onLog) diaryStore.set({ selected: null })
      }, 0)
    }
  }, [])
}

/** Ask the next search sheet to open on `tab` (the Log tab's Recent / Favorites / ... chips). */
export function setSearchTab(tab: SearchTab): void {
  diaryStore.set({ tab })
}

/** Pure read (safe in a state initialiser under StrictMode); pair it with clearSearchTab in an effect. */
export const peekSearchTab = (): SearchTab | null => diaryStore.get().tab

export function clearSearchTab(): void {
  if (diaryStore.get().tab !== null) diaryStore.set({ tab: null })
}
