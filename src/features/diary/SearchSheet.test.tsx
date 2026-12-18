import 'fake-indexeddb/auto'
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FAB_LABEL } from '@/app/tabs'
import type { MirrorDB } from '@/db'
import { clearAvatarReaction, useAvatarReaction } from '@/features/weight/reaction'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { item, renderApp, resetUi, seedFood, seedMeal, today } from './testHelpers'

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

async function openAddFood(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Search foods' }))
  return await screen.findByRole('dialog')
}

describe('Quick add', () => {
  it('adds kcal to the chosen meal, shows it in that section and in the day totals, and toasts with Undo', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    await user.click(await screen.findByRole('button', { name: 'Add to Dinner' }))
    const dialog = await screen.findByRole('dialog')
    // Opened from the Dinner "+": the meal is preselected.
    expect(within(dialog).getByRole('combobox', { name: 'Add to' })).toHaveValue('dinner')
    await user.click(within(dialog).getByRole('button', { name: 'Quick add' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Calories (kcal)' }), '450')
    await user.type(within(dialog).getByRole('textbox', { name: 'Name (optional)' }), 'Takeaway curry')
    await user.type(within(dialog).getByRole('textbox', { name: 'Protein' }), '25')
    await user.click(within(dialog).getByRole('button', { name: 'Add to Dinner' }))

    await waitFor(async () => expect(await db.meals.count()).toBe(1))
    const meal = (await db.meals.toArray())[0]!
    expect(meal).toMatchObject({ date: today(), slot: 'dinner' })
    expect(meal.items[0]).toMatchObject({ name: 'Takeaway curry', kcal: 450, protein: 25, grams: 0, foodId: null })

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await within(section('Dinner')).findByText('Takeaway curry')).toBeVisible()
    expect(within(section('Dinner')).getByText('450 kcal', { selector: 'span.metric' })).toBeVisible()
    expect(screen.getByText('450', { selector: 'p' })).toBeVisible() // day total
    expect(await screen.findByText('Added to Dinner')).toBeVisible()
    expect(screen.getByText('Logged. Nice work showing up.')).toBeVisible()
  })

  it('Undo on the Added toast removes the meal it just added', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Quick add' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Calories (kcal)' }), '200')
    await user.click(within(dialog).getByRole('button', { name: /^Add to/ }))
    await waitFor(async () => expect(await db.meals.count()).toBe(1))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect(await db.meals.count()).toBe(0))
  })

  it('asks for calories instead of silently adding nothing, and rejects nonsense', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Quick add' }))
    await user.click(within(dialog).getByRole('button', { name: /^Add to/ }))
    expect(await within(dialog).findByText('Add the calories to continue.')).toBeVisible()
    await user.type(within(dialog).getByRole('textbox', { name: 'Calories (kcal)' }), '99999')
    await user.click(within(dialog).getByRole('button', { name: /^Add to/ }))
    expect(await within(dialog).findByText(/Enter a number up to 10,000/)).toBeVisible()
    expect(await db.meals.count()).toBe(0)
  })

  it('accepts a decimal comma', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Quick add' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Calories (kcal)' }), '120,5')
    await user.click(within(dialog).getByRole('button', { name: /^Add to/ }))
    await waitFor(async () => expect((await db.meals.toArray())[0]?.items[0]?.kcal).toBe(121))
  })
})

describe('Recent / Favorites / My foods / Saved meals', () => {
  it('logs a recent food in three taps from the FAB with a sensible default portion, and stamps it as used', async () => {
    const riceId = await seedFood(db, { name: 'Rice', portions: [{ label: '1 cup', grams: 160 }], lastUsedAt: 1000 })
    const user = userEvent.setup()
    await renderApp('/')
    await user.click(await screen.findByRole('button', { name: FAB_LABEL })) // tap 1
    await user.click(await screen.findByRole('button', { name: /^Search \/ Quick add/ })) // tap 2
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 })
    // Tap 3: the "+" on the Recent row adds the first portion (1 cup = 160 g -> 208 kcal) in one go.
    await user.click(await within(dialog).findByRole('button', { name: /^Add Rice to/ }))
    await waitFor(async () => expect(await db.meals.count()).toBe(1))
    const meal = (await db.meals.toArray())[0]!
    expect(meal.items[0]).toMatchObject({ foodId: riceId, name: 'Rice', grams: 160, kcal: 208, protein: 4.3, carbs: 44.8, fat: 0.5 })
    expect((await db.foods.get(riceId))!.lastUsedAt).toBeGreaterThan(1000)
  })

  it('triggers the avatar reaction when something is logged', async () => {
    await seedFood(db, { name: 'Rice', lastUsedAt: 1000 })
    const reaction = renderHook(() => useAvatarReaction())
    expect(reaction.result.current).toBeNull()
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(await within(dialog).findByRole('button', { name: /^Add Rice to/ }))
    await waitFor(() => expect(reaction.result.current).toBe('happy'))
    act(() => clearAvatarReaction())
  })

  it('opens the food to change the portion first, then adds exactly that amount', async () => {
    await seedFood(db, { name: 'Oat bar', per100g: { kcal: 400, protein: 8, carbs: 60, fat: 14 }, portions: [{ label: '1 bar', grams: 40 }], lastUsedAt: 1000 })
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(await within(dialog).findByRole('button', { name: /^Oat bar/ }))
    // 1 bar = 40 g = 160 kcal; step up to 2 bars (80 g = 320 kcal).
    expect(await within(dialog).findByText('160', { selector: 'p' })).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Increase Amount' }))
    await user.click(within(dialog).getByRole('button', { name: 'Increase Amount' }))
    const amount = within(dialog).getByRole('textbox', { name: 'Amount' }) as HTMLInputElement
    expect(Number(amount.value)).toBeGreaterThan(40)
    await user.clear(amount)
    await user.type(amount, '80')
    expect(within(dialog).getByText('320', { selector: 'p' })).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: /^Add to (Breakfast|Lunch|Dinner|Snacks) · 320 kcal$/ }))
    await waitFor(async () => expect((await db.meals.toArray())[0]?.items[0]).toMatchObject({ name: 'Oat bar', grams: 80, kcal: 320, protein: 6.4, carbs: 48, fat: 11.2 }))
  })

  it('lists favorites separately and lets you heart a food from its detail', async () => {
    const id = await seedFood(db, { name: 'Greek yoghurt', lastUsedAt: 5 })
    await seedFood(db, { name: 'Banana', favorite: true })
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Favorites' }))
    expect(within(await within(dialog).findByRole('list', { name: 'Favorite foods' })).getAllByRole('listitem')).toHaveLength(1)
    expect(within(dialog).getByText('Banana')).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Recent' }))
    await user.click(await within(dialog).findByRole('button', { name: /^Greek yoghurt/ }))
    await user.click(await within(dialog).findByRole('button', { name: 'Add to favorites' }))
    await waitFor(async () => expect((await db.foods.get(id))!.favorite).toBe(true))
    // The label flips when the live query re-renders, a beat after the write.
    expect(await within(dialog).findByRole('button', { name: 'Favorite', pressed: true })).toBeVisible()
  })

  it('adds a saved meal in one tap and appends all its items as one meal row', async () => {
    const user0 = userEvent.setup()
    await db.savedMeals.add({
      userId: 'local', name: 'Usual breakfast', kcal: 430, lastUsedAt: null, createdAt: 1, updatedAt: 1,
      items: [item('Toast', 180, 60), item('Eggs', 250, 120)],
    })
    await renderApp('/log')
    const dialog = await openAddFood(user0)
    await user0.click(within(dialog).getByRole('button', { name: 'Saved meals' }))
    await user0.click(await within(dialog).findByRole('button', { name: /^Add Usual breakfast to/ }))
    await waitFor(async () => expect(await db.meals.count()).toBe(1))
    expect((await db.meals.toArray())[0]!.items.map((i) => i.name)).toEqual(['Toast', 'Eggs'])
    expect((await db.savedMeals.toArray())[0]!.lastUsedAt).not.toBeNull()
  })

  it('shows honest empty states with a way forward, and no promise about the food database', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    expect(await within(dialog).findByText('Nothing here yet')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Saved meals' }))
    expect(await within(dialog).findByText('No saved meals yet')).toBeVisible()
    await user.type(within(dialog).getByRole('searchbox', { name: 'Search your foods' }), 'zzz')
    expect(await within(dialog).findByText('No match in your foods')).toBeVisible()
    expect(within(dialog).getAllByText(/Food database search comes later\./).length).toBeGreaterThan(0)
    expect(dialog.textContent).not.toMatch(/soon|next (week|month)|\b202\d\b/i)
  })
})

describe('Search sheet focus', () => {
  it('moves focus into the sheet when the view changes, and back to the row you came from', async () => {
    const id = await seedFood(db, { name: 'Rice', lastUsedAt: 1000 })
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(await within(dialog).findByRole('button', { name: /^Rice/ }))
    const title = await within(dialog).findByRole('heading', { name: 'Rice' })
    await waitFor(() => expect(document.activeElement).toBe(title))
    expect(dialog.contains(document.activeElement)).toBe(true)

    await user.click(within(dialog).getByRole('button', { name: 'Back' }))
    const row = await within(dialog).findByRole('button', { name: /^Rice/ })
    await waitFor(() => expect(document.activeElement).toBe(row))
    expect(row).toHaveAttribute('data-row', `food-${id}`)
  })

  it('leaves focus on the calories field when Quick add opens, not on the title', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Quick add' }))
    const field = await within(dialog).findByRole('textbox', { name: 'Calories (kcal)' })
    await waitFor(() => expect(document.activeElement).toBe(field))
  })
})

describe('Keyboard lift', () => {
  it('lifts the Quick add footer above the on-screen keyboard while a field has focus', async () => {
    const listeners = new Set<() => void>()
    const vv = { height: 844, offsetTop: 0, addEventListener: (_: string, fn: () => void) => listeners.add(fn), removeEventListener: (_: string, fn: () => void) => listeners.delete(fn) }
    const originalInner = window.innerHeight
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    try {
      const user = userEvent.setup()
      await renderApp('/log')
      const dialog = await openAddFood(user)
      await user.click(within(dialog).getByRole('button', { name: 'Quick add' }))
      const field = await within(dialog).findByRole('textbox', { name: 'Calories (kcal)' })
      const add = within(dialog).getByRole('button', { name: /^Add to / })
      const lift = add.parentElement!
      expect(lift.style.marginBottom).toBe('')
      field.focus()
      vv.height = 844 - 336 // the keyboard covers 336 px
      act(() => listeners.forEach((fn) => fn()))
      await waitFor(() => expect(lift.style.marginBottom).toBe('336px'))
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInner })
      Reflect.deleteProperty(window, 'visualViewport')
    }
  })
})

describe('Search ranking', () => {
  it('shows prefix matches first, then word starts, then substrings, favourites winning ties', async () => {
    await seedFood(db, { name: 'Wholegrain rice cakes' }) // word start
    await seedFood(db, { name: 'Rice pudding' }) // prefix
    await seedFood(db, { name: 'Basmati rice' }) // word start (shorter)
    await seedFood(db, { name: 'Licorice' }) // substring
    await seedFood(db, { name: 'Rice', favorite: true }) // prefix, favourite
    await seedFood(db, { name: 'Pasta' }) // no match
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.type(within(dialog).getByRole('searchbox', { name: 'Search your foods' }), 'rice')
    const list = await within(dialog).findByRole('list', { name: 'Search results' })
    // Each row's open button starts with the food name, then "(portion) · kcal" on a second line.
    const names = within(list)
      .getAllByRole('listitem')
      .map((li) => within(li).getAllByRole('button')[0]!.querySelector('span')!.textContent)
    // Rice (favourite) and Rice pudding start with the query; Basmati rice / Wholegrain rice cakes
    // start a word (shorter name first); Licorice only contains it.
    expect(names).toEqual(['Rice', 'Rice pudding', 'Basmati rice', 'Wholegrain rice cakes', 'Licorice'])
    expect(within(dialog).queryByText('Pasta')).toBeNull()
  })
})

describe('Create food', () => {
  it('saves a food with per-100 g numbers and portions, then opens it ready to add', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Create food' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Sourdough')
    await user.type(within(dialog).getByRole('textbox', { name: 'Brand (optional)' }), 'Corner Bakery')
    await user.type(within(dialog).getByRole('textbox', { name: 'Calories per 100 g' }), '250')
    await user.type(within(dialog).getByRole('textbox', { name: 'Protein' }), '9')
    await user.type(within(dialog).getByRole('textbox', { name: 'Carbs' }), '49')
    await user.type(within(dialog).getByRole('textbox', { name: 'Fat' }), '1.2')
    await user.click(within(dialog).getByRole('button', { name: 'Add a portion' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Portion 1 name' }), '1 slice')
    await user.type(within(dialog).getByRole('textbox', { name: 'Grams' }), '45')
    await user.click(within(dialog).getByRole('button', { name: 'Save food' }))

    await waitFor(async () => expect(await db.foods.count()).toBe(1))
    expect((await db.foods.toArray())[0]).toMatchObject({
      name: 'Sourdough', brand: 'Corner Bakery', source: 'user', favorite: false,
      per100g: { kcal: 250, protein: 9, carbs: 49, fat: 1.2 },
      portions: [{ label: '1 slice', grams: 45 }],
    })
    // Lands on the food, defaulted to its first portion: 45 g -> 113 kcal (250 * .45 = 112.5).
    expect(await within(dialog).findByRole('heading', { name: 'Sourdough' })).toBeVisible()
    expect(within(dialog).getByText('Corner Bakery')).toBeVisible()
    expect(within(dialog).getByText('113', { selector: 'p' })).toBeVisible()
    expect(within(dialog).getByRole('button', { name: /^1 slice\s*· 45 g$/, pressed: true })).toBeVisible()
  })

  it('saves once even when Enter is pressed twice before the first save finishes', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Create food' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Toast')
    const kcal = within(dialog).getByRole('textbox', { name: 'Calories per 100 g' })
    await user.type(kcal, '250')
    // Two submits in the same tick: the second must be ignored, not create a twin.
    act(() => {
      fireEvent.submit(kcal.closest('form')!)
      fireEvent.submit(kcal.closest('form')!)
    })
    await within(dialog).findByRole('heading', { name: 'Toast' })
    expect((await db.foods.toArray()).map((f) => f.name)).toEqual(['Toast'])
  })

  it('updates a food once when Save changes is submitted twice', async () => {
    const id = await seedFood(db, { name: 'Porridge', lastUsedAt: 3 })
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(await within(dialog).findByRole('button', { name: /^Porridge/ }))
    await user.click(await within(dialog).findByRole('button', { name: 'Edit' }))
    const kcal = await within(dialog).findByRole('textbox', { name: 'Calories per 100 g' })
    await user.clear(kcal)
    await user.type(kcal, '80')
    let writes = 0
    db.foods.hook('updating', () => {
      writes += 1
    })
    act(() => {
      fireEvent.submit(kcal.closest('form')!)
      fireEvent.submit(kcal.closest('form')!)
    })
    await waitFor(async () => expect((await db.foods.get(id))!.per100g.kcal).toBe(80))
    await within(dialog).findByRole('heading', { name: 'Porridge' })
    expect(writes).toBe(1)
  })

  it('explains what is missing and saves nothing until it is valid', async () => {
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(within(dialog).getByRole('button', { name: 'Create food' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save food' }))
    expect(await within(dialog).findByText('Give the food a name.')).toBeVisible()
    expect(within(dialog).getByText('Add the calories per 100 g.')).toBeVisible()
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Lard')
    await user.type(within(dialog).getByRole('textbox', { name: 'Calories per 100 g' }), '2500')
    expect(await within(dialog).findByText(/top out around 900/)).toBeVisible()
    await user.clear(within(dialog).getByRole('textbox', { name: 'Calories per 100 g' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Calories per 100 g' }), '900')
    await user.click(within(dialog).getByRole('button', { name: 'Add a portion' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Grams' }), '30')
    await user.click(within(dialog).getByRole('button', { name: 'Save food' }))
    expect(await within(dialog).findByText('Name this portion (for example "slice").')).toBeVisible()
    expect(await db.foods.count()).toBe(0)
  })

  it('edits and deletes a food you made, with Undo; logged meals keep their numbers', async () => {
    const id = await seedFood(db, { name: 'Porridge', per100g: { kcal: 70, protein: 2.5, carbs: 12, fat: 1.5 }, lastUsedAt: 3 })
    await seedMeal(db, today(), 'breakfast', [item('Porridge', 175, 250, { foodId: id })])
    const user = userEvent.setup()
    await renderApp('/log')
    const dialog = await openAddFood(user)
    await user.click(await within(dialog).findByRole('button', { name: /^Porridge/ }))
    await user.click(await within(dialog).findByRole('button', { name: 'Edit' }))
    // The editor loads the food first, so wait for the form.
    const kcal = await within(dialog).findByRole('textbox', { name: 'Calories per 100 g' })
    await user.clear(kcal)
    await user.type(kcal, '80')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(async () => expect((await db.foods.get(id))!.per100g.kcal).toBe(80))
    // History is a snapshot: the logged meal still says 175.
    expect((await db.meals.toArray())[0]!.items[0]!.kcal).toBe(175)

    await user.click(await within(dialog).findByRole('button', { name: 'Delete this food' }))
    await waitFor(async () => expect(await db.foods.get(id)).toBeUndefined())
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.foods.get(id))?.name).toBe('Porridge'))
  })
})
