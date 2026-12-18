import Dexie from 'dexie'
import { exportBackup } from './backup'

export interface PreparedBackup {
  /** The up-to-date file, or null while it is (re)building or after a change: never a stale one. */
  current(): Blob | null
  dispose(): void
}

/**
 * Builds the backup file ahead of the tap. iOS lets navigator.share run only shortly after a tap, and
 * serialising every table (thumbnails as base64) can outlast that, which pushes the backup onto the
 * unreliable download path. Any write to any table drops the file at once and rebuilds it once the
 * writes settle.
 */
export function prepareBackup(options: { build?: () => Promise<Blob>; settleMs?: number } = {}): PreparedBackup {
  const build = options.build ?? (() => exportBackup())
  const settleMs = options.settleMs ?? 400
  let blob: Blob | null = null
  let generation = 0
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const run = () => {
    timer = undefined
    const mine = generation
    build().then(
      (built) => {
        // A write landed while this was building: the file is already out of date.
        if (!disposed && mine === generation) blob = built
      },
      () => {
        // Not fatal: the tap falls back to building the file then.
      },
    )
  }
  const onMutated = () => {
    generation += 1
    blob = null
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(run, settleMs)
  }

  Dexie.on.storagemutated.subscribe(onMutated)
  run()
  return {
    current: () => blob,
    dispose() {
      disposed = true
      blob = null
      if (timer !== undefined) clearTimeout(timer)
      Dexie.on.storagemutated.unsubscribe(onMutated)
    },
  }
}
