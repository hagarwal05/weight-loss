import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MirrorDB } from '@/db'
import { addDaysKey } from '@/domain'
import { clearAvatarReaction } from '@/features/weight/reaction'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { AI_ESTIMATE, item, renderApp, resetUi, seedMeal, today } from './testHelpers'

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  resetUi()
  clearAvatarReaction()
  await disposeDb(db)
})

const section = (name: string) => screen.getByRole('region', { name })

describe('Log: empty day', () => {
  it('shows a friendly empty state with an Add food button and no Copy button when yesterday is empty', async () => {
    await renderApp('/log')
    expect(await screen.findByText('Nothing logged yet today')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add food' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Copy yesterday/ })).toBeNull()
    // The ring has no target without a goal, so it reports logged calories, not a budget.
    expect(screen.getByRole('progressbar', { name: /0 calories logged, no daily target set/ })).toBeInTheDocument()
  })

  it('offers "Copy yesterday" only when yesterday had food, and copies it in', async () => {
    await seedMeal(db, addDaysKey(today(), -1), 'breakfast', [item('Oats', 350)])
    await seedMeal(db, addDaysKey(today(), -1), 'dinner', [item('Stew', 600)])
    const user = userEvent.setup()
    await renderApp('/log')
    await user.click(await screen.findByRole('button', { name: /Copy yesterday/ }))

    await waitFor(async () => expect((await db.meals.toArray()).filter((m) => m.date === today())).toHaveLength(2))
    const copied = (await db.meals.toArray()).filter((m) => m.date === today())
    expect(copied.map((m) => [m.slot, m.items[0]?.name]).sort()).toEqual([
      ['breakfast', 'Oats'],
      ['dinner', 'Stew'],
    ])
    expect(await within(section('Breakfast')).findByText('Oats')).toBeVisible()
    expect(within(section('Dinner')).getByText('Stew')).toBeVisible()
    // Yesterday is untouched.
    expect((await db.meals.toArray()).filter((m) => m.date === addDaysKey(today(), -1))).toHaveLength(2)
  })

  it('Undo on the copy toast removes exactly the copies', async () => {
    await seedMeal(db, addDaysKey(today(), -1), 'lunch', [item('Soup', 200)])
    const user = userEvent.setup()
    await renderApp('/log')
    await user.click(await screen.findByRole('button', { name: /Copy yesterday/ }))
    await screen.findByText('Copied 1 meal')
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.meals.toArray()).filter((m) => m.date === today())).toHaveLength(0))
    expect((await db.meals.toArray()).filter((m) => m.date === addDaysKey(today(), -1))).toHaveLength(1)
  })
})

describe('Log: a full day', () => {
  beforeEach(async () => {
    await seedMeal(db, today(), 'breakfast', [item('Porridge', 300, 250, { protein: 10, carbs: 50, fat: 6 })])
    await seedMeal(db, today(), 'lunch', [item('Chicken pasta', 600, 300, { protein: 30, carbs: 70, fat: 20, estimate: AI_ESTIMATE })])
    await seedMeal(db, today(), 'snack', [item('Apple', 80, 150), item('Almonds', 170, 30)])
  })

  it('puts each item in its section with a subtotal, and adds up the day', async () => {
    await renderApp('/log')
    const lunch = await screen.findByRole('region', { name: 'Lunch' })
    expect(within(lunch).getByText('Chicken pasta')).toBeVisible()
    expect(within(lunch).getByRole('button', { name: 'Edit Chicken pasta, 600 calories' })).toBeVisible()
    expect(within(lunch).getByText('600 kcal', { selector: 'span.metric' })).toBeVisible() // the lunch subtotal
    expect(within(section('Snacks')).getByText('250 kcal')).toBeVisible() // 80 + 170 subtotal
    expect(within(section('Dinner')).getByText('Nothing yet')).toBeVisible()
    // 300 + 600 + 80 + 170 = 1,150 kcal in the totals card.
    expect(screen.getByText('1,150', { selector: 'p' })).toBeVisible()
    expect(screen.queryByText('Nothing logged yet today')).toBeNull()
  })

  it('flags an AI item as an Estimate and shows its kcal range', async () => {
    await renderApp('/log')
    const lunch = await screen.findByRole('region', { name: 'Lunch' })
    expect(within(lunch).getByText('Estimate')).toBeVisible()
    expect(within(lunch).getByText('estimated range 480 to 720 calories', { exact: false })).toBeInTheDocument()
    expect(within(section('Breakfast')).queryByText('Estimate')).toBeNull()
  })

  it('exposes each meal as a heading that contains its expand button, so the heading rotor finds it', async () => {
    await renderApp('/log')
    await screen.findByRole('region', { name: 'Lunch' })
    for (const name of ['Breakfast', 'Lunch', 'Dinner', 'Snacks']) {
      const heading = within(section(name)).getByRole('heading', { name: new RegExp(`^${name}`) })
      expect(heading.tagName).toBe('H2')
    }
    const lunchHeading = within(section('Lunch')).getByRole('heading', { name: /^Lunch 600 kcal$/ })
    expect(within(lunchHeading).getByRole('button', { expanded: true })).toBeVisible()
    // The add button is a sibling of the heading, not inside it.
    expect(within(lunchHeading).queryByRole('button', { name: 'Add to Lunch' })).toBeNull()
  })

  it('collapses a section but keeps its subtotal visible', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const snacks = await screen.findByRole('region', { name: 'Snacks' })
    const header = within(snacks).getByRole('button', { expanded: true })
    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(within(snacks).getByText('Apple')).not.toBeVisible()
    expect(within(snacks).getByText('250 kcal')).toBeVisible()
  })

  it('shows over-budget as neutral "+N", never red', async () => {
    // With a goal and a profile the daily target exists; use a tiny budget by making the day huge.
    await seedMeal(db, today(), 'dinner', [item('Feast', 4000)])
    await db.weights.put({ userId: 'local', date: today(), kg: 80, tz: 'UTC', source: 'manual', note: null, createdAt: 1, updatedAt: 1 })
    await db.goals.add({ userId: 'local', targetKg: 72, targetDate: null, startKg: 80, startDate: today(), active: true, createdAt: 1, updatedAt: 1 })
    await renderApp('/log')
    const ring = await screen.findByRole('progressbar', { name: /calories, \d[\d,]* over/ })
    // The colour lives on the SVG strokes, not on the progressbar wrapper: check the arcs themselves.
    const arcs = [...ring.querySelectorAll('circle')].map((circle) => circle.getAttribute('class') ?? '')
    expect(arcs.length).toBeGreaterThanOrEqual(3)
    expect(arcs.join(' ')).not.toMatch(/\b(red|rose|orange|amber)\b|destructive/)
    // The second lap past the budget is drawn in neutral ink and is visible.
    const lap = [...ring.querySelectorAll('circle')].find((circle) => circle.getAttribute('class')?.includes('text-foreground'))
    expect(lap).toBeDefined()
    expect((lap as SVGCircleElement).style.opacity).toBe('1')
    expect(screen.getAllByText(/^\+\d/).length).toBeGreaterThan(0)
    expect(document.querySelector('[class*="text-destructive"]')).toBeNull()
  })

  it('rescales kcal and macros when the portion changes, and saves it', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const lunch = await screen.findByRole('region', { name: 'Lunch' })
    await user.click(within(lunch).getByRole('button', { name: /Edit Chicken pasta/ }))
    const dialog = await screen.findByRole('dialog')
    const amount = within(dialog).getByRole('textbox', { name: 'Amount' })
    await user.clear(amount)
    await user.type(amount, '150')
    // 300 g -> 150 g: half the calories, and the AI range halves with it.
    expect(within(dialog).getByText('300', { selector: 'p' })).toBeVisible()
    expect(within(dialog).getByText('240–360')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(async () => {
      const meal = (await db.meals.toArray()).find((m) => m.slot === 'lunch')!
      expect(meal.items[0]).toMatchObject({ grams: 150, kcal: 300, protein: 15, carbs: 35, fat: 10 })
      expect(meal.items[0]?.estimate).toMatchObject({ kcalLow: 240, kcalHigh: 360 })
    })
    expect(await within(section('Lunch')).findByText('150 g')).toBeVisible()
  })

  it('edits the calories of a kcal-only entry (no portion to scale)', async () => {
    await seedMeal(db, today(), 'dinner', [item('Takeaway', 900, 0)])
    const user = userEvent.setup()
    await renderApp('/log')
    await user.click(await within(await screen.findByRole('region', { name: 'Dinner' })).findByRole('button', { name: /Edit Takeaway/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('slider')).toBeNull()
    const field = within(dialog).getByRole('textbox', { name: 'Calories' })
    await user.clear(field)
    await user.type(field, '750')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await db.meals.toArray()).find((m) => m.items[0]?.name === 'Takeaway')?.items[0]?.kcal).toBe(750))
  })

  it('deletes one item with an Undo that brings the same row back under the same id', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const before = (await db.meals.toArray()).find((m) => m.slot === 'lunch')!
    const lunch = await screen.findByRole('region', { name: 'Lunch' })
    await user.click(within(lunch).getByRole('button', { name: /Edit Chicken pasta/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))

    await screen.findByText('Removed Chicken pasta')
    await waitFor(async () => expect(await db.meals.get(before.id!)).toBeUndefined())
    expect(within(section('Lunch')).getByText('Nothing yet')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(async () => {
      const back = await db.meals.get(before.id!)
      expect(back?.items).toEqual(before.items)
      expect(back?.slot).toBe('lunch')
    })
    expect(await within(section('Lunch')).findByText('Chicken pasta')).toBeVisible()
  })

  it('deleting one of several items keeps the rest, and Undo restores the full list', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const snackMeal = (await db.meals.toArray()).find((m) => m.slot === 'snack')!
    const snacks = await screen.findByRole('region', { name: 'Snacks' })
    await user.click(within(snacks).getByRole('button', { name: /Edit Apple/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => i.name)).toEqual(['Almonds']))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => i.name)).toEqual(['Apple', 'Almonds']))
  })

  it('keeps the edit on the right item when an Undo shifted the list under the open editor', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const snackMeal = (await db.meals.toArray()).find((m) => m.slot === 'snack')!
    const snacks = await screen.findByRole('region', { name: 'Snacks' })
    await user.click(within(snacks).getByRole('button', { name: /Edit Apple/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => i.name)).toEqual(['Almonds']))

    // Almonds is now first; open it, then Undo the delete while the editor is still up (toasts stay tappable).
    await user.click(await within(await screen.findByRole('region', { name: 'Snacks' })).findByRole('button', { name: /Edit Almonds/ }))
    const dialog = await screen.findByRole('dialog')
    // A bare click (no pointerdown) so the drawer does not read it as an outside press: the editor stays open.
    act(() => (screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).click())
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => i.name)).toEqual(['Apple', 'Almonds']))
    expect(dialog).toBeVisible()

    const amount = within(dialog).getByRole('textbox', { name: 'Amount' })
    await user.clear(amount)
    await user.type(amount, '60')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => [i.name, i.grams])).toEqual([['Apple', 150], ['Almonds', 60]]))
  })

  it('deletes the item the editor opened, not whatever now sits at its old position', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const snackMeal = (await db.meals.toArray()).find((m) => m.slot === 'snack')!
    await user.click(within(await screen.findByRole('region', { name: 'Snacks' })).getByRole('button', { name: /Edit Almonds/ }))
    const dialog = await screen.findByRole('dialog')
    // Something else lands at the front of the meal while the editor is open.
    await db.meals.update(snackMeal.id!, { items: [item('Banana', 100, 118), ...snackMeal.items] })
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => i.name)).toEqual(['Banana', 'Apple']))
  })

  it('says the entry changed, writes nothing and closes the editor when its item is gone', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const snackMeal = (await db.meals.toArray()).find((m) => m.slot === 'snack')!
    await user.click(within(await screen.findByRole('region', { name: 'Snacks' })).getByRole('button', { name: /Edit Almonds/ }))
    const dialog = await screen.findByRole('dialog')
    await db.meals.update(snackMeal.id!, { items: [snackMeal.items[0]!] }) // Almonds removed elsewhere
    const amount = within(dialog).getByRole('textbox', { name: 'Amount' })
    await user.clear(amount)
    await user.type(amount, '45')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('That entry changed. Open it again.')).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((await db.meals.get(snackMeal.id!))?.items.map((i) => [i.name, i.grams])).toEqual([['Apple', 150]])
  })

  it('Undo of a delete puts back only that item and keeps edits made to the others since', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const snackMeal = (await db.meals.toArray()).find((m) => m.slot === 'snack')!
    await user.click(within(await screen.findByRole('region', { name: 'Snacks' })).getByRole('button', { name: /Edit Apple/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => i.name)).toEqual(['Almonds']))

    await user.click(await within(await screen.findByRole('region', { name: 'Snacks' })).findByRole('button', { name: /Edit Almonds/ }))
    const dialog = await screen.findByRole('dialog')
    const amount = within(dialog).getByRole('textbox', { name: 'Amount' })
    await user.clear(amount)
    await user.type(amount, '60')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items[0]?.grams).toBe(60))

    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.meals.get(snackMeal.id!))?.items.map((i) => [i.name, i.grams])).toEqual([['Apple', 150], ['Almonds', 60]]))
  })

  it('Undo of the last item in a meal brings the meal back under its id', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const breakfast = (await db.meals.toArray()).find((m) => m.slot === 'breakfast')!
    await user.click(within(await screen.findByRole('region', { name: 'Breakfast' })).getByRole('button', { name: /Edit Porridge/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect(await db.meals.get(breakfast.id!)).toBeUndefined())
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.meals.get(breakfast.id!))?.items.map((i) => i.name)).toEqual(['Porridge']))
  })

  it('saves a section as a meal under a name you choose', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    await user.click(within(await screen.findByRole('region', { name: 'Snacks' })).getByRole('button', { name: 'Save as meal' }))
    const dialog = await screen.findByRole('dialog')
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    expect(name).toHaveValue('Apple + Almonds')
    await user.clear(name)
    await user.type(name, 'Afternoon bites')
    await user.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    await waitFor(async () => {
      const saved = await db.savedMeals.toArray()
      expect(saved).toHaveLength(1)
      expect(saved[0]).toMatchObject({ name: 'Afternoon bites', kcal: 250 })
      expect(saved[0]?.items.map((i) => i.name)).toEqual(['Apple', 'Almonds'])
    })
  })

  it('refuses to save a meal with no name', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    await user.click(within(await screen.findByRole('region', { name: 'Snacks' })).getByRole('button', { name: 'Save as meal' }))
    const dialog = await screen.findByRole('dialog')
    await user.clear(within(dialog).getByRole('textbox', { name: 'Name' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    expect(await within(dialog).findByText('Give the meal a name.')).toBeVisible()
    expect(await db.savedMeals.count()).toBe(0)
  })
})

describe('Log: other days', () => {
  it('shows another day from the strip and keeps today untouched', async () => {
    const yesterday = addDaysKey(today(), -1)
    await seedMeal(db, yesterday, 'dinner', [item('Curry', 700)])
    const user = userEvent.setup()
    await renderApp('/log')
    await screen.findByText('Nothing logged yet today')
    const stripDay = await screen.findByRole('button', { name: new RegExp(`${Number(yesterday.slice(8))},.*food logged`) }, { timeout: 4000 })
    await user.click(stripDay)
    // A day swap shows a loading skeleton first, so wait for the Dinner section itself.
    const dinner = await screen.findByRole('region', { name: 'Dinner' }, { timeout: 4000 })
    expect(await within(dinner).findByText('Curry')).toBeVisible()
    expect(screen.getByText('Yesterday')).toBeVisible()
  })
})
