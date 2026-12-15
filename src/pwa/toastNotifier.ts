import { toast } from 'sonner'
import type { PwaNotifier } from './notifier'

const UPDATE_TOAST_ID = 'mirror-sw-update'
// Separate id: sonner deletes the toast whose action was tapped, so reusing the update toast's id
// would remove this notice the moment it appears.
const STUCK_TOAST_ID = 'mirror-sw-stuck'

export const toastNotifier: PwaNotifier = {
  updateAvailable(apply) {
    toast('Update available', {
      id: UPDATE_TOAST_ID,
      description: 'A new version of Mirror is ready.',
      duration: Number.POSITIVE_INFINITY,
      action: { label: 'Reload', onClick: () => apply() },
    })
  },
  updateStuck() {
    toast.dismiss(UPDATE_TOAST_ID)
    toast('Update downloaded', {
      id: STUCK_TOAST_ID,
      description: 'Close Mirror from the app switcher, then reopen it to finish updating.',
      duration: 15_000,
    })
  },
  updated(buildId) {
    toast.success('Mirror updated', {
      id: 'mirror-sw-updated',
      description: `Now running build ${buildId}.`,
      duration: 4_000,
    })
  },
  persistResult(granted) {
    if (granted) {
      toast.success('Storage is persistent', {
        id: 'mirror-persist',
        description: 'iOS will keep Mirror’s data under storage pressure.',
        duration: 4_000,
      })
    } else {
      toast('Persistent storage not granted', {
        id: 'mirror-persist',
        description: 'Data could be cleared under storage pressure. Back up regularly once logging starts.',
        duration: 8_000,
      })
    }
  },
}
