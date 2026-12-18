import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { OptionRow } from './OptionRow'

const options = Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, label: `Option ${i}` }))

// jsdom has no layout: give every button a 100 px slot so centring has real numbers to work with.
const original = Object.getOwnPropertyDescriptors(HTMLElement.prototype)
function fakeLayout() {
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get() { return (Array.from(this.parentElement?.children ?? []).indexOf(this)) * 100 } })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 90 } })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 300 } })
}
afterEach(() => {
  for (const key of ['offsetLeft', 'offsetWidth', 'clientWidth'] as const) {
    if (original[key]) Object.defineProperty(HTMLElement.prototype, key, original[key])
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key]
  }
})

const row = () => screen.getByRole('button', { name: 'Option 0' }).parentElement as HTMLElement
const props = { label: 'Hair', value: '', options, onSelect: () => {} }

describe('OptionRow centring', () => {
  it('starts with the selected option centred', () => {
    fakeLayout()
    render(<OptionRow {...props} selected="o7" />)
    // slot 7 starts at 700, is 90 wide, in a 300 wide row: 700 - (300 - 90) / 2
    expect(row().scrollLeft).toBe(595)
  })

  it('waits for the stored look, then centres the option that arrived (not the default it started with)', () => {
    fakeLayout()
    const { rerender } = render(<OptionRow {...props} selected="o0" ready={false} />)
    expect(row().scrollLeft).toBe(0)
    rerender(<OptionRow {...props} selected="o7" ready />)
    expect(row().scrollLeft).toBe(595)
  })

  it('does not yank the row under the finger when the user picks something else', () => {
    fakeLayout()
    const { rerender } = render(<OptionRow {...props} selected="o2" />)
    const el = row()
    el.scrollLeft = 40
    rerender(<OptionRow {...props} selected="o8" />)
    expect(el.scrollLeft).toBe(40)
  })
})
