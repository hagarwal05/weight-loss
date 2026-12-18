import 'fake-indexeddb/auto'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MirrorDB } from '@/db'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { useLoggedDays } from './loggedDays'

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(() => disposeDb(db))

const NOW = Date.now()
const weight = (date: string) => ({ userId: 'local', date, kg: 80, tz: 'UTC', source: 'manual' as const, note: null, createdAt: NOW, updatedAt: NOW })

describe('useLoggedDays', () => {
  it('is null until the first read lands, then the set of logged days', async () => {
    await db.weights.bulkPut([weight('2026-12-16'), weight('2026-12-17')])
    const { result } = renderHook(() => useLoggedDays('2026-12-17'))
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current).not.toBeNull())
    expect([...result.current!].sort()).toEqual(['2026-12-16', '2026-12-17'])
  })

  it('keeps the previous set while a new day loads, so a midnight rollover never flashes "Start a streak"', async () => {
    await db.weights.bulkPut([weight('2026-12-16'), weight('2026-12-17')])
    const { result, rerender } = renderHook(({ today }) => useLoggedDays(today), { initialProps: { today: '2026-12-17' } })
    await waitFor(() => expect(result.current).not.toBeNull())
    rerender({ today: '2026-12-18' })
    // Straight after the day changes the new read has not landed: the old set is held, not null and not empty.
    expect(result.current).not.toBeNull()
    expect([...result.current!].sort()).toEqual(['2026-12-16', '2026-12-17'])
    await waitFor(() => expect([...result.current!].sort()).toEqual(['2026-12-16', '2026-12-17']))
  })

  it('picks up a new log live', async () => {
    const { result } = renderHook(() => useLoggedDays('2026-12-17'))
    await waitFor(() => expect(result.current).not.toBeNull())
    expect(result.current!.size).toBe(0)
    await act(async () => {
      await db.weights.put(weight('2026-12-17'))
    })
    await waitFor(() => expect([...result.current!]).toEqual(['2026-12-17']))
  })
})
