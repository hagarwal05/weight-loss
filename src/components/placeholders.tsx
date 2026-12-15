import { cn } from '@/lib/utils'

/**
 * Empty-state visuals that preview the M2-M4 widgets (REPORT §8.3) without inventing data:
 * an unfilled calories ring, a flat sparkline baseline and a neutral avatar silhouette.
 */

export function EmptyRing({ size = 96, stroke = 10, label, className }: { size?: number; stroke?: number; label: string; className?: string }) {
  const radius = (size - stroke) / 2
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn('shrink-0', className)}
    >
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeDasharray="2 6"
        strokeLinecap="round"
        className="text-foreground/25"
      />
    </svg>
  )
}

export function EmptySparkline({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 140 48" preserveAspectRatio="none" className={cn('h-12 w-full', className)}>
      <line x1="2" y1="34" x2="138" y2="34" stroke="currentColor" strokeWidth="2" strokeDasharray="3 6" strokeLinecap="round" className="text-foreground/25" />
      {[2, 47, 92, 138].map((x) => (
        <circle key={x} cx={x} cy={34} r={2.5} className="fill-foreground/20" />
      ))}
    </svg>
  )
}

/** Neutral silhouette standing in for the M3 avatar. Breathes gently (off under reduced motion). */
export function AvatarPlaceholder({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Avatar placeholder. Your avatar arrives in milestone M3."
      viewBox="0 0 200 240"
      className={cn('h-60 max-h-[40dvh] w-auto max-w-full origin-bottom animate-breathe', className)}
    >
      <ellipse cx="100" cy="228" rx="62" ry="9" className="fill-foreground/10" />
      <path
        d="M44 226 C44 168 66 140 100 140 C134 140 156 168 156 226 Z"
        className="fill-card/80 stroke-foreground/30"
        strokeWidth="3"
        strokeDasharray="7 7"
        strokeLinejoin="round"
      />
      <circle cx="100" cy="82" r="50" className="fill-card/90 stroke-foreground/30" strokeWidth="3" strokeDasharray="7 7" />
      <circle cx="82" cy="80" r="5" className="fill-foreground/45" />
      <circle cx="118" cy="80" r="5" className="fill-foreground/45" />
      <path d="M86 102 Q100 110 114 102" fill="none" className="stroke-foreground/45" strokeWidth="4" strokeLinecap="round" />
      <circle cx="72" cy="96" r="7" className="fill-coral/35" />
      <circle cx="128" cy="96" r="7" className="fill-coral/35" />
    </svg>
  )
}
