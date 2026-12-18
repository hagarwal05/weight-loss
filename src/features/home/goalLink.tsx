import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The Goal card heading on You (SettingsCard id="goal"). */
export const YOU_GOAL_ID = 'goal-title'
/** How long to wait for You to render its cards (they appear after its data loads). */
const FIND_GOAL_MS = 3000

/**
 * You draws its cards only once its data has loaded, which is after the router has already tried (and
 * failed) to scroll to the hash. So the link waits for the heading to exist, then brings it into view.
 */
export function scrollToGoalCard(options: { reducedMotion?: boolean; timeoutMs?: number } = {}): () => void {
  const deadline = performance.now() + (options.timeoutMs ?? FIND_GOAL_MS)
  let frame = 0
  const look = () => {
    const heading = document.getElementById(YOU_GOAL_ID)
    if (heading) {
      heading.scrollIntoView({ block: 'start', behavior: options.reducedMotion ? 'auto' : 'smooth' })
      return
    }
    if (performance.now() < deadline) frame = requestAnimationFrame(look)
  }
  frame = requestAnimationFrame(look)
  return () => cancelAnimationFrame(frame)
}

/** A 44 px link to the Goal card on You, on its own line so it never stretches a sentence. */
export function GoalLink({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Link
      to="/you"
      hash={YOU_GOAL_ID}
      onClick={() => {
        scrollToGoalCard({ reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches })
      }}
      className={cn(
        'flex min-h-11 w-fit items-center gap-0.5 rounded-lg font-semibold text-brand-ink underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/60',
        className,
      )}
    >
      {children}
      <ChevronRight aria-hidden="true" className="size-4" />
    </Link>
  )
}
