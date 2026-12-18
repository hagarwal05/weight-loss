import { KeyRound, Search, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { DayKey, MealSlot } from '@/db/types'
import { closeSheet } from '@/app/sheets'
import { openManualEntry } from './manualEntry'
import { goToAiSettings } from './runtime'

/**
 * Shown instead of a dead end when no provider is ready. AI is optional here: the manual ways to
 * log a meal are one tap away, and the setup path takes the user straight to the AI card.
 */
export function NoKeyPrompt({
  mode,
  date,
  slot,
  idleWithKey = [],
}: {
  mode: 'photo' | 'describe'
  date?: DayKey
  slot?: MealSlot
  /** Providers that hold a key but are switched off or unconfirmed (so "no key" would be wrong). */
  idleWithKey?: readonly string[]
}) {
  const hasIdle = idleWithKey.length > 0
  const manual = () => openManualEntry({ date, slot })
  return (
    <div className="flex flex-col gap-4 pt-2 pb-2" data-testid="no-key-prompt">
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-foreground/15 px-[20px] py-[24px] text-center">
        <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
          <Sparkles className="size-6" strokeWidth={2} />
        </span>
        <p className="font-display text-lg font-bold">{hasIdle ? 'AI is switched off for now' : 'Turn on AI estimates'}</p>
        <p className="text-balance text-muted-foreground">
          {hasIdle
            ? `You have a key saved for ${idleWithKey.join(' and ')}, but it isn't switched on yet. Open AI settings to finish.`
            : `${mode === 'photo' ? 'Photo' : 'Describe'} estimates use a free key from Google or Groq. It takes about two minutes, costs nothing, and stays on this phone.`}
        </p>
        <Button className="mt-1" onClick={() => goToAiSettings(closeSheet)}>
          <KeyRound aria-hidden="true" />
          {hasIdle ? 'Open AI settings' : 'Set up AI'}
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <p className="font-medium">Or log it without AI</p>
        <Button variant="outline" size="lg" className="w-full justify-center" onClick={manual}>
          <Search aria-hidden="true" />
          Search foods or quick add
        </Button>
        <p className="text-sm text-muted-foreground">Your foods, saved meals, and a plain calorie number are all there.</p>
      </div>
    </div>
  )
}
