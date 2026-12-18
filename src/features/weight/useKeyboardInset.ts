import { useEffect, useState } from 'react'

const isTextEntry = (el: Element | null): boolean =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement

/**
 * How many px of the layout viewport the on-screen keyboard covers (0 when it is closed). iOS Safari
 * does not resize the layout viewport for the keyboard, so a bottom-anchored button would sit behind
 * it; callers lift that button by this much. Only counted while a text field has focus, so the
 * collapsing URL bar and pinch-zoom never read as a keyboard.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop
      setInset(isTextEntry(document.activeElement) && covered > 80 ? Math.round(covered) : 0)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', update)
    }
  }, [])
  return inset
}
