import { createStore } from '@/lib/createStore'
import { isStandalone } from '@/lib/displayMode'
import {
  ensurePersistentStorage,
  getPersisted,
  getStorageEstimate,
  readPersistRecord,
  requestPersistentStorage,
  type PersistRecord,
  type StorageEstimateInfo,
} from '@/lib/storage'
import { silentNotifier, type PwaNotifier } from './notifier'

export interface StorageState {
  supported: boolean
  persisted: boolean | null
  record: PersistRecord | null
  estimate: StorageEstimateInfo | null
  /** Why no request was made on this launch, if none was. */
  note: 'not-standalone' | 'already-requested' | 'unsupported' | null
  busy: boolean
}

export const storageStore = createStore<StorageState>({
  supported: typeof navigator !== 'undefined' && typeof navigator.storage?.persist === 'function',
  persisted: null,
  record: readPersistRecord(),
  estimate: null,
  note: null,
  busy: false,
})

export async function refreshStorageInfo(): Promise<void> {
  const [persisted, estimate] = await Promise.all([getPersisted(), getStorageEstimate()])
  storageStore.set({ persisted, estimate, record: readPersistRecord() })
}

/** Standalone launches: call persist() until storage is persistent, remember it, surface changes. */
export async function initStoragePersistence(notifier: PwaNotifier = silentNotifier): Promise<void> {
  const outcome = await ensurePersistentStorage({ standalone: isStandalone() })
  switch (outcome.kind) {
    case 'unsupported':
      storageStore.set({ supported: false, note: 'unsupported' })
      break
    case 'skipped-not-standalone':
      storageStore.set({ note: 'not-standalone' })
      break
    case 'already-requested':
      storageStore.set({ note: 'already-requested' })
      break
    case 'requested':
      storageStore.set({ note: null })
      // Toast the first request, and later ones only when the answer changed (no nagging).
      if (outcome.previous === null || outcome.previous.granted !== outcome.record.granted) {
        notifier.persistResult(outcome.record.granted)
      }
      break
  }
  await refreshStorageInfo()
}

/** Diagnostics button: explicit request, regardless of display mode. */
export async function requestPersistFromUi(): Promise<boolean | null> {
  storageStore.set({ busy: true })
  try {
    const outcome = await requestPersistentStorage()
    await refreshStorageInfo()
    return outcome.kind === 'requested' ? outcome.record.granted : null
  } finally {
    storageStore.set({ busy: false })
  }
}
