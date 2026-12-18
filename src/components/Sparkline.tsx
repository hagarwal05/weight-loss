import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export interface SparklinePoint {
  date: string
  trend: number
  /** Raw reading for the day, drawn as a faint dot. Omit/null for interpolated days. */
  kg?: number | null
}

export interface SparklineProps {
  points: SparklinePoint[]
  height?: number
  className?: string
  /** Spoken description, e.g. "Trend down 0.8 kg over 14 days". */
  summary: string
}

const PAD_X = 6
const PAD_Y = 7
const FALLBACK_WIDTH = 140

/** Element width in px, kept current with ResizeObserver (a fixed fallback where it doesn't exist). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null)
  const [width, setWidth] = useState(FALLBACK_WIDTH)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const w = el.getBoundingClientRect().width
      if (w > 0) setWidth(w)
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/**
 * Monotone cubic (Fritsch-Carlson) through the points: smooth like a spline but never overshoots the
 * data, so the trend line can't dip below a real minimum between two readings.
 */
export function smoothPath(pts: readonly { x: number; y: number }[]): string {
  const n = pts.length
  if (n === 0) return ''
  const first = pts[0]!
  if (n === 1) return `M${first.x.toFixed(1)} ${first.y.toFixed(1)}`
  const dx: number[] = []
  const slope: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    dx.push(b.x - a.x)
    slope.push(b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x))
  }
  const m: number[] = [slope[0]!]
  for (let i = 1; i < n - 1; i++) {
    const s0 = slope[i - 1]!
    const s1 = slope[i]!
    m.push(s0 * s1 <= 0 ? 0 : (s0 + s1) / 2)
  }
  m.push(slope[n - 2]!)
  for (let i = 0; i < n - 1; i++) {
    const s = slope[i]!
    if (s === 0) {
      m[i] = 0
      m[i + 1] = 0
      continue
    }
    const a = m[i]! / s
    const b = m[i + 1]! / s
    const h = Math.hypot(a, b)
    if (h > 3) {
      m[i] = (3 * a * s) / h
      m[i + 1] = (3 * b * s) / h
    }
  }
  let d = `M${first.x.toFixed(1)} ${first.y.toFixed(1)}`
  for (let i = 0; i < n - 1; i++) {
    const p = pts[i]!
    const q = pts[i + 1]!
    const w = dx[i]! / 3
    d += ` C${(p.x + w).toFixed(1)} ${(p.y + m[i]! * w).toFixed(1)} ${(q.x - w).toFixed(1)} ${(q.y - m[i + 1]! * w).toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`
  }
  return d
}

/**
 * The last N trend points as a smooth line with faint raw dots. The vertical range is at least 1 %
 * of body weight, so a flat trend looks flat instead of zooming daily noise into a cliff. Heavier is
 * higher on the screen: no value judgement is drawn, only direction.
 */
export function Sparkline({ points: allPoints, height = 48, className, summary }: SparklineProps) {
  const [ref, width] = useWidth<HTMLDivElement>()
  // A non-finite trend can't be placed on the chart; dropping it up front keeps NaN out of every coordinate.
  const points = allPoints.filter((p) => Number.isFinite(p.trend))
  const trends = points.map((p) => p.trend)
  const innerW = Math.max(1, width - PAD_X * 2)
  const innerH = Math.max(1, height - PAD_Y * 2)

  let body: React.ReactNode
  if (trends.length < 2) {
    const y = height / 2
    body = (
      <>
        <line x1={PAD_X} x2={width - PAD_X} y1={y} y2={y} stroke="currentColor" strokeWidth={2} strokeDasharray="3 6" strokeLinecap="round" className="text-foreground/25" />
        {trends.length === 1 ? <circle cx={width - PAD_X} cy={y} r={4} className="fill-brand-ink" /> : null}
      </>
    )
  } else {
    const lo = Math.min(...trends)
    const hi = Math.max(...trends)
    const mid = (lo + hi) / 2
    const span = Math.max(hi - lo, Math.abs(mid) * 0.01, 1e-6)
    const yOf = (value: number) => PAD_Y + innerH - ((value - (mid - span / 2)) / span) * innerH
    const xOf = (i: number) => PAD_X + (innerW * i) / (points.length - 1)
    const line = points.map((p, i) => ({ x: xOf(i), y: yOf(p.trend) }))
    const last = line[line.length - 1]!
    body = (
      <>
        {points.map((p, i) =>
          typeof p.kg === 'number' && Number.isFinite(p.kg) ? (
            <circle key={p.date} cx={xOf(i)} cy={Math.min(height - 2, Math.max(2, yOf(p.kg)))} r={2.2} className="fill-foreground/20" />
          ) : null,
        )}
        <path d={smoothPath(line)} fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className="text-brand-ink" />
        <circle cx={last.x} cy={last.y} r={4.2} className="fill-brand-ink stroke-card" strokeWidth={2} />
      </>
    )
  }

  return (
    <div ref={ref} className={cn('w-full', className)} style={{ height }}>
      <svg role="img" aria-label={summary} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible">
        {body}
      </svg>
    </div>
  )
}
