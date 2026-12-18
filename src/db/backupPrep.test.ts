import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareBackup } from './backupPrep'
import { weightRepo } from './weightRepo'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import type { MirrorDB } from './schema'

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  await disposeDb(db)
})

const settled = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms))
const blobOf = (text: string) => new Blob([text], { type: 'application/json' })

describe('prepareBackup', () => {
  it('has the file ready before anyone taps', async () => {
    const build = vi.fn(async () => blobOf('v1'))
    const prepared = prepareBackup({ build, settleMs: 10 })
    expect(prepared.current()).toBeNull() // still building
    await vi.waitFor(() => expect(prepared.current()).not.toBeNull())
    expect(build).toHaveBeenCalledTimes(1)
    prepared.dispose()
  })

  it('drops the file the moment data changes, and never serves the stale one while rebuilding', async () => {
    let version = 0
    const build = vi.fn(async () => blobOf(`v${++version}`))
    const prepared = prepareBackup({ build, settleMs: 40 })
    await vi.waitFor(() => expect(prepared.current()).not.toBeNull())
    expect(await prepared.current()!.text()).toBe('v1')

    await weightRepo.upsert({ date: '2026-12-10', kg: 80, note: null })
    expect(prepared.current()).toBeNull()

    await vi.waitFor(() => expect(prepared.current()).not.toBeNull())
    expect(await prepared.current()!.text()).toBe('v2')
    prepared.dispose()
  })

  it('rebuilds once after a burst of writes, not once per write', async () => {
    const build = vi.fn(async () => blobOf('x'))
    const prepared = prepareBackup({ build, settleMs: 60 })
    await vi.waitFor(() => expect(prepared.current()).not.toBeNull())
    build.mockClear()
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) await weightRepo.upsert({ date: day, kg: 80, note: null })
    await vi.waitFor(() => expect(prepared.current()).not.toBeNull())
    expect(build).toHaveBeenCalledTimes(1)
    prepared.dispose()
  })

  it('a build that finishes after a write landed is discarded, not offered', async () => {
    let release: (blob: Blob) => void = () => undefined
    const slow = new Promise<Blob>((resolve) => (release = resolve))
    const build = vi.fn().mockReturnValueOnce(slow).mockResolvedValue(blobOf('fresh'))
    const prepared = prepareBackup({ build, settleMs: 10 })
    await weightRepo.upsert({ date: '2026-12-10', kg: 80, note: null }) // while the first build is running
    release(blobOf('stale'))
    await vi.waitFor(() => expect(prepared.current()).not.toBeNull())
    expect(await prepared.current()!.text()).toBe('fresh')
    prepared.dispose()
  })

  it('a failed build is not fatal: there is just no ready file, so the tap builds one', async () => {
    const prepared = prepareBackup({ build: () => Promise.reject(new Error('quota')), settleMs: 10 })
    await settled()
    expect(prepared.current()).toBeNull()
    prepared.dispose()
  })

  it('stops listening after dispose', async () => {
    const build = vi.fn(async () => blobOf('x'))
    const prepared = prepareBackup({ build, settleMs: 10 })
    await vi.waitFor(() => expect(prepared.current()).not.toBeNull())
    prepared.dispose()
    build.mockClear()
    await weightRepo.upsert({ date: '2026-12-10', kg: 80, note: null })
    await settled()
    expect(build).not.toHaveBeenCalled()
    expect(prepared.current()).toBeNull()
  })
})
