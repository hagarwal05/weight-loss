import type { Ref } from 'react'
import { CloudOff, ExternalLink, Hourglass, KeyRound, LifeBuoy, RotateCw, SearchX, Settings2, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { AiError } from '@/ai'
import { Button } from '@/components/ui/button'
import { describeAiError, type ErrorTone } from './errorCopy'
import { triedLabels } from './runtime'

const ICONS: Record<ErrorTone, LucideIcon> = {
  setup: KeyRound,
  limit: Hourglass,
  connection: CloudOff,
  answer: SearchX,
  key: KeyRound,
  other: TriangleAlert,
}

export interface AiErrorPanelProps {
  error: AiError
  online?: boolean
  /** Providers ready right now (enabled, free, keyed). */
  readyCount: number
  customLabel?: string
  onRetry?: () => void
  onOpenSettings?: () => void
  /** Offered whenever there is a way to log the meal by hand. */
  onManual?: () => void
  /** Hide the panel (a follow-up error leaves the draft in place). */
  onDismiss?: () => void
  /** Label of the retry button (default "Try again"). */
  retryLabel?: string
  className?: string
  /** Lets the sheet move focus to the message when it appears. */
  ref?: Ref<HTMLDivElement>
}

/**
 * One calm, specific message per failure kind (REPORT §8.8: no red, no blame), the next step as
 * buttons, and always a way to log the meal by hand. The user's photo/text is untouched by errors.
 */
export function AiErrorPanel({ error, online, readyCount, customLabel, onRetry, onOpenSettings, onManual, onDismiss, retryLabel = 'Try again', className, ref }: AiErrorPanelProps) {
  const view = describeAiError(error, {
    online: online ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    readyCount,
    triedLabels: triedLabels(error),
    ...(customLabel ? { customLabel } : {}),
  })
  const Icon = ICONS[view.tone]
  return (
    <div ref={ref} {...(ref ? { tabIndex: -1 } : {})} role="alert" data-error-kind={error.kind} className={`flex flex-col gap-3 rounded-2xl bg-coral-soft p-[16px] outline-none ${className ?? ''}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 flex size-[36px] shrink-0 items-center justify-center rounded-full bg-card text-coral-ink">
          <Icon className="size-[20px]" />
        </span>
        <div className="min-w-0">
          <p className="font-display text-lg leading-snug font-bold">{view.title}</p>
          <p className="mt-1 text-base">{view.body}</p>
          {view.tips.length > 0 ? (
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-base text-foreground/80">
              {view.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {view.verifyUrl ? (
          <a
            href={view.verifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-[20px] py-2 font-medium text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
          >
            <ExternalLink aria-hidden="true" className="size-4" />
            Open verification page
          </a>
        ) : null}
        {view.retry && onRetry ? (
          <Button onClick={onRetry}>
            <RotateCw aria-hidden="true" />
            {retryLabel}
          </Button>
        ) : null}
        {view.settings && onOpenSettings ? (
          <Button variant={view.retry ? 'outline' : 'default'} onClick={onOpenSettings}>
            <Settings2 aria-hidden="true" />
            AI settings
          </Button>
        ) : null}
        {onManual ? (
          <Button variant="outline" onClick={onManual}>
            <LifeBuoy aria-hidden="true" />
            Enter it myself
          </Button>
        ) : null}
        {onDismiss ? (
          <Button variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        ) : null}
      </div>
    </div>
  )
}
