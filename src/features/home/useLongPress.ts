import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

export const LONG_PRESS_MS = 450
/** A finger drifting further than this (px) is a scroll or a swipe, not a press. */
export const LONG_PRESS_MOVE_TOLERANCE = 10

export interface LongPressOptions {
  onTap: () => void
  onLongPress: () => void
  delay?: number
}

/**
 * Tap vs press-and-hold on one element (the Home avatar: tap = say hi, hold = edit). Taps come
 * from `click`, so keyboard Enter/Space still work; the click that follows a hold is swallowed. A
 * right-click / Android long-press `contextmenu` counts as a hold too, and its native menu is
 * suppressed. Needs `touch-action: manipulation` on the element so iOS doesn't start a callout.
 */
export function useLongPress({ onTap, onLongPress, delay = LONG_PRESS_MS }: LongPressOptions) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const latest = useRef({ onTap, onLongPress })
  useEffect(() => {
    latest.current = { onTap, onLongPress }
  })

  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }, [])
  useEffect(() => clear, [clear])

  const onPointerDown = useCallback(
    (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      fired.current = false
      start.current = { x: event.clientX, y: event.clientY }
      clear()
      timer.current = setTimeout(() => {
        timer.current = null
        fired.current = true
        latest.current.onLongPress()
      }, delay)
    },
    [clear, delay],
  )

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      const from = start.current
      if (!from || timer.current === null) return
      const moved = Math.hypot(event.clientX - from.x, event.clientY - from.y)
      if (moved > LONG_PRESS_MOVE_TOLERANCE) clear()
    },
    [clear],
  )

  const onClick = useCallback((event: MouseEvent) => {
    if (fired.current) {
      fired.current = false
      event.preventDefault()
      return
    }
    latest.current.onTap()
  }, [])

  const onContextMenu = useCallback(
    (event: MouseEvent) => {
      event.preventDefault()
      if (fired.current) return
      clear()
      fired.current = true
      latest.current.onLongPress()
    },
    [clear],
  )

  return { onPointerDown, onPointerMove, onPointerUp: clear, onPointerCancel: clear, onClick, onContextMenu }
}
