import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HomeChips } from './HomeChips'

const base = { adult: true, band: 'healthy' as const, calibrating: false, readings: 12, streak: 0 }

describe('HomeChips', () => {
  it('speaks the calibration count as words, so "3/7" is never read as a date', () => {
    render(<HomeChips {...base} calibrating readings={3} />)
    const chip = screen.getByText('Calibrating', { exact: false }).closest('li')!
    expect(chip).toHaveTextContent('Calibrating 3/7')
    // The visual "3/7" is hidden from assistive tech and replaced by a phrase.
    expect(within(chip).getByText('3/7')).toHaveAttribute('aria-hidden', 'true')
    expect(within(chip).getByText(/3 of 7 weigh-ins/)).toHaveClass('sr-only')
  })

  it('clamps the shown count at 7 and never goes negative', () => {
    const { rerender } = render(<HomeChips {...base} calibrating readings={40} />)
    expect(screen.getByText('7/7')).toBeInTheDocument()
    rerender(<HomeChips {...base} calibrating readings={-2} />)
    expect(screen.getByText('0/7')).toBeInTheDocument()
  })

  it('shows no calibrating chip once calibrated, and the streak in words', () => {
    render(<HomeChips {...base} streak={1} />)
    expect(screen.queryByText('Calibrating', { exact: false })).toBeNull()
    expect(screen.getByText(/logging streak/).closest('li')).toHaveTextContent('1 day')
  })

  it('shows the state chip as words for an adult, and never for anyone not confirmed as one', () => {
    const { rerender } = render(<HomeChips {...base} band="healthy" />)
    expect(screen.getByText('Feeling good')).toBeInTheDocument()
    rerender(<HomeChips {...base} band="obese2" />)
    expect(screen.getByText('Carrying extra')).toBeInTheDocument()
    rerender(<HomeChips {...base} adult={false} band="healthy" />)
    expect(screen.queryByText('Feeling good')).toBeNull()
  })
})
