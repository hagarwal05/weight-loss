import { act, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useKeepFieldVisible, useStageFocus } from './focus'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useKeepFieldVisible', () => {
  function Form({ inset }: { inset: number }) {
    const keep = useKeepFieldVisible(inset)
    return (
      <div onFocusCapture={keep.onFocusCapture}>
        <input aria-label="hint" />
        <button>Analyze</button>
      </div>
    )
  }

  it('brings a focused text field to the middle once the keyboard has animated in', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { getByLabelText } = render(<Form inset={0} />)
    act(() => getByLabelText('hint').focus())
    expect(scroll).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(scroll).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
  })

  it('does it again when the keyboard height arrives, because the raised footer shrinks the scroll area without moving it', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { getByLabelText, rerender } = render(<Form inset={0} />)
    act(() => getByLabelText('hint').focus())
    act(() => {
      vi.advanceTimersByTime(400)
    })
    scroll.mockClear()
    rerender(<Form inset={336} />)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(scroll).toHaveBeenCalledWith({ block: 'center' })
  })

  it('ignores buttons and other non-text targets', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { getByRole } = render(<Form inset={0} />)
    act(() => getByRole('button').focus())
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(scroll).not.toHaveBeenCalled()
  })

  it('does not scroll to a field that lost focus in the meantime', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { getByLabelText } = render(<Form inset={0} />)
    const field = getByLabelText('hint')
    act(() => field.focus())
    fireEvent.blur(field)
    act(() => field.blur())
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(scroll).not.toHaveBeenCalled()
  })
})

describe('useStageFocus', () => {
  it('leaves the first render alone (the dialog already placed focus) and focuses the new stage after a change', () => {
    const target = document.createElement('div')
    target.tabIndex = -1
    document.body.append(target)
    const { result, rerender } = renderHook(({ stage }) => useStageFocus<HTMLDivElement>(stage), { initialProps: { stage: 'input' } })
    result.current.current = target
    expect(document.activeElement).not.toBe(target)
    rerender({ stage: 'input' })
    expect(document.activeElement).not.toBe(target)
    rerender({ stage: 'analyzing' })
    expect(document.activeElement).toBe(target)
    target.remove()
  })
})
