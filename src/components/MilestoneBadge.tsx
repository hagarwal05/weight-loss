import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export function MilestoneBadge({ milestone, className }: { milestone: string; className?: string }) {
  return (
    // Wraps instead of clipping at large text sizes (the base badge is a fixed-height nowrap pill).
    <Badge
      variant="outline"
      className={cn(
        // rounded-[0.75rem]: a pill on one line; a rounded rectangle (never a clipping circle) on two.
        'h-auto min-h-6 max-w-full min-w-0 shrink rounded-[0.75rem] border-border px-2.5 py-0.5 text-center text-xs whitespace-normal text-muted-foreground',
        className,
      )}
    >
      Coming in {milestone}
    </Badge>
  )
}
