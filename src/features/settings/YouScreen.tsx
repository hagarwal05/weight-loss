import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronDown, FlaskConical, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button, buttonVariants } from '@/components/ui/button'
import { retryOpenDb, useDbStatus } from '@/db'
import { DiagnosticsCard } from '@/features/diagnostics/DiagnosticsCard'
import { AiSettingsCard } from '@/features/ai/AiSettingsCard'
import { useAppState } from '@/app/state/useAppState'
import { DISCLAIMERS } from '@/domain'
import { cn } from '@/lib/utils'
import { AvatarCard } from './AvatarCard'
import { BackupCard, BackupNudgeBanner, useBackup } from './BackupCard'
import { BmiCard } from './BmiCard'
import { BodyCard } from './BodyCard'
import { DangerZone } from './DangerZone'
import { GoalCard } from './GoalCard'
import { UnderweightPrompt } from './UnderweightPrompt'

/** A storage failure in plain words, with a way to retry. Shown instead of a blank or half-working tab. */
function StorageProblem() {
  const status = useDbStatus()
  if (status.status !== 'error' || !status.error) return null
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-2xl border bg-muted/60 p-4">
      <p className="text-base font-semibold">{status.error.message}</p>
      <div>
        <Button variant="outline" onClick={() => void retryOpenDb().catch(() => undefined)}>
          Try again
        </Button>
      </div>
    </div>
  )
}

function DiagnosticsDisclosure() {
  const [open, setOpen] = useState(false)
  return (
    <section aria-label="Diagnostics">
      <Button
        variant="outline"
        size="lg"
        aria-expanded={open}
        aria-controls="diagnostics-panel"
        onClick={() => setOpen(!open)}
        className="w-full justify-between"
      >
        <span className="flex items-center gap-2">
          <Wrench aria-hidden="true" />
          Diagnostics
        </span>
        <ChevronDown aria-hidden="true" className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </Button>
      {/* Mounted only while open: the card polls storage and the service worker, which is wasted work when hidden. */}
      {open ? (
        <div id="diagnostics-panel" className="mt-3 flex flex-col gap-3">
          <DiagnosticsCard />
          {/* The avatar puppet page is a tuning tool (REPORT section 8.2: dev-only), so it lives here, not in the Avatar card. */}
          <Link to="/lab" className={buttonVariants({ variant: 'outline', size: 'lg', className: 'w-full justify-start' })}>
            <FlaskConical aria-hidden="true" />
            Avatar lab
          </Link>
        </div>
      ) : null}
    </section>
  )
}

/** You (REPORT §8.1 item 5): avatar, goal, body, BMI, AI, backup, diagnostics, delete. */
export function YouScreen() {
  const app = useAppState()
  const backup = useBackup()
  const { profile } = app

  return (
    <div>
      <PageHeader title="You" subtitle="Settings and your avatar" />
      <div className="flex flex-col gap-4 px-4">
        <StorageProblem />
        {!app.ready ? (
          <p aria-busy="true" className="py-10 text-center text-muted-foreground">
            Loading…
          </p>
        ) : !profile ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-muted-foreground">Nothing here yet. Finish setting up to see your settings.</p>
        ) : (
          <>
            <BackupNudgeBanner busy={backup.busy} onBackUp={() => void backup.backUp()} />
            {app.params.underweight ? <UnderweightPrompt /> : null}
            <AvatarCard app={app} />
            <GoalCard app={app} />
            <BodyCard app={app} />
            {app.adult && app.avatar.settings.showBmi ? <BmiCard app={app} /> : null}
            <AiSettingsCard />
            <BackupCard busy={backup.busy} onBackUp={() => void backup.backUp()} />
            <DiagnosticsDisclosure />
            <DangerZone />
          </>
        )}

        <footer className="px-1 pb-2 text-center text-sm text-muted-foreground">
          <p>{DISCLAIMERS.wellness}</p>
          <p className="mt-2">
            Your data stays on this device.{' '}
            <a
              href={`${import.meta.env.BASE_URL}licenses.txt`}
              target="_blank"
              rel="noopener"
              className="font-medium text-foreground underline underline-offset-4"
            >
              Open-source licences
            </a>
          </p>
        </footer>
      </div>
    </div>
  )
}
