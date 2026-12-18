import { useCallback, useEffect, useRef, useState } from 'react'
import { DatabaseBackup, Download, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import {
  SETTING_KEYS,
  backupFilename,
  getSetting,
  exportBackup,
  markBackedUp,
  prepareBackup,
  shareOrDownload,
  useBackupNudge,
  useLiveState,
  type BackupNudge,
  type PreparedBackup,
} from '@/db'
import { friendlyError } from '@/features/weight/friendlyError'
import { useRestoreBackup } from './RestoreBackup'
import { SettingsCard } from './SettingsCard'

const DAY_MS = 86_400_000

// A schema, not a plain `null` fallback: useSetting's shape guard compares the stored value's type with
// the fallback's, so `useSetting(key, null)` would discard every stored timestamp.
const lastBackupAtSchema = z.number().finite().nonnegative().nullable().catch(null)

/** undefined while the first read is in flight, so the card never says "no backup yet" before it knows. */
function useLastBackupAt(): number | null | undefined {
  const state = useLiveState<number | null>(async () => (await getSetting(SETTING_KEYS.lastBackupAt, lastBackupAtSchema)) ?? null, [], null)
  return state.loading ? undefined : state.data
}

export function lastBackupText(lastBackupAt: number | null, now: number): string {
  if (lastBackupAt === null) return 'You haven’t backed up yet.'
  const days = Math.max(0, Math.floor((now - lastBackupAt) / DAY_MS))
  if (days === 0) return 'Last backup: today.'
  return `Last backup: ${days} day${days === 1 ? '' : 's'} ago.`
}

export function nudgeText(nudge: BackupNudge): string | null {
  if (!nudge.due) return null
  if (nudge.reason === 'never') return 'You have a few entries now. A backup keeps them safe if this phone is lost or reset.'
  if (nudge.reason === 'entries') return 'You’ve added a lot since your last backup. It takes a few seconds.'
  return `It’s been ${nudge.daysSince ?? 7} days since your last backup.`
}

/**
 * Hand the backup to the share sheet or a download, then record it. A file built ahead of the tap goes
 * straight to share() with no await in between, which keeps iOS's short user-activation window open; only
 * without one is the file built now (a slow export can outlast the tap and push the backup onto a download).
 * 'unsaved' means a fallback download that nobody can vouch for: the reminder is left alone until the user says it saved.
 */
export async function runBackup(ready?: Blob | null): Promise<'saved' | 'cancelled' | 'unsaved'> {
  const blob = ready ?? (await exportBackup())
  const result = await shareOrDownload(blob, backupFilename())
  // Closing the share sheet is not a backup: don't reset the reminder for a file that was never saved.
  if (result.unconfirmed) return 'unsaved'
  if (!result.completed) return 'cancelled'
  await markBackedUp()
  return 'saved'
}

/** One backup action shared by the banner and the card, so a tap on either runs it and both disable together. */
export function useBackup(): { busy: boolean; backUp(): Promise<void> } {
  const [busy, setBusy] = useState(false)
  const prepared = useRef<PreparedBackup | null>(null)
  useEffect(() => {
    const kept = prepareBackup()
    prepared.current = kept
    return () => {
      kept.dispose()
      prepared.current = null
    }
  }, [])
  const backUp = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const outcome = await runBackup(prepared.current?.current())
      if (outcome === 'saved') toast.success('Backup saved', { description: 'Keep that file somewhere safe, like iCloud Drive.' })
      else if (outcome === 'unsaved') {
        // The share sheet was refused, so the file went out as a download. Only the user can see whether it reached Files.
        toast('The backup was downloaded', {
          description: 'Look for it in Files or Downloads. Tap the button once you can see it and the reminder resets.',
          duration: Infinity,
          action: { label: 'I can see it', onClick: () => void markBackedUp() },
          cancel: { label: 'Not yet', onClick: () => undefined },
        })
      }
    } catch (err) {
      toast.error(friendlyError(err, 'The backup didn’t work. Please try again.'))
    } finally {
      setBusy(false)
    }
  }, [busy])
  return { busy, backUp }
}

/** The small banner shown at the top of You when a backup is due. Hidden otherwise. */
export function BackupNudgeBanner({ onBackUp, busy }: { onBackUp(): void; busy: boolean }) {
  const nudge = useBackupNudge()
  const text = nudgeText(nudge)
  if (!text) return null
  return (
    <div role="status" data-testid="backup-nudge" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-coral-soft px-4 py-3">
      <DatabaseBackup aria-hidden="true" className="size-5 shrink-0 text-coral-ink" />
      <p className="min-w-0 flex-1 text-base">{text}</p>
      <Button size="sm" variant="outline" className="min-h-11" onClick={onBackUp} disabled={busy}>
        Back up now
      </Button>
    </div>
  )
}

/** Backup & restore (REPORT §17.4 D2). Restore REPLACES everything, so it sits behind a confirm. */
export function BackupCard({ busy, onBackUp }: { busy: boolean; onBackUp(): void }) {
  const lastBackupAt = useLastBackupAt()
  const restore = useRestoreBackup()

  return (
    <SettingsCard
      id="backup"
      icon={DatabaseBackup}
      title="Backup & restore"
      description="Your data lives only on this phone. A backup is a small file you keep in Files or iCloud Drive."
    >
      <p className="text-base font-medium" data-testid="last-backup">
        {lastBackupAt === undefined ? '\u00a0' : lastBackupText(lastBackupAt, Date.now())}
      </p>
      <div className="flex flex-col gap-2">
        <Button size="lg" className="w-full" onClick={onBackUp} disabled={busy}>
          <Download aria-hidden="true" />
          Back up to Files
        </Button>
        <Button size="lg" variant="outline" className="w-full" onClick={restore.choose} disabled={busy || restore.restoring}>
          <Upload aria-hidden="true" />
          Restore from a file
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        iOS doesn&apos;t promise to keep web-app data in an iCloud backup of your phone, so don&apos;t rely on that. A backup file is the safe way. Your AI key is never included in it.
      </p>
      {restore.portals}
    </SettingsCard>
  )
}
