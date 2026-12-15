import { CalendarDays, CircleUserRound, House, NotebookPen, type LucideIcon } from 'lucide-react'

export interface TabDef {
  to: '/' | '/log' | '/calendar' | '/you'
  label: string
  icon: LucideIcon
}

/** Bottom tab bar (REPORT §8.1): Home · Log · (+) · Calendar · You. */
export const TABS: readonly TabDef[] = [
  { to: '/', label: 'Home', icon: House },
  { to: '/log', label: 'Log', icon: NotebookPen },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/you', label: 'You', icon: CircleUserRound },
]

/** Accessible name of the centre FAB. */
export const FAB_LABEL = 'Add entry'
