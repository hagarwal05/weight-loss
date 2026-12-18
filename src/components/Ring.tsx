import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface RingProps {
  /** Calories so far. */
  value: number
  /** Daily budget; null/0 draws a quiet "no target yet" ring. */
  target: number | null
  size?: number
  stroke?: number
  /** Replaces the generated accessible label. */
  label?: string
  className?: string
  /** Replaces the default centre text (remaining, or "+120" when over). */
  children?: ReactNode
}

const fmt = (n: number): string => Math.round(n).toLocaleString('en-US')

/** The sentence a screen reader hears; also the progressbar's valuetext (REPORT §8.7). */
export function ringLabel(value: number, target: number | null): string {
  const v = Math.max(0, Number.isFinite(value) ? value : 0)
  if (target === null || !(target > 0)) return `${fmt(v)} calories logged, no daily target set`
  const diff = Math.round(target) - Math.round(v)
  if (diff >= 0) return `${fmt(v)} of ${fmt(target)} calories, ${fmt(diff)} remaining`
  return `${fmt(v)} of ${fmt(target)} calories, ${fmt(-diff)} over`
}

/**
 * Calories ring. Over budget is a second lap in neutral ink with a "+120" label, never red
 * (REPORT §8.3, §8.8). The fill animates over 400 ms and is instant under reduced motion.
 * pathLength=100 keeps the dash maths in percent whatever the size.
 */
export function Ring({ value, target, size = 96, stroke = 10, label, className, children }: RingProps) {
  const v = Math.max(0, Number.isFinite(value) ? value : 0)
  const hasTarget = target !== null && target > 0
  const r = (size - stroke) / 2
  const c = size / 2
  const pct = hasTarget ? Math.min(v / target, 1) * 100 : 0
  const overPct = hasTarget && v > target ? Math.min((v - target) / target, 1) * 100 : 0
  const over = hasTarget ? Math.max(0, Math.round(v) - Math.round(target)) : 0
  const remaining = hasTarget ? Math.max(0, Math.round(target) - Math.round(v)) : 0
  const text = label ?? ringLabel(v, target)

  const arc = (percent: number, tone: string) => (
    <circle
      cx={c}
      cy={c}
      r={r}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      pathLength={100}
      strokeDasharray="100 100"
      transform={`rotate(-90 ${c} ${c})`}
      className={cn('transition-[stroke-dashoffset,opacity] duration-[400ms] ease-out motion-reduce:transition-none', tone)}
      style={{ strokeDashoffset: 100 - percent, opacity: percent > 0 ? 1 : 0 }}
    />
  )

  const centre =
    children ??
    (hasTarget ? (
      over > 0 ? (
        <>
          <span className="metric font-display leading-none font-extrabold" style={{ fontSize: size * 0.24 }}>
            +{fmt(over)}
          </span>
          <span className="leading-none text-muted-foreground" style={{ fontSize: size * 0.13 }}>
            over
          </span>
        </>
      ) : (
        <>
          <span className="metric font-display leading-none font-extrabold" style={{ fontSize: size * 0.24 }}>
            {fmt(remaining)}
          </span>
          <span className="leading-none text-muted-foreground" style={{ fontSize: size * 0.13 }}>
            left
          </span>
        </>
      )
    ) : (
      <>
        <span className="metric font-display leading-none font-extrabold" style={{ fontSize: size * 0.24 }}>
          {fmt(v)}
        </span>
        <span className="leading-none text-muted-foreground" style={{ fontSize: size * 0.13 }}>
          kcal
        </span>
      </>
    ))

  return (
    <div
      role="progressbar"
      aria-label={text}
      aria-valuetext={text}
      aria-valuemin={0}
      aria-valuemax={hasTarget ? target : undefined}
      aria-valuenow={hasTarget ? Math.min(v, target) : undefined}
      className={cn('relative shrink-0', className)}
      style={{ width: size, height: size }}
    >
      <svg aria-hidden="true" width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
        <circle cx={c} cy={c} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted" />
        {hasTarget ? arc(pct, 'text-primary') : null}
        {/* Second lap on top of the full ring: ink, not alarm colour. */}
        {hasTarget ? arc(overPct, 'text-foreground') : null}
      </svg>
      <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center gap-[2px]">
        {centre}
      </div>
    </div>
  )
}
