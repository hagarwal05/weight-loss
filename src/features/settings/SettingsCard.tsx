import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/** One titled card per settings section: icon + heading (a real h2) + optional blurb, then the content. */
export function SettingsCard({
  id,
  icon: Icon,
  title,
  description,
  children,
  className,
}: {
  id: string
  icon: LucideIcon
  title: string
  description?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <Card role="region" aria-labelledby={`${id}-title`} className={className}>
      <CardHeader>
        <h2 id={`${id}-title`} className="flex items-center gap-2.5 font-heading text-lg leading-snug font-bold">
          <span aria-hidden="true" className="flex size-[36px] shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
            <Icon className="size-[18px]" />
          </span>
          {title}
        </h2>
        {description ? <CardDescription className="text-base">{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className={cn('flex flex-col gap-4')}>{children}</CardContent>
    </Card>
  )
}

/** Label left, value right; wraps (value on its own line) when they don't fit, as at 200% text. */
export function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
      <dt className="min-w-0 text-muted-foreground">{label}</dt>
      <dd className="metric ml-auto min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}
