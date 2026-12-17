/**
 * One app-wide sheet host. Any screen opens a flow with openSheet('weigh-in') etc.; AppShell renders
 * the matching component (src/app/layout/SheetHost.tsx). SHARED CONTRACT: feature folders register
 * their sheet component in SheetHost; they never mount their own top-level drawers for these flows.
 */
import { createStore, useStore } from '@/lib/createStore'
import type { DayKey, MealSlot } from '@/db/types'

export type SheetRequest =
  | { kind: 'weigh-in'; date?: DayKey }
  | { kind: 'photo'; date?: DayKey; slot?: MealSlot }
  | { kind: 'describe'; date?: DayKey; slot?: MealSlot }
  | { kind: 'search'; date?: DayKey; slot?: MealSlot }
  | { kind: 'avatar-editor' }
  | { kind: 'day'; date: DayKey }

export type SheetKind = SheetRequest['kind']

const store = createStore<{ current: SheetRequest | null }>({ current: null })

export const openSheet = (request: SheetRequest): void => store.set({ current: request })
export const closeSheet = (): void => store.set({ current: null })
export const useSheet = (): SheetRequest | null => useStore(store).current
export const sheetStore = store
