import { useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { importBackup, type ImportResult } from '@/db'
import { clearAllPending } from '@/features/ai/pending'
import { diaryStore } from '@/features/diary/diaryStore'
import { friendlyError } from '@/features/weight/friendlyError'

export interface RestoreBackup {
  /** Opens the system file picker. */
  choose(): void
  /** True while a restore is running. */
  restoring: boolean
  /** The hidden file input and the confirm dialog: render once, anywhere in the tree. */
  portals: ReactNode
}

/**
 * Pick a backup file, confirm that it REPLACES everything, then import it. Shared by You > Backup &
 * restore and the first onboarding step (a new phone starts there), so both say and do the same thing.
 */
export function useRestoreBackup({ onRestored }: { onRestored?(): void | Promise<void> } = {}): RestoreBackup {
  const fileInput = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<File | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [restoring, setRestoring] = useState(false)

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // so picking the same file again still fires
    if (!file) return
    setRestoreError(null)
    setPicked(file)
  }

  const close = () => {
    setPicked(null)
    setRestoreError(null)
  }

  const restore = async () => {
    if (!picked || restoring) return
    setRestoring(true)
    let result: ImportResult
    try {
      result = await importBackup(picked)
    } catch (err) {
      result = { ok: false, code: 'storage', message: friendlyError(err, 'The restore didn’t work. Your data wasn’t changed.') }
    }
    if (result.ok) {
      // A kept photo or estimate and the chosen Log day belong to the data that was just replaced.
      clearAllPending()
      diaryStore.set({ selected: null, tab: null })
      try {
        await onRestored?.()
      } catch {
        // The data is back; a follow-up that fails must not read as a failed restore.
      }
      setRestoring(false)
      setPicked(null)
      toast.success('Backup restored', { description: `${result.total.toLocaleString('en-US')} items brought back.` })
    } else {
      setRestoring(false)
      // Keep the dialog open with the typed message so the user can pick a different file.
      setRestoreError(result.message)
    }
  }

  const portals = (
    <>
      <input ref={fileInput} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label="Choose a backup file" onChange={onPick} data-testid="restore-input" />
      <Dialog
        open={picked !== null}
        onOpenChange={(open) => {
          if (!open && !restoring) close()
        }}
      >
        <DialogContent className="text-base" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold">Replace everything with this backup?</DialogTitle>
            <DialogDescription className="text-base">
              Restoring <span className="font-semibold">{picked?.name}</span> replaces all the data on this phone: weigh-ins, meals, goals and settings. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          {restoreError ? (
            <p role="alert" className="rounded-xl border bg-muted/60 p-3 text-base font-medium">
              {restoreError}
            </p>
          ) : null}
          <DialogFooter className="sm:flex-col">
            <Button size="lg" onClick={restore} disabled={restoring}>
              {restoring ? 'Restoring…' : restoreError ? 'Try again' : 'Replace my data'}
            </Button>
            <Button size="lg" variant="outline" disabled={restoring} onClick={close}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )

  return { choose: () => fileInput.current?.click(), restoring, portals }
}
