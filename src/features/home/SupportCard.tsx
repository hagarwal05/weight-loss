import { Link } from '@tanstack/react-router'
import { ChevronRight, HeartHandshake } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { UNDERWEIGHT_PROMPT } from '@/domain'

/** Shown instead of any praise when the trend is in the low range (DECISIONS D2). The full prompt and links live in You. */
export function SupportCard() {
  return (
    <Card size="sm" className="bg-coral-soft/60 ring-coral/30">
      <CardContent className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-coral-soft text-coral-ink">
          <HeartHandshake className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg leading-snug font-bold">{UNDERWEIGHT_PROMPT.title}</h2>
          <p className="mt-0.5 text-balance text-muted-foreground">
            I won't cheer on further loss. If food or weight feels hard right now, you deserve support.
          </p>
          <Link
            to="/you"
            className="mt-1 inline-flex min-h-11 items-center gap-0.5 font-semibold text-coral-ink underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
          >
            See support options
            <ChevronRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
