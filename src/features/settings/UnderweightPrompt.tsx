import { ExternalLink, HeartHandshake } from 'lucide-react'
import { EATING_DISORDER_LINKS, UNDERWEIGHT_PROMPT } from '@/domain'
import { cn } from '@/lib/utils'

/**
 * The GP / eating-disorder prompt (DECISIONS D2, REPORT §4.4). Warm, plain and never red: a heart
 * icon plus words carry the meaning. Shown on You and during onboarding when the trend BMI is low.
 */
export function UnderweightPrompt({ className }: { className?: string }) {
  return (
    <section aria-labelledby="underweight-title" className={cn('rounded-2xl border border-coral-ink/30 bg-coral-soft p-4', className)} data-testid="underweight-prompt">
      <h2 id="underweight-title" className="flex items-start gap-2.5 font-display text-lg leading-snug font-bold text-foreground">
        <HeartHandshake aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-coral-ink" />
        {UNDERWEIGHT_PROMPT.title}
      </h2>
      <p className="mt-2 text-base text-foreground">{UNDERWEIGHT_PROMPT.body}</p>
      <ul className="mt-3 flex flex-col gap-1" aria-label="Where to get support">
        {EATING_DISORDER_LINKS.map((link) => (
          <li key={link.url}>
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-base font-semibold text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
            >
              {link.label}
              <ExternalLink aria-hidden="true" className="size-4" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
