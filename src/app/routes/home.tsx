import { Flame, Hourglass, Target } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Chip } from '@/components/Chip'
import { MilestoneBadge } from '@/components/MilestoneBadge'
import { AvatarPlaceholder, EmptyRing, EmptySparkline } from '@/components/placeholders'
import { greetingFor } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { announcePlaceholder, getLogAction } from '../logActions'

const QUICK_LOG = (['weigh-in', 'photo', 'describe'] as const).map(getLogAction)

/**
 * Home (REPORT §8.3): avatar hero in the top ~55%, then Calories + Weight cards, goal bar and a
 * quick-log row that duplicates the FAB for thumb reach. Empty shell: no fake numbers.
 */
export function HomeScreen() {
  const now = useNow()
  const dateLabel = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <div className="flex flex-col">
      <section
        aria-labelledby="home-greeting"
        // The gradient starts from the page background so the top edge matches theme-color (the
        // iOS status-bar strip) on every tab, then warms into the hero colours.
        className="relative flex min-h-[55dvh] flex-col overflow-hidden rounded-b-[2rem] bg-[linear-gradient(to_bottom,var(--background),var(--hero-from)_22%,var(--hero-via)_58%,var(--hero-to))] px-4 pt-[calc(var(--safe-top)+1rem)] pb-5"
      >
        {/* Date as an eyebrow above the greeting: long dates never squeeze or orphan beside it. */}
        <p className="text-sm font-medium text-muted-foreground">{dateLabel}</p>
        <h1 id="home-greeting" className="font-display text-[1.75rem] leading-tight font-extrabold tracking-tight">
          {greetingFor(now)}
        </h1>

        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Status">
          <li>
            <Chip icon={Hourglass}>
              Calibrating <span className="metric">0/7</span>
              <span className="sr-only">weigh-ins</span>
            </Chip>
          </li>
          <li>
            <Chip icon={Flame}>No streak yet</Chip>
          </li>
        </ul>

        <div className="relative mt-auto flex flex-col items-center pt-4">
          <p className="relative mb-3 max-w-[17rem] rounded-3xl border border-foreground/10 bg-card px-4 py-2.5 text-center font-display text-[1.0625rem] leading-snug font-bold shadow-sm after:absolute after:top-full after:left-1/2 after:-ml-2 after:border-8 after:border-transparent after:border-t-card dark:shadow-none">
            Welcome! Log anything to wake me up.
          </p>
          <AvatarPlaceholder />
          <MilestoneBadge milestone="M3" className="mt-2 bg-card/70" />
        </div>
      </section>

      <div className="flex flex-col gap-3 px-4 pt-4">
        <div className="grid grid-cols-2 gap-3">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Calories</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-2">
              <div className="relative">
                <EmptyRing size={88} stroke={9} label="Calories ring: nothing logged yet" />
                <span aria-hidden="true" className="metric absolute inset-0 flex items-center justify-center font-display text-xl font-extrabold text-muted-foreground">
                  –
                </span>
              </div>
              <p className="text-center text-sm text-muted-foreground">Daily budget comes with your goal.</p>
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle>Weight</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-2">
              {/* No unit until M2: weights are stored in kg and shown in the profile's unitsPref. */}
              <p className="metric font-display text-[1.75rem] leading-none font-extrabold text-muted-foreground">
                <span aria-hidden="true">–</span>
                <span className="sr-only">No weigh-ins yet</span>
              </p>
              <EmptySparkline className="mt-auto" />
              <p className="text-sm text-muted-foreground">Your 14-day trend shows here.</p>
            </CardContent>
          </Card>
        </div>

        <Card size="sm">
          <CardContent className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 font-display text-lg font-bold">
                <Target aria-hidden="true" className="size-5 text-brand-ink" />
                Goal
              </p>
              <MilestoneBadge milestone="M2" />
            </div>
            <div aria-hidden="true" className="grid h-2.5 grid-cols-5 gap-1">
              {Array.from({ length: 5 }, (_, index) => (
                <span key={index} className="rounded-full bg-muted" />
              ))}
            </div>
            <p className="text-sm text-muted-foreground">Set a goal to see milestones and “at this pace” dates.</p>
          </CardContent>
        </Card>

        <section aria-labelledby="quick-log-title">
          <h2 id="quick-log-title" className="sr-only">
            Quick log
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {QUICK_LOG.map((action) => {
              const Icon = action.icon
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => announcePlaceholder(action)}
                  className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl border bg-card px-2 py-2 text-sm font-semibold outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-[0.98] active:bg-muted"
                >
                  <Icon aria-hidden="true" className="size-5 text-brand-ink" strokeWidth={2.2} />
                  {action.label}
                </button>
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}
