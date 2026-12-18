import { useId, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { wipeAllData } from '@/db'
import { clearAllPending } from '@/features/ai/pending'
import { removeAllKeys } from '@/features/ai/runtime'
import { diaryStore } from '@/features/diary/diaryStore'
import { friendlyError } from '@/features/weight/friendlyError'
import { TextInput } from './fields'
import { SettingsCard } from './SettingsCard'

export const WIPE_WORD = 'DELETE'

/** Everything the app keeps outside IndexedDB that belongs to one person's session. */
function clearLocalFlags(): void {
  try {
    sessionStorage.removeItem('mirror:install-gate-skipped')
    localStorage.removeItem('mirror:storage-persist:v1')
  } catch {
    // Storage disabled: there is nothing of ours to clear.
  }
}

/**
 * "Delete all my data" behind a typed word. wipeAllData empties every table (the AI key too); the
 * onboarding gate then appears by itself, because the profile row it waits for is gone.
 */
export function DangerZone() {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()
  const ready = typed.trim().toUpperCase() === WIPE_WORD

  const close = () => {
    if (busy) return
    setOpen(false)
    setTyped('')
    setError(null)
  }

  const wipe = async () => {
    if (!ready || busy) return
    setBusy(true)
    setError(null)
    try {
      await wipeAllData()
      // The table is already empty, but the key vault keeps its wrapping key in memory: without this reset a key
      // pasted after starting again would be encrypted with the deleted one and be unreadable at the next launch.
      await removeAllKeys().catch(() => undefined)
      clearLocalFlags()
      // In-memory leftovers of the last person: a pending meal photo and estimate, the day the Log tab was on.
      clearAllPending()
      diaryStore.set({ selected: null, tab: null })
      setOpen(false)
      setTyped('')
      toast('All your data was deleted', { description: 'You can start again, or restore a backup from the new start screen.' })
    } catch (err) {
      setError(friendlyError(err, 'Couldn’t delete your data. Nothing was changed.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsCard id="danger" icon={Trash2} title="Delete my data" description="Removes everything stored on this phone: weigh-ins, meals, goals, settings and your AI key.">
      <div>
        <Button variant="destructive" size="lg" onClick={() => setOpen(true)}>
          Delete all my data
        </Button>
      </div>
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent className="text-base" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold">Delete everything?</DialogTitle>
            <DialogDescription className="text-base">
              This can&apos;t be undone. If you might want your data again, back it up first. Type <span className="font-bold">{WIPE_WORD}</span> to confirm.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-base font-medium">
              Type {WIPE_WORD}
            </label>
            <TextInput id={inputId} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} value={typed} onChange={(event) => setTyped(event.target.value)} />
          </div>
          {error ? (
            <p role="alert" className="rounded-xl border bg-muted/60 p-3 text-base font-medium">
              {error}
            </p>
          ) : null}
          <DialogFooter className="sm:flex-col">
            <Button variant="destructive" size="lg" onClick={wipe} disabled={!ready || busy}>
              {busy ? 'Deleting…' : 'Delete everything'}
            </Button>
            <Button variant="outline" size="lg" onClick={close} disabled={busy}>
              Keep my data
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsCard>
  )
}
