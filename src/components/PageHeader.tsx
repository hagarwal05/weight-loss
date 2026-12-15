import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  subtitle,
  aside,
  className,
}: {
  title: string
  subtitle?: ReactNode
  aside?: ReactNode
  className?: string
}) {
  return (
    <header className={cn('flex items-end justify-between gap-4 px-4 pt-[calc(var(--safe-top)+1.25rem)] pb-4', className)}>
      <div className="min-w-0">
        <h1 className="font-display text-[2rem] leading-tight font-extrabold tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-0.5 text-muted-foreground">{subtitle}</p> : null}
      </div>
      {aside ? <div className="shrink-0">{aside}</div> : null}
    </header>
  )
}
