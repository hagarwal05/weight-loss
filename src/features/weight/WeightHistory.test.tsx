import 'fake-indexeddb/auto'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sheetStore, closeSheet } from '@/app/sheets'
import { weightRepo, type MirrorDB } from '@/db'
import { cleanupApp, renderApp, seedWeights, testToday } from '@/features/settings/testApp'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { WeightHistory } from './WeightHistory'

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  cleanupApp()
  act(() => closeSheet())
  await disposeDb(db)
})

describe('WeightHistory', () => {
  it('has a warm empty state with no weigh-ins', async () => {
    render(<WeightHistory />)
    expect(await screen.findByText('No weigh-ins yet')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Weigh-in history' })).toBeNull()
  })

  it('lists newest first with the raw reading beside the trend', async () => {
    await seedWeights([82, 81.4, 81.9])
    render(<WeightHistory />)
    const list = await screen.findByRole('list', { name: 'Weigh-in history' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('81.9 kg') // today first
    expect(rows[0]).toHaveTextContent(/trend 8\d\.\d kg/)
    expect(rows[2]).toHaveTextContent('82.0 kg')
  })

  it('shows weights in the profile units', async () => {
    await db.profiles.update('local', { unitsPref: 'imperial' })
    await seedWeights([80])
    render(<WeightHistory />)
    expect(await screen.findByText('176.4 lb')).toBeInTheDocument()
  })

  it('pages older entries behind a button', async () => {
    await seedWeights(Array.from({ length: 12 }, (_, i) => 90 - i * 0.1))
    render(<WeightHistory />)
    const list = await screen.findByRole('list', { name: 'Weigh-in history' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(8)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show older (4 more)' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(12)
    expect(screen.queryByRole('button', { name: /Show older/ })).toBeNull()
  })

  it('tap a row, then Edit opens the weigh-in sheet on that day', async () => {
    const dates = await seedWeights([82, 81.5, 81.9])
    render(<WeightHistory />)
    const u = userEvent.setup()
    const list = await screen.findByRole('list', { name: 'Weigh-in history' })
    await u.click(within(list).getAllByRole('button')[1]!) // the middle (yesterday) row
    await u.click(screen.getByRole('button', { name: 'Edit' }))
    expect(sheetStore.get().current).toEqual({ kind: 'weigh-in', date: dates[1] })
  })

  it('Delete removes the row and Undo brings it back, note and all', async () => {
    const [d0] = await seedWeights([82, 81.5])
    await weightRepo.upsert({ date: d0!, kg: 82, note: 'scale in the bathroom' })
    await renderApp('/you')
    render(<WeightHistory />)
    const u = userEvent.setup()
    const list = await screen.findByRole('list', { name: 'Weigh-in history' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    await u.click(within(list).getAllByRole('button')[1]!) // the older row
    await u.click(screen.getByRole('button', { name: /^Delete weigh-in from/ }))
    await waitFor(async () => expect(await weightRepo.getByDay(d0!)).toBeUndefined())
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1))

    await u.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect(await weightRepo.getByDay(d0!)).toMatchObject({ kg: 82, note: 'scale in the bathroom' }))
    expect(await weightRepo.getByDay(testToday())).toMatchObject({ kg: 81.5 })
  })
})
