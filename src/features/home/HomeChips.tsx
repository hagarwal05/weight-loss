import { Backpack, BatteryLow, Flame, Hourglass, Smile, type LucideIcon } from 'lucide-react'
import { Chip } from '@/components/Chip'
import { cn } from '@/lib/utils'
import { useLargeText } from './useLargeText'
import { type ChipTone, MIN_READINGS_FOR_MOOD, healthChip, type BmiBand } from '@/domain'

// Literal class strings so Tailwind's scanner sees them.
const TONE_ICON: Record<NonNullable<ChipTone>, { icon: LucideIcon; iconClass: string }> = {
  'low-energy': { icon: BatteryLow, iconClass: '[&>svg]:text-muted-foreground' },
  good: { icon: Smile, iconClass: '[&>svg]:text-brand-ink' },
  extra: { icon: Backpack, iconClass: '[&>svg]:text-coral-ink' },
}

export interface HomeChipsProps {
  /** Adults only: the state chip is BMI-band wording (REPORT §9.2). */
  adult: boolean
  band: BmiBand | null
  calibrating: boolean
  /** Real readings in the current trend segment, shown as n/7. */
  readings: number
  streak: number
}

/** Icon + text chips (never colour alone): how the body might feel, calibration progress, streak. */
export function HomeChips({ adult, band, calibrating, readings, streak }: HomeChipsProps) {
  const state = adult ? healthChip(band) : { label: null, tone: null }
  const tone = state.tone ? TONE_ICON[state.tone] : null
  const shown = Math.min(Math.max(0, readings), MIN_READINGS_FOR_MOOD)
  // One swipeable row at large text keeps the avatar on the first screen instead of stacking three chips.
  const large = useLargeText()
  return (
    <ul className={cn('flex gap-2', large ? '-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>li]:shrink-0' : 'flex-wrap')} aria-label="Status">
      {state.label && tone ? (
        <li>
          <Chip icon={tone.icon} className={tone.iconClass}>
            <span>{state.label}</span>
          </Chip>
        </li>
      ) : null}
      {calibrating ? (
        <li>
          <Chip icon={Hourglass}>
            <span>
              Calibrating{' '}
              <span aria-hidden="true" className="metric">
                {shown}/{MIN_READINGS_FOR_MOOD}
              </span>
              <span className="sr-only">, {shown} of {MIN_READINGS_FOR_MOOD} weigh-ins</span>
            </span>
          </Chip>
        </li>
      ) : null}
      <li>
        <Chip icon={Flame} className="[&>svg]:text-coral-ink">
          {streak > 0 ? (
            <span>
              <span className="metric">{streak}</span> day{streak === 1 ? '' : 's'}
              <span className="sr-only"> logging streak</span>
            </span>
          ) : (
            <span>Start a streak</span>
          )}
        </Chip>
      </li>
    </ul>
  )
}
