import { getLogAction, runLogAction } from '@/app/logActions'

const QUICK_LOG = (['weigh-in', 'photo', 'describe'] as const).map(getLogAction)

/** Weigh in / Photo / Describe, duplicating the FAB for thumb reach (REPORT §8.3). */
export function QuickLog({ date }: { date: string }) {
  return (
    <section aria-labelledby="quick-log-title">
      <h2 id="quick-log-title" className="sr-only">
        Quick log
      </h2>
      {/* Three across normally; one per row once large text would make a pill too narrow for its label. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] gap-2">
        {QUICK_LOG.map((action) => {
          const Icon = action.icon
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => runLogAction(action, { date })}
              className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl border bg-card px-2 py-2 text-sm font-semibold outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-[0.98] active:bg-muted"
            >
              <Icon aria-hidden="true" className="size-5 text-brand-ink" strokeWidth={2.2} />
              {action.label}
            </button>
          )
        })}
      </div>
    </section>
  )
}
