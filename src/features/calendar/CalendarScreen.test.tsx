import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MirrorDB } from '@/db'
import { addDaysKey } from '@/domain'
import { AI_ESTIMATE, item, ramp, renderApp, resetUi, seedGoal, seedMeal, seedWeights, today } from '@/features/diary/testHelpers'
import { disposeDb, useOnboardedAppDb } from '@/test/db'

// Chart.js needs a real canvas; jsdom has none. The lazy boundary is what is under test here.
vi.mock('./TrendChartCanvas', () => ({
  default: (props: { points: unknown[]; goalKg: number | null; units: string; summary: string }) => (
    <div role="img" aria-label={props.summary} data-testid="chart" data-points={props.points.length} data-goal={String(props.goalKg)} data-units={props.units} />
  ),
}))

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  resetUi()
  await disposeDb(db)
})

describe('Calendar: month grid', () => {
  it('lays out the month Sunday-first, blank outside it, with today outlined and future days dimmed', async () => {
    await renderApp('/calendar')
    const grid = await screen.findByRole('table')
    const headers = within(grid).getAllByRole('columnheader').map((h) => h.querySelector('abbr')?.getAttribute('title'))
    expect(headers).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'])

    const [y, m] = today().split('-').map(Number) as [number, number]
    const inMonth = within(grid).getAllByRole('button')
    expect(inMonth).toHaveLength(new Date(y, m, 0).getDate())
    const todayCell = within(grid).getAllByRole('button').filter((b) => b.getAttribute('aria-current') === 'date')
    expect(todayCell).toHaveLength(1)
    expect(todayCell[0]).toHaveAccessibleName(/, today/)
    // Leading/trailing days of other months are empty cells, not buttons.
    const cells = within(grid).getAllByRole('cell')
    expect(cells.length % 7).toBe(0)
    expect(cells.filter((c) => c.querySelector('button') === null).length).toBe(cells.length - inMonth.length)
  })

  it('marks weigh-ins with a dot and shows each day\'s eaten calories as a ring, without good/bad wording', async () => {
    const t = today()
    const [, , d] = t.split('-').map(Number) as [number, number, number]
    await seedWeights(db, [80.4], 0)
    await seedMeal(db, t, 'lunch', [item('Soup', 700)])
    await renderApp('/calendar')
    const todayButton = await screen.findByRole('button', { name: new RegExp(`${d}, today`) })
    await waitFor(() => expect(todayButton).toHaveAccessibleName(/700 calories.*weighed in at 80\.4 kg/))
    expect(todayButton.querySelector('svg')).not.toBeNull() // the ring
    expect(todayButton.querySelector('span.bg-foreground\\/70')).not.toBeNull() // the weigh-in dot
    expect(todayButton).not.toHaveAccessibleName(/over|under|good|bad/i)
    // A day with nothing is plain: no ring, no dot.
    const previous = new Date(`${addDaysKey(t, -1)}T12:00:00`).getDate()
    if (previous < d) {
      const plain = screen.getByRole('button', { name: new RegExp(`${previous}, nothing logged$`) })
      expect(plain.querySelector('svg')).toBeNull()
      expect(plain.querySelector('span.bg-foreground\\/70')).toBeNull()
    }
  })

  it('navigates months with buttons, re-fetches that month, and stops at the current month', async () => {
    const t = today()
    const lastMonthDay = addDaysKey(`${t.slice(0, 8)}01`, -1) // last day of the previous month
    await seedMeal(db, lastMonthDay, 'dinner', [item('Pizza', 900)])
    const user = userEvent.setup()
    await renderApp('/calendar')
    const next = await screen.findByRole('button', { name: 'Next month' })
    expect(next).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    const dayNumber = Number(lastMonthDay.slice(8))
    const cell = await screen.findByRole('button', { name: new RegExp(`\\w+, \\w+ ${dayNumber}, 900 calories`) })
    expect(cell).toBeVisible()
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()
  })

  it('opens the day sheet for the tapped day', async () => {
    await seedMeal(db, today(), 'breakfast', [item('Porridge', 320)])
    const user = userEvent.setup()
    await renderApp('/calendar')
    const [, , d] = today().split('-').map(Number) as [number, number, number]
    await user.click(await screen.findByRole('button', { name: new RegExp(`${d}, today`) }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Today' })).toBeVisible()
    expect(await within(dialog).findByText('Porridge')).toBeVisible()
  })
})

describe('Calendar: day sheet', () => {
  it('shows that day\'s meals with estimate badges and ranges, the weigh-in and its trend, read-only', async () => {
    const day = addDaysKey(today(), -3)
    await seedWeights(db, ramp(84, 83, 14), 0)
    await seedMeal(db, day, 'breakfast', [item('Oats', 300, 80)])
    await seedMeal(db, day, 'dinner', [item('Fish pie', 600, 300, { estimate: AI_ESTIMATE })])
    const user = userEvent.setup()
    await renderApp('/calendar')
    const dayNumber = Number(day.slice(8))
    const prev = Number(today().slice(8)) <= 3
    if (prev) await user.click(await screen.findByRole('button', { name: 'Previous month' }))
    await user.click(await screen.findByRole('button', { name: new RegExp(`\\w+, \\w+ ${dayNumber},`) }))

    const dialog = await screen.findByRole('dialog')
    // A past day is titled by its date ("Mon, Dec 14"), with the long form underneath.
    expect(within(dialog).getByRole('heading', { name: /^\w{3}, \w{3} \d+$/ })).toBeVisible()
    const breakfast = await within(dialog).findByRole('list', { name: 'Breakfast' })
    expect(within(breakfast).getByText('Oats')).toBeVisible()
    const dinner = within(dialog).getByRole('list', { name: 'Dinner' })
    expect(within(dinner).getByText('Fish pie')).toBeVisible()
    expect(within(dinner).getByText('Estimate')).toBeVisible()
    expect(within(dinner).getByText('estimated range 480 to 720 calories', { exact: false })).toBeInTheDocument()
    expect(within(dialog).getByText('900 kcal')).toBeVisible()
    // Weight: a raw weigh-in and the smoothed trend side by side.
    const weight = within(dialog).getByRole('region', { name: 'Weight' })
    expect(within(weight).getByText('Weigh-in')).toBeVisible()
    expect(within(weight).getByText('Trend')).toBeVisible()
    expect(within(weight).getAllByText(/kg$/)).toHaveLength(2)
    // Read-only: no edit/delete controls in the day sheet.
    expect(within(dialog).queryByRole('button', { name: /edit|delete|remove/i })).toBeNull()
  })

  it('says so when a day has no food and no weigh-in', async () => {
    const user = userEvent.setup()
    await renderApp('/calendar')
    const [, , d] = today().split('-').map(Number) as [number, number, number]
    await user.click(await screen.findByRole('button', { name: new RegExp(`${d}, today`) }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Nothing logged this day.')).toBeVisible()
    expect(within(dialog).getByText('No weigh-in this day.')).toBeVisible()
  })

  it('"Open in Log" shows that day in the Log tab, and "Weigh in for this day" opens the weigh-in sheet for it', async () => {
    const day = addDaysKey(today(), -2)
    await seedMeal(db, day, 'lunch', [item('Wrap', 410)])
    const user = userEvent.setup()
    const router = await renderApp('/calendar')
    if (Number(today().slice(8)) <= 2) await user.click(await screen.findByRole('button', { name: 'Previous month' }))
    await user.click(await screen.findByRole('button', { name: new RegExp(`\\w+, \\w+ ${Number(day.slice(8))},`) }))
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Open in Log' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/log'))
    expect(await within(await screen.findByRole('region', { name: 'Lunch' })).findByText('Wrap')).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(screen.getByRole('link', { name: 'Calendar' }))
    await user.click(await screen.findByRole('button', { name: new RegExp(`\\w+, \\w+ ${Number(day.slice(8))},`) }))
    const { sheetStore } = await import('@/app/sheets')
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Weigh in for this day' }))
    expect(sheetStore.get().current).toEqual({ kind: 'weigh-in', date: day })
  })
})

describe('Calendar: weigh-in history', () => {
  it('is absent until there is a weigh-in to fix', async () => {
    await renderApp('/calendar')
    await screen.findByText('No weigh-ins yet')
    expect(screen.queryByRole('heading', { name: 'Weigh-ins' })).toBeNull()
  })

  it('lists past weigh-ins; Edit opens the weigh-in sheet on that day', async () => {
    await seedWeights(db, [81, 80.6, 80.2], 0)
    const user = userEvent.setup()
    await renderApp('/calendar')
    const list = await screen.findByRole('list', { name: 'Weigh-in history' })
    const rows = within(list).getAllByRole('button', { expanded: false })
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('80.2 kg') // newest first
    await user.click(rows[1]!)
    await user.click(within(list).getByRole('button', { name: 'Edit' }))
    const { sheetStore } = await import('@/app/sheets')
    expect(sheetStore.get().current).toEqual({ kind: 'weigh-in', date: addDaysKey(today(), -1) })
  })

  it('Delete removes the entry from the data, and Undo puts it back', async () => {
    await seedWeights(db, [81, 80.6], 0)
    const user = userEvent.setup()
    await renderApp('/calendar')
    const list = await screen.findByRole('list', { name: 'Weigh-in history' })
    await user.click(within(list).getAllByRole('button', { expanded: false })[1]!)
    await user.click(within(list).getByRole('button', { name: /^Delete weigh-in from/ }))
    await waitFor(async () => expect(await db.weights.count()).toBe(1))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect(await db.weights.count()).toBe(2))
  })
})

describe('Calendar: trend chart', () => {
  it('shows an honest empty state with no weigh-ins', async () => {
    await renderApp('/calendar')
    expect(await screen.findByText('No weigh-ins yet')).toBeVisible()
    expect(screen.queryByTestId('chart')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show as table' })).toBeNull()
  })

  it('loads the chart lazily with the goal, units and range, and summarises the trend in words', async () => {
    await seedWeights(db, ramp(90, 85, 60))
    await seedGoal(db, 78, 90)
    await renderApp('/calendar')
    const chart = await screen.findByTestId('chart')
    // The goal and the readings arrive from separate live queries, so wait for both.
    await waitFor(() => expect(screen.getByTestId('chart')).toHaveAttribute('data-goal', '78'))
    expect(chart).toHaveAttribute('data-units', 'metric')
    expect(screen.getByText(/^Trend down [\d.]+ kg over \d+ days$/)).toBeVisible()
    expect(chart).toHaveAccessibleName(/^Trend down/)
    // The 3-month default holds all 60 days; 1M narrows it.
    expect(chart).toHaveAttribute('data-points', '60')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '1 month' }))
    await waitFor(() => expect(screen.getByTestId('chart')).toHaveAttribute('data-points', '31'))
    expect(screen.getByRole('button', { name: '1 month', pressed: true })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'all time' }))
    await waitFor(() => expect(screen.getByTestId('chart')).toHaveAttribute('data-points', '60'))
  })

  it('shows the stretch before the last weigh-in, and says so, when weigh-ins stopped months ago', async () => {
    await seedWeights(db, ramp(90, 86, 60), -120)
    await renderApp('/calendar')
    const chart = await screen.findByTestId('chart')
    expect(chart).toHaveAttribute('data-points', '60')
    expect(screen.queryByText('Just getting started')).toBeNull()
    expect(screen.getByText(/^Your last weigh-in was .*, so this is the stretch before it\.$/)).toBeVisible()
    expect(screen.getByText(/^Trend down [\d.]+ kg over \d+ days/)).toBeVisible()
  })

  it('does not add that note while the latest weigh-in is recent', async () => {
    await seedWeights(db, ramp(90, 86, 20), -2)
    await renderApp('/calendar')
    await screen.findByTestId('chart')
    expect(screen.queryByText(/so this is the stretch before it/)).toBeNull()
  })

  it('shows weights in pounds for an imperial profile', async () => {
    await db.profiles.update('local', { unitsPref: 'imperial' })
    await seedWeights(db, ramp(90, 88, 30))
    await renderApp('/calendar')
    expect(await screen.findByTestId('chart')).toHaveAttribute('data-units', 'imperial')
    expect(screen.getByText(/^Trend down [\d.]+ lb over \d+ days$/)).toBeVisible()
  })

  it('offers the same data as a table for screen readers, newest first', async () => {
    await seedWeights(db, ramp(82, 81, 10))
    const user = userEvent.setup()
    await renderApp('/calendar')
    await user.click(await screen.findByRole('button', { name: 'Show as table' }))
    const table = await screen.findByRole('table', { name: /Weigh-ins and trend/ })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(10)
    expect(within(rows[0]!).getByRole('rowheader')).toHaveTextContent('Today')
    expect(within(rows[0]!).getAllByRole('cell')[0]).toHaveTextContent('81.0 kg')
    expect(screen.queryByTestId('chart')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Show as chart' }))
    expect(await screen.findByTestId('chart')).toBeVisible()
  })

  it('explains how the trend is built in a disclosure, closed by default', async () => {
    await seedWeights(db, ramp(82, 81, 10))
    const user = userEvent.setup()
    await renderApp('/calendar')
    const toggle = await screen.findByRole('button', { name: 'How we got here' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/smoothed trend/)).toBeVisible()
  })

  it('says what the pace means in plain words, with the projection caveat, only when there is a projection', async () => {
    await seedWeights(db, ramp(90, 84, 28))
    await seedGoal(db, 75, 90)
    await renderApp('/calendar')
    expect(await screen.findByText('At your current pace')).toBeVisible()
    expect(screen.getByText(/: goal on /)).toBeVisible()
    expect(screen.getByText(/Projection assumes your recent trend continues/)).toBeVisible()
  })

  it('draws no goal line, legend or date for a goal the app refuses, even with the trend already low (D2)', async () => {
    // 175 cm: the trend falls 60 -> 55 kg (BMI ~18) toward a stored 50 kg goal (BMI 16.3), as an old backup or a later height fix leaves it.
    await seedWeights(db, ramp(60, 55, 28))
    await seedGoal(db, 50, 60)
    await renderApp('/calendar')
    const chart = await screen.findByTestId('chart')
    await waitFor(() => expect(chart).toHaveAttribute('data-points', '28'))
    expect(chart).toHaveAttribute('data-goal', 'null')
    expect(screen.queryByText(/^Goal /)).toBeNull()
    expect(screen.queryByText('Maintenance range')).toBeNull()
    expect(screen.queryByText('At your current pace')).toBeNull()
    expect(screen.queryByText(/Projection assumes your recent trend continues/)).toBeNull()
  })

  it('keeps quiet about a trend "heading away" from an accepted goal while the trend is low', async () => {
    await seedWeights(db, ramp(56, 54, 28))
    await seedGoal(db, 60, 56) // a gain goal, so the falling trend is the wrong way
    await renderApp('/calendar')
    const chart = await screen.findByTestId('chart')
    await waitFor(() => expect(chart).toHaveAttribute('data-goal', '60'))
    expect(screen.getByText(/^Goal 60\.0 kg$/)).toBeVisible()
    expect(screen.queryByText(/heading away from your goal/)).toBeNull()
  })

  it('never uses red for the goal or any calories on this screen', async () => {
    await seedWeights(db, ramp(90, 85, 40))
    await seedGoal(db, 78, 90)
    await seedMeal(db, today(), 'dinner', [item('Feast', 5000)])
    await renderApp('/calendar')
    await screen.findByTestId('chart')
    expect(document.querySelector('[class*="text-destructive"], [class*="bg-destructive"], [class*="text-red"]')).toBeNull()
  })
})
