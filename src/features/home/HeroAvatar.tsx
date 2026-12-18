import { Heart, Sparkles } from 'lucide-react'
import { AvatarView, describeAvatar, type AvatarLook, type AvatarReaction, type AvatarSettings } from '@/avatar'
import { cn } from '@/lib/utils'
import { useLargeText } from './useLargeText'
import { useLongPress } from './useLongPress'

export interface HeroAvatarProps {
  bmi: number
  m: number
  look: AvatarLook
  settings: AvatarSettings
  /** params.underweight: the same flag that shows the low-range prompt; body tweaks are not drawn while it is set. */
  lowRange?: boolean
  /** Motion on/off (off = static pose and instant changes). */
  animate: boolean
  reaction: AvatarReaction | null
  onReactionDone: () => void
  /** Increments each time a reaction starts; remounts the little hearts so they replay. */
  burst: number
  onTap: () => void
  onLongPress: () => void
  className?: string
}

/**
 * CSS height of the figure (REPORT §8.3 asks for ~240 px): big enough to read the face, small enough
 * that the cards and the quick-log row sit on the first screen of a 390x844 phone. At large text the
 * greeting and chips take more room, so the figure gives some back.
 */
export const HERO_AVATAR_HEIGHT = 'clamp(176px, 25dvh, 236px)'
export const HERO_AVATAR_HEIGHT_LARGE_TEXT = 'clamp(140px, 17dvh, 168px)'

/**
 * The hero. One big button (tap = happy, hold = edit); the visible "Edit avatar" button beside the
 * greeting is the non-gesture route. The spoken label carries the avatar's description, since a
 * button's children are presentational.
 */
export function HeroAvatar({ bmi, m, look, settings, lowRange, animate, reaction, onReactionDone, burst, onTap, onLongPress, className }: HeroAvatarProps) {
  const handlers = useLongPress({ onTap, onLongPress })
  const height = useLargeText() ? HERO_AVATAR_HEIGHT_LARGE_TEXT : HERO_AVATAR_HEIGHT
  // The page behind paints the chosen backdrop; the figure must not draw its own box on top of it.
  const hostBackdrop = { ...look, background: 'default' }
  const label = `${describeAvatar(bmi, m)}. Tap to say hi, or touch and hold to edit.`
  return (
    <button
      type="button"
      aria-label={label}
      {...handlers}
      className={cn(
        'relative flex touch-manipulation items-end justify-center rounded-3xl pb-1.5 outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-ring/60 motion-safe:active:scale-[0.99]',
        className,
      )}
    >
      {/* Ground shadow under the feet. */}
      <span aria-hidden="true" className="home-ground absolute bottom-0 left-1/2 h-6 w-40 -translate-x-1/2" />
      <span className="relative" style={{ height }}>
        <AvatarView
          bmi={bmi}
          m={m}
          look={hostBackdrop}
          settings={settings}
          lowRange={lowRange}
          height={height}
          animate={animate}
          reaction={reaction}
          onReactionDone={onReactionDone}
          className="drop-shadow-[0_6px_10px_oklch(30%_0.04_60/0.10)]"
        />
        {burst > 0 ? (
          <span key={burst} aria-hidden="true" className="home-burst pointer-events-none absolute inset-x-0 top-0 flex justify-center gap-1.5">
            <Heart className="size-4 fill-coral text-coral" />
            <Sparkles className="size-5 text-brand-ink" />
            <Heart className="size-3.5 fill-coral text-coral" />
          </span>
        ) : null}
      </span>
    </button>
  )
}
