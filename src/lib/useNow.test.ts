import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNow } from './useNow'

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 15, 23, 59, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('rolls over at local midnight while the app stays open', () => {
    const { result } = renderHook(() => useNow())
    expect(result.current.getDate()).toBe(15)
    act(() => {
      vi.advanceTimersByTime(61_000)
    })
    expect(result.current.getDate()).toBe(16)
    expect(result.current.getHours()).toBe(0)
  })

  it('refreshes when the app comes back to the foreground', () => {
    const { result } = renderHook(() => useNow())
    vi.setSystemTime(new Date(2026, 11, 17, 8, 30, 0)) // background: timers stop firing on iOS
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current.getDate()).toBe(17)
  })
})
