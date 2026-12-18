import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LONG_PRESS_MS, useLongPress } from './useLongPress'

function Pressable({ onTap, onLongPress }: { onTap: () => void; onLongPress: () => void }) {
  const handlers = useLongPress({ onTap, onLongPress })
  return <button {...handlers}>press me</button>
}

const down = (el: Element, x = 20, y = 20) => fireEvent.pointerDown(el, { pointerId: 1, pointerType: 'touch', clientX: x, clientY: y, button: 0 })

describe('useLongPress', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup() {
    const onTap = vi.fn()
    const onLongPress = vi.fn()
    render(<Pressable onTap={onTap} onLongPress={onLongPress} />)
    return { button: screen.getByRole('button'), onTap, onLongPress }
  }

  it('a quick press is a tap, not a hold', () => {
    const { button, onTap, onLongPress } = setup()
    down(button)
    vi.advanceTimersByTime(LONG_PRESS_MS - 100)
    fireEvent.pointerUp(button, { pointerId: 1 })
    fireEvent.click(button)
    vi.advanceTimersByTime(1000)
    expect(onTap).toHaveBeenCalledTimes(1)
    expect(onLongPress).not.toHaveBeenCalled()
  })

  it('holding fires once and swallows the click that follows', () => {
    const { button, onTap, onLongPress } = setup()
    down(button)
    vi.advanceTimersByTime(LONG_PRESS_MS + 10)
    expect(onLongPress).toHaveBeenCalledTimes(1)
    fireEvent.pointerUp(button, { pointerId: 1 })
    fireEvent.click(button)
    expect(onTap).not.toHaveBeenCalled()
    // The next, separate press is a normal tap again.
    down(button)
    fireEvent.pointerUp(button, { pointerId: 1 })
    fireEvent.click(button)
    expect(onTap).toHaveBeenCalledTimes(1)
    expect(onLongPress).toHaveBeenCalledTimes(1)
  })

  it('moving the finger away cancels the hold (it was a scroll)', () => {
    const { button, onLongPress } = setup()
    down(button, 20, 20)
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 20, clientY: 48 })
    vi.advanceTimersByTime(LONG_PRESS_MS + 100)
    expect(onLongPress).not.toHaveBeenCalled()
  })

  it('a small wobble does not cancel it', () => {
    const { button, onLongPress } = setup()
    down(button, 20, 20)
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 23, clientY: 24 })
    vi.advanceTimersByTime(LONG_PRESS_MS + 10)
    expect(onLongPress).toHaveBeenCalledTimes(1)
  })

  it('pointercancel (iOS takes over for scrolling) cancels the hold', () => {
    const { button, onLongPress } = setup()
    down(button)
    fireEvent.pointerCancel(button, { pointerId: 1 })
    vi.advanceTimersByTime(LONG_PRESS_MS + 100)
    expect(onLongPress).not.toHaveBeenCalled()
  })

  it('a context menu (right-click, Android long-press) counts once, with the native menu suppressed', () => {
    const { button, onLongPress } = setup()
    const allowed = fireEvent.contextMenu(button)
    expect(allowed).toBe(false)
    expect(onLongPress).toHaveBeenCalledTimes(1)
    // Android: pointerdown timer + contextmenu must not double fire.
    down(button)
    vi.advanceTimersByTime(LONG_PRESS_MS + 10)
    fireEvent.contextMenu(button)
    expect(onLongPress).toHaveBeenCalledTimes(2)
  })

  it('keyboard activation (a bare click) is a tap', () => {
    const { button, onTap } = setup()
    fireEvent.click(button)
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it('does not fire after unmount', () => {
    const onLongPress = vi.fn()
    const { unmount } = render(<Pressable onTap={vi.fn()} onLongPress={onLongPress} />)
    down(screen.getByRole('button'))
    unmount()
    vi.advanceTimersByTime(LONG_PRESS_MS + 100)
    expect(onLongPress).not.toHaveBeenCalled()
  })
})
