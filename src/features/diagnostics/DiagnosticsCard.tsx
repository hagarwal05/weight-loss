import { useEffect, useId, useState, type ChangeEvent, type ReactNode } from 'react'
import { Camera, HardDrive, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { useStore } from '@/lib/createStore'
import { sniffImageFile, type SniffedFormat } from '@/lib/imageSniff'
import { formatBytes } from '@/lib/storage'
import { useDisplayMode } from '@/lib/useMedia'
import { cn } from '@/lib/utils'
import { refreshStorageInfo, requestPersistFromUi, storageStore } from '@/pwa/storageState'
import { checkForUpdate, pwaStore, type CheckResult } from '@/pwa/updates'

const CHECK_LABELS: Record<CheckResult, string> = {
  'up-to-date': 'Up to date',
  'update-ready': 'Update ready',
  installing: 'Downloading update…',
  'newer-deployed': 'Newer build deployed, not fetched yet',
  stuck: 'Waiting for a relaunch',
  offline: 'Offline',
  throttled: 'Checked moments ago',
  unavailable: 'No service worker',
  error: 'Check failed',
}

/**
 * Label left, value right; when both don't fit on one line (large text, long values) the value
 * wraps onto its own line, right-aligned, instead of being squeezed to one word per line.
 */
function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2">
      <dt className="min-w-0 text-muted-foreground">{label}</dt>
      <dd className="metric ml-auto min-w-0 text-right font-medium [overflow-wrap:anywhere]" data-testid={testId}>
        {children}
      </dd>
    </div>
  )
}

function Section({ icon: Icon, title, children }: { icon: typeof Camera; title: string; children: ReactNode }) {
  return (
    <section className="border-t pt-3 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-2 text-sm font-bold tracking-wide text-muted-foreground uppercase">
        <Icon aria-hidden="true" className="size-4" />
        {title}
      </h3>
      {children}
    </section>
  )
}

function yesNo(value: boolean | null): string {
  if (value === null) return 'unknown'
  return value ? 'yes' : 'no'
}

interface PickedFile {
  name: string
  type: string
  size: number
  sniffed: SniffedFormat
}

/**
 * Diagnostics for the M0/M1 real-iPhone checks (REPORT §11 M1, §17.4 D6): build, display-mode,
 * persistence, storage estimate, service-worker state and a `<input capture>` camera test.
 * Nothing here is uploaded or stored.
 */
export function DiagnosticsCard() {
  const displayMode = useDisplayMode()
  const storage = useStore(storageStore)
  const pwa = useStore(pwaStore)
  const [persistMessage, setPersistMessage] = useState<string | null>(null)
  const [picked, setPicked] = useState<PickedFile | null>(null)
  const cameraId = useId()

  useEffect(() => {
    void refreshStorageInfo()
  }, [])

  const onRequestPersist = async () => {
    setPersistMessage(null)
    const granted = await requestPersistFromUi()
    setPersistMessage(granted === null ? 'Not supported here.' : granted ? 'Granted.' : 'Denied. Install to the Home Screen first.')
  }

  const onPick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // allow picking the same photo again; the File is not kept
    if (!file) return
    setPicked({ name: file.name, type: file.type || '(empty)', size: file.size, sniffed: await sniffImageFile(file) })
  }

  const usage = storage.estimate?.usage ?? null
  const quota = storage.estimate?.quota ?? null
  const swState = pwa.status === 'dev' ? 'disabled in dev' : pwa.status

  return (
    <Card role="region" aria-labelledby="diagnostics-title" data-built-at={__BUILD_TIME__}>
      <CardHeader>
        <h2 id="diagnostics-title" className="font-heading text-lg leading-snug font-bold">
          Diagnostics
        </h2>
        <CardDescription className="text-base">For checking Mirror on a real iPhone. Nothing here is uploaded or saved.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Section icon={Smartphone} title="App">
          <dl>
            <Row label="Version" testId="diag-version">
              {__APP_VERSION__}
            </Row>
            <Row label="Build" testId="diag-build">
              {__BUILD_ID__}
            </Row>
            <Row label="Built">{new Date(__BUILD_TIME__).toLocaleString()}</Row>
            <Row label="Display mode" testId="diag-display-mode">
              {displayMode}
            </Row>
          </dl>
          {displayMode === 'browser' ? (
            <p className="mt-1 rounded-2xl bg-coral-soft px-3 py-2 text-sm">
              Running in a browser tab. Install with Share, then Add to Home Screen, and open Mirror from its icon: storage in a Safari tab doesn’t carry over.
            </p>
          ) : null}
        </Section>

        <Section icon={ShieldCheck} title="Storage">
          <dl>
            <Row label="Persistent" testId="diag-persisted">
              {storage.supported ? yesNo(storage.persisted) : 'not supported'}
            </Row>
            <Row label="First request">
              {storage.record ? `${storage.record.granted ? 'granted' : 'denied'} · ${new Date(storage.record.requestedAt).toLocaleDateString()}` : 'not yet'}
            </Row>
            <Row label="Used / quota" testId="diag-estimate">
              {storage.estimate ? `${formatBytes(usage)} of ${formatBytes(quota)}` : 'unknown'}
            </Row>
          </dl>
          <Button variant="outline" className="mt-2 w-full" disabled={storage.busy || !storage.supported} onClick={() => void onRequestPersist()}>
            <HardDrive aria-hidden="true" />
            Request persistent storage
          </Button>
          {persistMessage ? (
            <p role="status" className="mt-2 text-sm text-muted-foreground">
              {persistMessage}
            </p>
          ) : null}
        </Section>

        <Section icon={RefreshCw} title="Service worker">
          <dl>
            <Row label="Registration" testId="diag-sw-status">
              {swState}
            </Row>
            <Row label="Controlling this page" testId="diag-sw-controlled">
              {yesNo(pwa.controlled)}
            </Row>
            <Row label="Update waiting" testId="diag-sw-waiting">
              {pwa.waiting ? 'yes' : 'no'}
              {pwa.installing ? ' (installing…)' : ''}
            </Row>
            <Row label="Deployed build">{pwa.deployed ? pwa.deployed.buildId : 'not checked'}</Row>
            <Row label="Last check">{pwa.lastCheckAt ? new Date(pwa.lastCheckAt).toLocaleTimeString() : 'not yet'}</Row>
            {pwa.lastCheckResult ? (
              <Row label="Result" testId="diag-sw-check-result">
                {CHECK_LABELS[pwa.lastCheckResult]}
              </Row>
            ) : null}
            {pwa.spuriousWaitingIgnored > 0 ? <Row label="iOS loop guard">ignored {pwa.spuriousWaitingIgnored}×</Row> : null}
          </dl>
          {pwa.stuck ? (
            <p className="mt-1 rounded-2xl bg-coral-soft px-3 py-2 text-sm">
              iOS kept the old version running. Close Mirror in the app switcher and reopen it.
            </p>
          ) : null}
          <Button
            variant="outline"
            className="mt-2 w-full"
            disabled={pwa.checking || pwa.status !== 'registered'}
            onClick={() => void checkForUpdate({ force: true, source: 'manual' })}
          >
            <RefreshCw aria-hidden="true" className={cn(pwa.checking && 'animate-spin')} />
            Check for update
          </Button>
        </Section>

        <Section icon={Camera} title="Camera test">
          <p className="mt-1 text-sm text-muted-foreground">
            Opens the iPhone camera (or photo library) and reports what Safari hands over.
          </p>
          <label
            htmlFor={cameraId}
            className="mt-2 flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border bg-card px-5 py-2 text-center font-medium outline-none select-none has-focus-visible:ring-3 has-focus-visible:ring-ring/60 active:bg-muted dark:bg-input/30"
          >
            <Camera aria-hidden="true" className="size-5 shrink-0" />
            Take a test photo
            <input
              id={cameraId}
              data-testid="camera-input"
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(event) => void onPick(event)}
            />
          </label>
          {picked ? (
            <dl className="mt-2" aria-live="polite" data-testid="camera-result">
              <Row label="Name">{picked.name}</Row>
              <Row label="Type">{picked.type}</Row>
              <Row label="Size">{formatBytes(picked.size)}</Row>
              <Row label="Magic bytes">{picked.sniffed}</Row>
            </dl>
          ) : null}
        </Section>
      </CardContent>
    </Card>
  )
}
