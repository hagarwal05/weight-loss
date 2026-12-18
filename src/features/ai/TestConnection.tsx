import { useEffect, useRef, useState } from 'react'
import { CircleCheck, ExternalLink, LoaderCircle, Plug, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { describeConnection, type ConnectionContext, type ConnectionView } from './errorCopy'
import { testProvider } from './runtime'

/**
 * "Test connection": one tiny text request that checks the key, the model name and browser access
 * together. The result says what actually worked: a status code means the host answered, a plain
 * network failure means the browser never reached it (offline, blocked, or CORS).
 */
export function TestConnection({
  providerId,
  ready,
  blockedReason,
  context,
  fingerprint,
}: {
  providerId: string
  ready: boolean
  blockedReason?: string
  context: Omit<ConnectionContext, 'online'>
  /** Changes whenever the key, model or address changes, so an old result never outlives what it tested. */
  fingerprint: string
}) {
  const [running, setRunning] = useState(false)
  // The result remembers what it tested. It is shown only while that is still what is saved, so a
  // new key, model or address can never render next to an old "Connected", not even for a frame.
  const [shown, setShown] = useState<{ view: ConnectionView; tested: string } | null>(null)
  const controller = useRef<AbortController | null>(null)
  const situation = `${providerId}|${ready}|${fingerprint}`
  const view = shown?.tested === situation ? shown.view : null

  useEffect(() => () => controller.current?.abort(), [])

  // A request still in flight for the old situation is no longer wanted.
  useEffect(() => {
    controller.current?.abort()
    setRunning(false)
  }, [situation])

  const run = async () => {
    controller.current?.abort()
    const mine = new AbortController()
    controller.current = mine
    setRunning(true)
    setShown(null)
    const tested = situation
    try {
      const result = await testProvider(providerId, mine.signal)
      if (mine.signal.aborted) return
      setShown({ view: describeConnection(result, { ...context, online: typeof navigator === 'undefined' ? true : navigator.onLine !== false }), tested })
    } catch {
      if (!mine.signal.aborted) {
        setShown({ view: { ok: false, title: 'The test could not run', body: 'Something unexpected happened. Try again.', hostAnswered: false, tips: [] }, tested })
      }
    } finally {
      if (controller.current === mine) setRunning(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" size="lg" className="self-start" disabled={!ready || running} onClick={() => void run()}>
        {running ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <Plug aria-hidden="true" />}
        {running ? 'Testing…' : 'Test connection'}
      </Button>
      {!ready && blockedReason ? <p className="text-sm text-muted-foreground">{blockedReason}</p> : null}
      <div aria-live="polite">
        {view ? (
          <div data-testid="connection-result" data-ok={view.ok} className={`flex flex-col gap-2 rounded-2xl p-[16px] ${view.ok ? 'bg-brand-soft' : 'bg-coral-soft'}`}>
            <p className="flex items-start gap-2 font-display text-lg leading-snug font-bold">
              {view.ok ? <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0" /> : <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />}
              {view.title}
            </p>
            <p className="text-base">{view.body}</p>
            {view.tips.length > 0 ? (
              <ul className="flex list-disc flex-col gap-1 pl-5 text-base text-foreground/80">
                {view.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            ) : null}
            {view.details ? (
              <details className="text-sm text-muted-foreground">
                <summary className="min-h-11 cursor-pointer py-2.5 select-none">Details</summary>
                <p className="pb-2">{view.details}</p>
              </details>
            ) : null}
            {view.verifyUrl ? (
              <a
                href={view.verifyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-full bg-primary px-[20px] py-2 font-medium text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
              >
                <ExternalLink aria-hidden="true" className="size-4" />
                Open verification page
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
