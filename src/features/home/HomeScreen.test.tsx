import 'fake-indexeddb/auto'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '@/app/router'
import { closeSheet, sheetStore } from '@/app/sheets'
import { avatarRepo, weightRepo, type MirrorDB } from '@/db'
import { addDaysKey, toDayKey } from '@/domain'
import { clearAvatarReaction, triggerAvatarReaction } from '@/features/weight/reaction'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { HELLO_LINE, LOAD_ERROR_LINE } from './HomeScreen'
import { SLOW_LOAD_MS } from './useHomeStatus'

const today = () => toDayKey(new Date(), { cutoffHour: 3 })

let db: MirrorDB
beforeEach(async () => {
  closeSheet()
  clearAvatarReaction()
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  closeSheet()
  clearAvatarReaction()
  await disposeDb(db)
})

async function renderHome() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))
  await act(async () => {
    await router.load()
  })
  const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  render(<RouterProvider router={router} />, { container })
  await screen.findByRole('heading', { level: 1 })
  // The hero is aria-busy until the live queries have delivered the stored data.
  const hero = document.querySelector('.home-hero') as HTMLElement
  await waitFor(() => expect(hero).toHaveAttribute('aria-busy', 'false'))
  return router
}

const NOW = Date.now()
/** One weigh-in per day for `kgs.length` days ending today (oldest first). */
async function seedWeights(kgs: number[]) {
  const end = today()
  await db.weights.bulkPut(
    kgs.map((kg, i) => ({
      userId: 'local', date: addDaysKey(end, -(kgs.length - 1 - i)), kg, tz: 'UTC', source: 'manual' as const, note: null, createdAt: NOW, updatedAt: NOW,
    })),
  )
}
const ramp = (from: number, to: number, days: number) => Array.from({ length: days }, (_, i) => from + ((to - from) * i) / (days - 1))
async function seedGoal(targetKg: number, startKg: number, targetDate: string | null = null) {
  await db.goals.add({ userId: 'local', targetKg, targetDate, startKg, startDate: addDaysKey(today(), -30), active: true, createdAt: NOW, updatedAt: NOW })
}
async function seedMeal(kcal: number) {
  await db.meals.add({
    userId: 'local', date: today(), slot: 'lunch', createdAt: NOW, updatedAt: NOW,
    items: [{ name: 'Lunch', grams: 300, kcal, protein: 20, carbs: 40, fat: 10 }],
  })
}

describe('Home with no data', () => {
  it('welcomes a new user, shows no fake numbers and points to setting a goal', async () => {
    await renderHome()
    expect(await screen.findByText('Welcome! Log anything to wake me up.')).toBeVisible()
    expect(screen.getByRole('img', { name: /^Your avatar, looking/ })).toBeInTheDocument()
    expect(screen.getByText('Calibrating', { exact: false })).toHaveTextContent('0/7')
    expect(screen.getByText('Start a streak')).toBeInTheDocument()
    // No state chip, no BMI words, no invented weight.
    expect(screen.queryByText(/Feeling good|Low energy|Carrying extra/)).toBeNull()
    expect(screen.getByText('No weigh-ins yet')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: /0 calories logged, no daily target set/ })).toBeInTheDocument()
    const links = screen.getAllByRole('link', { name: /Set a goal/ })
    expect(links).toHaveLength(2)
    for (const link of links) expect(link).toHaveAttribute('href', '/you#goal-title')
  })

  it('gives the empty Weight card a real action that opens the weigh-in sheet', async () => {
    await renderHome()
    const card = (await screen.findByRole('heading', { name: 'Weight' })).closest('[data-slot=card]') as HTMLElement
    expect(within(card).queryByText('-')).toBeNull()
    expect(within(card).getByText('No weigh-ins yet')).toBeInTheDocument()
    await userEvent.setup().click(within(card).getByRole('button', { name: 'Weigh in' }))
    expect(sheetStore.get().current).toMatchObject({ kind: 'weigh-in' })
  })

  it('shows the quick-log row before the goal card, so the thumb shortcut is the first thing under the cards', async () => {
    await renderHome()
    const quick = (await screen.findByRole('heading', { name: 'Quick log', hidden: true })).closest('section') as HTMLElement
    const goalHeading = screen.getByRole('heading', { name: 'Goal' })
    expect(quick.compareDocumentPosition(goalHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('Home with a losing journey', () => {
  beforeEach(async () => {
    await seedWeights(ramp(86, 83, 30))
    await seedGoal(75, 86)
    await seedMeal(640)
  })

  it('shows the trend in the profile units, the ring, a state chip and the goal bar', async () => {
    await renderHome()
    // 83 kg at 175 cm: BMI ~27 -> "over" band shows no chip; the streak counts today.
    const weightCard = (await screen.findByRole('heading', { name: 'Weight' })).closest('[data-slot=card]') as HTMLElement
    await waitFor(() => expect(within(weightCard).getByText(/^\d\d\.\d kg$/)).toBeInTheDocument())
    expect(within(weightCard).getByText('Down', { exact: false })).toBeInTheDocument()
    expect(within(weightCard).getByRole('img', { name: /^Trend down [\d.]+ kg over 13 days$/ })).toBeInTheDocument()

    const calories = screen.getByRole('heading', { name: 'Calories' }).closest('[data-slot=card]') as HTMLElement
    const ring = within(calories).getByRole('progressbar')
    expect(ring).toHaveAttribute('aria-label', expect.stringMatching(/^640 of [\d,]+ calories, [\d,]+ remaining$/))

    expect(screen.getByRole('progressbar', { name: 'Progress toward your goal' })).toHaveAttribute('aria-valuetext', expect.stringMatching(/milestones reached\. Goal 75\.0 kg\.$/))
    expect(screen.getByText(/logging streak/).closest('li')).toHaveTextContent('30 days')
    // Never "overweight/obese" anywhere on the screen.
    expect(document.body.textContent).not.toMatch(/overweight|obese|obesity/i)
  })

  it('speaks in the user imperial units', async () => {
    await db.profiles.update('local', { unitsPref: 'imperial' })
    await renderHome()
    const weightCard = (await screen.findByRole('heading', { name: 'Weight' })).closest('[data-slot=card]') as HTMLElement
    await waitFor(() => expect(within(weightCard).getByText(/^\d{3}\.\d lb$/)).toBeInTheDocument())
  })

  it('has no calibrating chip once there are 7+ readings', async () => {
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    expect(screen.queryByText('Calibrating', { exact: false })).toBeNull()
  })

  it('swaps the speech line for the logged line right after a log, then restores it', async () => {
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    const before = screen.getByRole('status').textContent
    expect(before).toMatch(/^Nice! Trend's down/)
    act(() => triggerAvatarReaction('happy'))
    expect(await screen.findByText('Logged. Nice work showing up.')).toBeVisible()
    // The line holds for LOGGED_LINE_MS and then hands the bubble back to the trend.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(before!), { timeout: 5000 })
    expect(screen.queryByText('Logged. Nice work showing up.')).toBeNull()
  }, 10_000)

  it('scrolls the hero back into view when a log reaction starts (the toast and the quick-log row sit far from it)', async () => {
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    vi.mocked(window.scrollTo).mockClear()
    act(() => triggerAvatarReaction('happy'))
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 })))
  })

  it('answers a tap on the avatar with a hello and then goes back to the trend line (also the reduced-motion response)', async () => {
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    const before = screen.getByRole('status').textContent
    await userEvent.setup().click(screen.getByRole('button', { name: /^Your avatar, looking/ }))
    expect(screen.getByRole('status')).toHaveTextContent(HELLO_LINE)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(before!), { timeout: 4000 })
  }, 10_000)
})

describe('Home calibrating', () => {
  it('shows Calibrating n/7 and the more-weigh-ins line under 7 readings', async () => {
    await seedWeights([85, 84.8, 85.2])
    await renderHome()
    const chip = await screen.findByText('Calibrating', { exact: false })
    await waitFor(() => expect(chip).toHaveTextContent('3/7'))
    expect(screen.getByText("4 more weigh-ins and I'll start reacting.")).toBeInTheDocument()
  })
})

describe('Home when the trend is in the low range', () => {
  beforeEach(async () => {
    // 175 cm, 55 kg = BMI 18.0: underweight, still losing.
    await seedWeights(ramp(58, 55, 21))
    await seedGoal(60, 58)
  })

  it('never praises loss and shows the support card and the Low energy chip', async () => {
    await renderHome()
    expect(await screen.findByText('Your trend is in the low range')).toBeVisible()
    expect(screen.getByRole('link', { name: /See support options/ })).toHaveAttribute('href', '/you')
    expect(screen.getByText('Low energy')).toBeInTheDocument()
    const bubble = screen.getByRole('status')
    expect(bubble.textContent).toMatch(/kind to yourself/i)
    expect(bubble.textContent).not.toMatch(/nice|down|great|\d/i)
  })

  it('keeps the "heading away from your goal" caption out of the goal card', async () => {
    await renderHome()
    await screen.findByText('Your trend is in the low range')
    expect(screen.queryByText(/heading away/)).toBeNull()
  })

  it('draws the saved body tweaks only once the support card is gone: one flag for the prompt, the chip and the figure', async () => {
    // Geometry only (ids differ per instance): every path of the body layers.
    const geometry = () => [...document.querySelectorAll('.home-hero [data-part="torso"] path, .home-hero [data-part="lower-body"] path')].map((el) => el.getAttribute('d')).join('|')
    await renderHome()
    await screen.findByText('Your trend is in the low range')
    const plain = geometry()
    expect(plain.length).toBeGreaterThan(1000)
    cleanup()
    await avatarRepo.patch({ look: { build: 5, hips: 1, shoulders: -1 } })
    await renderHome()
    await screen.findByText('Your trend is in the low range')
    expect(geometry()).toBe(plain)

    cleanup()
    await db.weights.clear()
    await seedWeights(ramp(95, 94, 21))
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    expect(screen.queryByText('Your trend is in the low range')).toBeNull()
    expect(geometry()).not.toBe(plain)
  })

  it('does not show the support card to a healthy BMI', async () => {
    await db.weights.clear()
    await seedWeights(ramp(80, 79, 21))
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    expect(screen.queryByText('Your trend is in the low range')).toBeNull()
  })
})

describe('Home at a high BMI', () => {
  it('uses people-first "Carrying extra" next to the avatar', async () => {
    // 175 cm, 123 kg = BMI 40.2
    await seedWeights(ramp(124, 123, 21))
    await renderHome()
    expect(await screen.findByText('Carrying extra')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/overweight|obese|obesity/i)
  })
})

describe('over budget is neutral', () => {
  it('shows +N over without any alarm styling', async () => {
    await seedWeights(ramp(86, 85, 21))
    await seedGoal(80, 86)
    await seedMeal(9000)
    await renderHome()
    const calories = (await screen.findByRole('heading', { name: 'Calories' })).closest('[data-slot=card]') as HTMLElement
    await waitFor(() => expect(within(calories).getByRole('progressbar')).toHaveAttribute('aria-label', expect.stringMatching(/over$/)))
    const ringHtml = within(calories).getByRole('progressbar').innerHTML
    expect(ringHtml).not.toMatch(/destructive|\bred\b|text-red|bg-red/i)
  })
})

describe('quick log row', () => {
  it.each([
    ['Weigh in', 'weigh-in'],
    ['Photo', 'photo'],
    ['Describe', 'describe'],
  ] as const)('%s opens the %s sheet for today', async (label, kind) => {
    await renderHome()
    const user = userEvent.setup()
    const quick = (await screen.findByRole('heading', { name: 'Quick log', hidden: true })).closest('section') as HTMLElement
    await user.click(within(quick).getByRole('button', { name: label }))
    expect(sheetStore.get().current).toMatchObject({ kind, date: today() })
  })

  it('the Edit avatar button opens the editor', async () => {
    await renderHome()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit avatar' }))
    expect(sheetStore.get().current).toEqual({ kind: 'avatar-editor' })
  })
})

describe('streak chip', () => {
  it('counts consecutive logged days ending today', async () => {
    await seedWeights([80, 80, 80])
    await renderHome()
    await waitFor(() => expect(screen.getByText(/logging streak/)).toBeInTheDocument())
    expect(screen.getByText(/logging streak/).closest('li')).toHaveTextContent('3 days')
  })

  it('keeps a streak that ends yesterday alive while today is still empty', async () => {
    const end = addDaysKey(today(), -1)
    await db.weights.bulkPut([-2, -1, 0].map((offset) => ({
      userId: 'local', date: addDaysKey(end, offset), kg: 80, tz: 'UTC', source: 'manual' as const, note: null, createdAt: NOW, updatedAt: NOW,
    })))
    await renderHome()
    await waitFor(() => expect(screen.getByText(/logging streak/)).toBeInTheDocument())
    expect(screen.getByText(/logging streak/).closest('li')).toHaveTextContent('3 days')
  })
})

describe('a refused goal never sets a calorie budget (D2)', () => {
  const ringOf = async () => {
    const calories = (await screen.findByRole('heading', { name: 'Calories' })).closest('[data-slot=card]') as HTMLElement
    return { calories, ring: within(calories).getByRole('progressbar') }
  }

  it('shows no target and points to a new goal when the stored goal implies BMI under 18.5', async () => {
    // 175 cm: 54 kg is BMI 17.6. A healthy user with a 54 kg goal (an old backup) must not be budgeted toward it.
    await seedWeights(ramp(72, 71, 21))
    await seedGoal(54, 72)
    await renderHome()
    const { calories, ring } = await ringOf()
    expect(ring).toHaveAttribute('aria-label', expect.stringMatching(/no daily target set/))
    expect(within(calories).getByText('No target yet.')).toBeInTheDocument()
    expect(screen.getByText(/That goal can't be used/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Pick a new goal/ })).toHaveAttribute('href', '/you#goal-title')
  })

  it('a goal made refusable later by correcting the height loses its target too', async () => {
    await seedWeights(ramp(72, 71, 21))
    await seedGoal(60, 72)
    await db.profiles.update('local', { heightCm: 185 }) // 60 kg at 185 cm is BMI 17.5
    await renderHome()
    const { ring } = await ringOf()
    expect(ring).toHaveAttribute('aria-label', expect.stringMatching(/no daily target set/))
  })

  it('keeps a normal budget for a usable goal', async () => {
    await seedWeights(ramp(86, 85, 21))
    await seedGoal(80, 86)
    await renderHome()
    const { ring } = await ringOf()
    expect(ring).toHaveAttribute('aria-label', expect.stringMatching(/of [\d,]+ calories/))
  })
})

describe('the first paint never shows the new-user state to someone with data', () => {
  it('keeps the cards behind a placeholder and the bubble out of the live region until the data lands', async () => {
    await seedWeights(ramp(86, 83, 30))
    await seedGoal(75, 86)
    const seen: string[] = []
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))
    await act(async () => {
      await router.load()
    })
    const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
    const observer = new MutationObserver(() => seen.push(container.textContent ?? ''))
    observer.observe(container, { childList: true, subtree: true, characterData: true })
    render(<RouterProvider router={router} />, { container })
    await screen.findByRole('heading', { name: 'Weight' })
    await waitFor(() => expect(document.querySelector('.home-hero')).toHaveAttribute('aria-busy', 'false'))
    observer.disconnect()
    for (const text of seen) {
      expect(text).not.toMatch(/No weigh-ins yet|Set a goal to see milestones|Welcome!|Welcome back!|Start a streak|Calibrating 0\/7/)
    }
  })

  it('does not announce the welcome line before the data has landed', async () => {
    await seedWeights(ramp(86, 83, 30))
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))
    await act(async () => {
      await router.load()
    })
    const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
    render(<RouterProvider router={router} />, { container })
    await screen.findByRole('heading', { level: 1 })
    // While pending there must be no live region at all, so nothing can be queued for a screen reader.
    if (document.querySelector('.home-hero')!.getAttribute('aria-busy') === 'true') expect(screen.queryByRole('status')).toBeNull()
    await waitFor(() => expect(document.querySelector('.home-hero')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.getByRole('status').textContent).not.toMatch(/Welcome/)
  })
})

describe('storage trouble never leaves a blank hero', () => {
  it('shows a calm message and a working Try again when the probe cannot read the data', async () => {
    await seedWeights(ramp(86, 83, 30))
    const unknown = Object.assign(new Error('Connection to Indexed Database server lost'), { name: 'UnknownError' })
    const count = vi.spyOn(weightRepo, 'count').mockRejectedValueOnce(unknown)
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))
    await act(async () => {
      await router.load()
    })
    const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
    render(<RouterProvider router={router} />, { container })
    expect(await screen.findByText(LOAD_ERROR_LINE)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: "Your data didn't load" })).toBeInTheDocument()
    expect(document.querySelector('.home-hero')).toHaveAttribute('aria-busy', 'false')
    count.mockRestore()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Weight' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(LOAD_ERROR_LINE)).toBeNull())
    expect(screen.getByRole('status').textContent).toMatch(/Nice!|Trend|week/)
  })

  it('shows the hero anyway after a slow load instead of staying blank', async () => {
    await seedWeights(ramp(86, 83, 30))
    // A stored row the probe counts (userId index) but listAll skips (a numeric date): the two never agree.
    await db.weights.put({ userId: 'local', date: 20261217 as unknown as string, kg: 80, tz: 'UTC', source: 'manual', note: null, createdAt: NOW, updatedAt: NOW })
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))
    await act(async () => {
      await router.load()
    })
    const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
    render(<RouterProvider router={router} />, { container })
    const hero = await waitFor(() => {
      const el = document.querySelector('.home-hero') as HTMLElement
      expect(el).toBeTruthy()
      return el
    })
    expect(hero).toHaveAttribute('aria-busy', 'true')
    await waitFor(() => expect(hero).toHaveAttribute('aria-busy', 'false'), { timeout: SLOW_LOAD_MS + 2000 })
    expect(screen.getByRole('heading', { name: 'Weight' })).toBeInTheDocument()
  }, 10_000)
})

describe('after a long gap the trend restarts and the counts follow it', () => {
  it('counts calibration from the restart, in both the chip and the bubble', async () => {
    // 30 old readings, a 3-week gap, then 2 new ones: calibration is 2 of 7, with 5 to go.
    const end = today()
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => addDaysKey(end, -(54 - i))),
      addDaysKey(end, -1),
      end,
    ].map((date) => ({ userId: 'local', date, kg: 80, tz: 'UTC', source: 'manual' as const, note: null, createdAt: NOW, updatedAt: NOW }))
    await db.weights.bulkPut(rows)
    await renderHome()
    const chip = await screen.findByText('Calibrating', { exact: false })
    await waitFor(() => expect(chip).toHaveTextContent('2 of 7 weigh-ins'))
    expect(screen.getByRole('status')).toHaveTextContent("5 more weigh-ins and I'll start reacting.")
  })
})

describe('the bubble, the weight card and the face tell one story', () => {
  it('praises nothing about a week the domain would not call a trend', async () => {
    // Daily weigh-ins, then only 3 in the last week (a gap in the middle): the face stays neutral and so must the bubble.
    const end = today()
    const dates = [...Array.from({ length: 20 }, (_, i) => -(30 - i)), -6, -3, 0]
    await db.weights.bulkPut(dates.map((offset, i) => ({
      userId: 'local', date: addDaysKey(end, offset), kg: 90 - i * 0.4, tz: 'UTC', source: 'manual' as const, note: null, createdAt: NOW, updatedAt: NOW,
    })))
    await seedGoal(75, 90)
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    // Three readings in the week is not a trend: the bubble says nothing about the week at all.
    expect(screen.getByRole('status')).toHaveTextContent('Nice work showing up today.')
    expect(screen.getByRole('status').textContent).not.toMatch(/trend|this week/i)
    const card = screen.getByRole('heading', { name: 'Weight' }).closest('[data-slot=card]') as HTMLElement
    expect(within(card).getByText('Change shows after a week of weigh-ins.')).toBeInTheDocument()
  })

  it('does not celebrate a fast week, and keeps the number off the bubble', async () => {
    await seedWeights(ramp(95, 85, 12)) // about 6 kg a week
    await seedGoal(75, 95)
    await renderHome()
    await screen.findByRole('heading', { name: 'Weight' })
    expect(screen.getByRole('status')).toHaveTextContent("That's a quick week. Slow and steady is good too.")
  })

  it('says a stale weigh-in is stale, on the bubble and the card', async () => {
    const end = addDaysKey(today(), -10)
    await db.weights.bulkPut(Array.from({ length: 14 }, (_, i) => ({
      userId: 'local', date: addDaysKey(end, -(13 - i)), kg: 90 - i * 0.2, tz: 'UTC', source: 'manual' as const, note: null, createdAt: NOW, updatedAt: NOW,
    })))
    await seedGoal(80, 90)
    await seedMeal(400)
    await renderHome()
    const card = (await screen.findByRole('heading', { name: 'Weight' })).closest('[data-slot=card]') as HTMLElement
    expect(screen.getByRole('status')).toHaveTextContent("Hop on the scale when you can and I'll catch up.")
    expect(within(card).getByText(/^as of /)).toBeInTheDocument()
    expect(within(card).queryByText('vs 7 days ago')).toBeNull()
  })
})

describe('the goal card in the low range', () => {
  it('pauses a loss goal the trend has already passed, instead of showing a full bar and "9 of 9 milestones"', async () => {
    // Goal 80 -> 60 kg at 175 cm (goal BMI 19.6, accepted); trend now 52 kg (BMI 17.0).
    await seedWeights(ramp(54, 52, 21))
    await seedGoal(60, 80)
    await renderHome()
    await screen.findByText('Your trend is in the low range')
    expect(screen.queryByRole('progressbar', { name: 'Progress toward your goal' })).toBeNull()
    expect(screen.getByText('Your goal is paused while your trend is in the low range.')).toBeInTheDocument()
    expect(screen.queryByText(/milestones?$/)).toBeNull()
  })

  it('never leaves the quiet goal card as a bare bar with no words', async () => {
    // A gain goal while underweight is still allowed to show its bar; it must say something.
    await seedWeights(ramp(58, 55, 21))
    await seedGoal(60, 58)
    await renderHome()
    await screen.findByText('Your trend is in the low range')
    const bar = screen.getByRole('progressbar', { name: 'Progress toward your goal' })
    const card = bar.closest('[data-slot=card]') as HTMLElement
    expect(card.textContent).toMatch(/milestone|paused|pace/i)
  })

  it('reports the true progress as the bar value, not the mean of the segments', async () => {
    // Start 91, goal 78, trend 79: true progress is 12/13 = 92%; the mean of the segment fills reads 86%.
    await seedWeights(ramp(79.2, 79, 21))
    await db.goals.add({ userId: 'local', targetKg: 78, targetDate: null, startKg: 91, startDate: addDaysKey(today(), -90), active: true, createdAt: NOW, updatedAt: NOW })
    await renderHome()
    const bar = await screen.findByRole('progressbar', { name: 'Progress toward your goal' })
    const now = Number(bar.getAttribute('aria-valuenow'))
    expect(now).toBeGreaterThanOrEqual(90)
    expect(now).toBeLessThanOrEqual(94)
  })
})

describe('low-text-size layout', () => {
  it('lets the Calories and Weight cards wrap onto one column per row instead of clipping', async () => {
    await renderHome()
    const grid = (await screen.findByRole('heading', { name: 'Calories' })).closest('[data-slot=card]')!.parentElement!
    expect(grid.className).toMatch(/auto-fit/)
    expect(grid.className).not.toMatch(/grid-cols-2/)
  })
})

describe('the date line follows the diary day, not the wall clock', () => {
  const label = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function renderAt(hour: number) {
    // Only Date is faked: Dexie, React and Testing Library keep their real timers.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 17, hour, 30) })
    return renderHome()
  }

  it('between midnight and the 03:00 cutoff, shows the day the numbers still belong to', async () => {
    await renderAt(1)
    expect(await screen.findByText(label('2026-12-16'))).toBeVisible()
    expect(screen.queryByText(label('2026-12-17'))).toBeNull()
  })

  it('after the cutoff it shows today', async () => {
    await renderAt(9)
    expect(await screen.findByText(label('2026-12-17'))).toBeVisible()
    expect(screen.queryByText(label('2026-12-16'))).toBeNull()
  })
})
