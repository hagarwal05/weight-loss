import { Camera, MessageSquareText, Scale, Search, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'

export interface LogAction {
  id: 'weigh-in' | 'photo' | 'describe' | 'search'
  label: string
  icon: LucideIcon
  /** Build-plan milestone that delivers it (research/REPORT.md §11, DECISIONS.md v1 scope). */
  milestone: string
  blurb: string
}

/** The FAB sheet's four actions (REPORT §8.1). Placeholders until their milestone lands. */
export const LOG_ACTIONS: readonly LogAction[] = [
  {
    id: 'weigh-in',
    label: 'Weigh in',
    icon: Scale,
    milestone: 'M2',
    blurb: 'Quick decimal entry, prefilled with your trend.',
  },
  {
    id: 'photo',
    label: 'Photo',
    icon: Camera,
    milestone: 'M5',
    blurb: 'Snap a meal and get an editable AI estimate.',
  },
  {
    id: 'describe',
    label: 'Describe',
    icon: MessageSquareText,
    milestone: 'M5',
    blurb: 'Type what you ate; AI drafts the numbers.',
  },
  {
    id: 'search',
    label: 'Search / Quick add',
    icon: Search,
    milestone: 'M4',
    blurb: 'Your foods and quick kcal. Food database in M6.',
  },
]

export function getLogAction(id: LogAction['id']): LogAction {
  const action = LOG_ACTIONS.find((candidate) => candidate.id === id)
  if (!action) throw new Error(`Unknown log action: ${id}`)
  return action
}

export function announcePlaceholder(action: LogAction): void {
  toast(`${action.label} arrives in ${action.milestone}`, {
    id: `placeholder-${action.id}`,
    description: action.blurb,
    duration: 3_500,
  })
}
