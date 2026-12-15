import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { MilestoneBadge } from './MilestoneBadge'

export function EmptyState({
  icon: Icon,
  title,
  children,
  milestone,
  className,
}: {
  icon: LucideIcon
  title: string
  children?: ReactNode
  milestone?: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-2 rounded-xl border border-dashed border-foreground/15 px-5 py-6 text-center',
        className,
      )}
    >
      <span aria-hidden="true" className="mb-1 flex size-12 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
        <Icon className="size-6" strokeWidth={2} />
      </span>
      <p className="font-display text-lg font-bold">{title}</p>
      {children ? <div className="text-balance text-muted-foreground">{children}</div> : null}
      {milestone ? <MilestoneBadge milestone={milestone} className="mt-1" /> : null}
    </div>
  )
}
