import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer'
import { MilestoneBadge } from '@/components/MilestoneBadge'
import { cn } from '@/lib/utils'
import { announcePlaceholder, LOG_ACTIONS, type LogAction } from '../logActions'
import { FAB_LABEL } from '../tabs'

const TONES: Record<LogAction['id'], string> = {
  'weigh-in': 'bg-brand-soft text-brand-ink',
  photo: 'bg-coral-soft text-coral-ink',
  describe: 'bg-brand-soft text-brand-ink',
  search: 'bg-coral-soft text-coral-ink',
}

/** Centre FAB (56px) + bottom sheet with the four log actions (REPORT §8.1). */
export function FabSheet() {
  const [open, setOpen] = useState(false)

  const choose = (action: LogAction) => {
    setOpen(false)
    announcePlaceholder(action)
  }

  return (
    <Drawer open={open} onOpenChange={setOpen} showSwipeHandle>
      <DrawerTrigger
        aria-label={FAB_LABEL}
        className="-mt-[24px] flex aspect-square size-[56px] shrink-0 items-center justify-center rounded-full bg-fab text-fab-foreground shadow-[0_8px_20px_-6px_oklch(45%_0.12_172/0.55)] ring-4 ring-background transition-transform outline-none select-none focus-visible:ring-ring/70 active:scale-95 dark:shadow-[0_8px_20px_-8px_oklch(0%_0_0/0.7)]"
      >
        <Plus className="size-[28px]" strokeWidth={2.6} aria-hidden="true" />
      </DrawerTrigger>
      <DrawerContent className="text-base">
        <div className="mx-auto w-full max-w-lg px-[16px] pb-[calc(var(--safe-bottom)+1rem)]">
          <DrawerHeader className="px-1 pt-2 text-left group-data-[swipe-axis=y]/drawer-popup:text-left">
            <DrawerTitle className="font-display text-2xl font-extrabold">What would you like to log?</DrawerTitle>
            <DrawerDescription className="text-base text-balance">
              Logging arrives over the next milestones. Here’s what’s coming.
            </DrawerDescription>
          </DrawerHeader>
          {/* Two tiles per row, one per row once large text would make two too narrow (8.5rem
              grows with the text size; the gutters are px). */}
          <ul className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-[12px]" aria-label="Log actions">
            {LOG_ACTIONS.map((action) => {
              const Icon = action.icon
              return (
                <li key={action.id}>
                  <button
                    type="button"
                    onClick={() => choose(action)}
                    className="flex h-full min-h-32 w-full flex-col items-start gap-2 rounded-2xl border bg-card p-[16px] text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-[0.98] active:bg-muted"
                  >
                    <span
                      aria-hidden="true"
                      className={cn('flex size-11 items-center justify-center rounded-full', TONES[action.id])}
                    >
                      <Icon className="size-6" strokeWidth={2.1} />
                    </span>
                    <span className="font-semibold leading-tight">{action.label}</span>
                    <MilestoneBadge milestone={action.milestone} className="mt-auto" />
                  </button>
                </li>
              )
            })}
          </ul>
          <DrawerClose render={<Button variant="secondary" size="lg" className="mt-4 w-full" />}>
            Close
          </DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
