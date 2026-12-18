/**
 * Focus and keyboard helpers for the AI sheets. Each stage (input, analyzing, draft, error) is a new
 * tree, so the control that was focused unmounts and focus falls to <body>, which leaves a
 * VoiceOver user on the page behind the sheet. These put it back on something that says where they are.
 */
import { useEffect, useRef, type FocusEvent, type RefObject } from 'react'

export const focusQuietly = (el: HTMLElement | null | undefined): void => el?.focus({ preventScroll: true })

/**
 * A ref for the element that announces the current stage. Attach it to a `tabIndex={-1}` element at the
 * top of each stage; when the stage changes (not on the first render, where the dialog already placed
 * focus) focus moves there, so VoiceOver reads the new stage instead of dropping to <body>.
 */
export function useStageFocus<T extends HTMLElement>(stage: string): RefObject<T | null> {
  const ref = useRef<T | null>(null)
  const previous = useRef(stage)
  useEffect(() => {
    if (previous.current === stage) return
    previous.current = stage
    focusQuietly(ref.current)
  }, [stage])
  return ref
}

const isTextEntry = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement

/**
 * iOS leaves a focused field under the keyboard, and lifting the sticky button by the keyboard height
 * shrinks the scroll area without moving it, so a field low in the list ends up behind that button.
 * Once the keyboard has animated in (and again when its height changes) bring the field to the middle.
 */
export function useKeepFieldVisible(keyboardInset: number): { onFocusCapture(event: FocusEvent<HTMLElement>): void } {
  useEffect(() => {
    if (keyboardInset <= 0) return
    const timer = window.setTimeout(() => {
      const el = document.activeElement
      if (isTextEntry(el) && el.isConnected) el.scrollIntoView?.({ block: 'center' })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [keyboardInset])

  return {
    onFocusCapture(event) {
      const el = event.target
      if (!isTextEntry(el)) return
      window.setTimeout(() => {
        if (el.isConnected && document.activeElement === el) el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      }, 320)
    },
  }
}
