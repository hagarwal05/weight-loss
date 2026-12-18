import { HeartCrack } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/features/diary/bits'

/** Placeholders shaped like the cards, so a returning user never sees "No weigh-ins yet" flash by. */
export function HomeSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">Loading your day</span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.75rem),1fr))] gap-3">
        <Skeleton className="h-56" />
        <Skeleton className="h-56" />
      </div>
      <Skeleton className="h-14" />
      <Skeleton className="h-28" />
    </div>
  )
}

/** The data could not be read: calm words and one way forward, never a stack trace or a blank screen. */
export function HomeLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col items-start gap-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <HeartCrack aria-hidden="true" className="size-5 text-muted-foreground" />
          Your data didn't load
        </h2>
        <p className="text-base text-muted-foreground">Nothing is lost. Give it another go, and if it keeps happening, close and reopen Mirror.</p>
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </CardContent>
    </Card>
  )
}
