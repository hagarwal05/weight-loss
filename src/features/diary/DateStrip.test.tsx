import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MirrorDB } from '@/db'
import { addDaysKey } from '@/domain'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { stripRange } from './DateStrip'
import { selectDiaryDay } from './diaryStore'
import { renderApp, resetUi, today } from './testHelpers'

describe('stripRange', () => {
  it('is the last four weeks while the selected day is recent', () => {
    expect(stripRange('2026-12-17', '2026-12-17')).toEqual({ start: '2026-11-20', end: '2026-12-17' })
    expect(stripRange('2026-12-17', '2026-11-20')).toEqual({ start: '2026-11-20', end: '2026-12-17' })
  })

  it('moves to a fixed four-week page for an older day, never more than 28 days wide', () => {
    const page = stripRange('2026-12-17', '2026-10-01')
    expect(page.start <= '2026-10-01' && '2026-10-01' <= page.end).toBe(true)
    const days = (new Date(`${page.end}T12:00:00`).getTime() - new Date(`${page.start}T12:00:00`).getTime()) / 86_400_000 + 1
    expect(days).toBe(28)
    // Three years back is still one page, not a thousand buttons.
    const far = stripRange('2026-12-17', '2023-12-17')
    expect(far.start <= '2023-12-17' && '2023-12-17' <= far.end).toBe(true)
  })

  it('stays put while you tap around inside the page', () => {
    const a = stripRange('2026-12-17', '2026-10-01')
    const b = stripRange('2026-12-17', addDaysKey('2026-10-01', 3))
    expect(b).toEqual(a)
  })
})

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  resetUi()
  await disposeDb(db)
})

describe('Log: date strip far in the past', () => {
  it('draws one page around a day opened from the calendar and offers a way back to today', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    await screen.findByText('Nothing logged yet today')
    act(() => selectDiaryDay(addDaysKey(today(), -1095), today()))
    const strip = await screen.findByRole('group', { name: 'Pick a day' })
    await waitFor(() => expect(within(strip).getAllByRole('button').length).toBeLessThanOrEqual(29)) // 28 days + Back to today
    expect(within(strip).getAllByRole('button').length).toBeGreaterThan(20)
    await user.click(within(strip).getByRole('button', { name: 'Back to today' }))
    await screen.findByText('Nothing logged yet today')
    expect(screen.queryByRole('button', { name: 'Back to today' })).toBeNull()
  })
})
