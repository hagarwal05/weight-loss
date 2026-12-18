import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SpeechBubble } from './SpeechBubble'

describe('SpeechBubble', () => {
  it('is a polite live region carrying the line', () => {
    render(<SpeechBubble text="Nice! Trend's down 0.3 kg this week." />)
    expect(screen.getByRole('status')).toHaveTextContent("Nice! Trend's down 0.3 kg this week.")
  })

  it('while pending renders no live region and no text, but keeps its height so nothing jumps', () => {
    const { container } = render(<SpeechBubble text="Welcome! Log anything to wake me up." pending />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(container.textContent?.trim()).toBe('')
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('p')).not.toBeNull()
  })
})
