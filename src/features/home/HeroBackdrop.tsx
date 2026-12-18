import type { CSSProperties, HTMLAttributes } from 'react'
import { resolveLook, type AvatarLook } from '@/avatar'
import { cn } from '@/lib/utils'
import type { HeroPeriod } from './period'
import './home.css'

/** Backdrop ids with hand-tuned light + dark pairs in home.css (--bg-<id>-1/-2). Others fall back to their palette hex stops. */
export const TUNED_BACKDROPS: readonly string[] = ['peach', 'mint', 'sky', 'lavender']

/** CSS for a two-tone swatch of a backdrop option, following the theme when the pair is tuned. */
export function backdropSwatch(id: string, stops: readonly [string, string]): string {
  const [top, bottom] = TUNED_BACKDROPS.includes(id) ? [`var(--bg-${id}-1)`, `var(--bg-${id}-2)`] : stops
  return `linear-gradient(135deg, ${top} 50%, ${bottom} 50%)`
}

export interface HeroBackdropProps extends HTMLAttributes<HTMLDivElement> {
  /** The look's background id; 'default' (or unknown) follows the time of day. */
  background: AvatarLook['background']
  period: HeroPeriod
  /** Panel = a self-contained card (editor preview) instead of fading in from the page colour. */
  panel?: boolean
}

/** Gradient backdrop shared by Home and the editor preview, so what you pick is what you get. */
export function HeroBackdrop({ background, period, panel, className, style, children, ...rest }: HeroBackdropProps) {
  const resolved = resolveLook({ background }).background
  const stops = resolved.stops
  const tuned = TUNED_BACKDROPS.includes(resolved.id)
  const vars = stops && !tuned ? ({ '--stop-top': stops[0], '--stop-bottom': stops[1] } as CSSProperties) : undefined
  return (
    <div
      {...rest}
      className={cn('home-hero', className)}
      data-period={period}
      data-custom={stops ? '' : undefined}
      data-bg={stops ? resolved.id : undefined}
      data-panel={panel ? '' : undefined}
      style={{ ...vars, ...style }}
    >
      {children}
    </div>
  )
}
