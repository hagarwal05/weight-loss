import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Status chip: icon + text, never colour alone (REPORT §8.7). */
export function Chip({ icon: Icon, children, className }: { icon: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-foreground/10 bg-card/75 px-3.5 py-1 text-sm font-medium backdrop-blur-sm dark:bg-card/60',
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={2.2} />
      {children}
    </span>
  )
}
