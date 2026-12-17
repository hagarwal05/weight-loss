import { Camera, MessageSquareText, Scale, Search, type LucideIcon } from 'lucide-react'
import { openSheet } from './sheets'

export interface LogAction {
  id: 'weigh-in' | 'photo' | 'describe' | 'search'
  label: string
  icon: LucideIcon
  blurb: string
}

/** The FAB sheet's four actions (REPORT §8.1). Each opens its flow in the shared SheetHost. */
export const LOG_ACTIONS: readonly LogAction[] = [
  { id: 'weigh-in', label: 'Weigh in', icon: Scale, blurb: 'Quick entry, prefilled with your trend.' },
  { id: 'photo', label: 'Photo', icon: Camera, blurb: 'Snap a meal and get an editable AI estimate.' },
  { id: 'describe', label: 'Describe', icon: MessageSquareText, blurb: 'Type what you ate; AI drafts the numbers.' },
  { id: 'search', label: 'Search / Quick add', icon: Search, blurb: 'Your foods, saved meals and quick kcal.' },
]

export function getLogAction(id: LogAction['id']): LogAction {
  const action = LOG_ACTIONS.find((candidate) => candidate.id === id)
  if (!action) throw new Error(`Unknown log action: ${id}`)
  return action
}

/** Start a log flow. Pass a date/slot when launched from a specific day or meal section. */
export function runLogAction(action: LogAction, context: { date?: string; slot?: 'breakfast' | 'lunch' | 'dinner' | 'snack' } = {}): void {
  if (action.id === 'weigh-in') openSheet({ kind: 'weigh-in', date: context.date })
  else openSheet({ kind: action.id, date: context.date, slot: context.slot })
}
