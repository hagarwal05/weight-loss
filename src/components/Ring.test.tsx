import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Ring, ringLabel } from './Ring'

describe('ringLabel', () => {
  it('says calories and remaining, with thousands separators', () => {
    expect(ringLabel(1240, 1800)).toBe('1,240 of 1,800 calories, 560 remaining')
  })

  it('says how far over when over budget', () => {
    expect(ringLabel(1920, 1800)).toBe('1,920 of 1,800 calories, 120 over')
  })

  it('has a sensible sentence without a target', () => {
    expect(ringLabel(300, null)).toBe('300 calories logged, no daily target set')
    expect(ringLabel(300, 0)).toBe('300 calories logged, no daily target set')
  })

  it('treats bad numbers as zero rather than printing NaN', () => {
    expect(ringLabel(Number.NaN, 1800)).toBe('0 of 1,800 calories, 1,800 remaining')
  })
})

describe('Ring', () => {
  it('is a progressbar named by the sentence, with value, max and text', () => {
    render(<Ring value={1240} target={1800} />)
    const bar = screen.getByRole('progressbar', { name: '1,240 of 1,800 calories, 560 remaining' })
    expect(bar).toHaveAttribute('aria-valuenow', '1240')
    expect(bar).toHaveAttribute('aria-valuemax', '1800')
    expect(bar).toHaveAttribute('aria-valuetext', '1,240 of 1,800 calories, 560 remaining')
  })

  it('shows what is left in the middle', () => {
    render(<Ring value={1240} target={1800} />)
    expect(screen.getByText('560')).toBeInTheDocument()
    expect(screen.getByText('left')).toBeInTheDocument()
  })

  it('over budget: a "+120" label and an ink second lap, never a red one', () => {
    const { container } = render(<Ring value={1920} target={1800} />)
    expect(screen.getByText('+120')).toBeInTheDocument()
    const bar = screen.getByRole('progressbar')
    // The value stops at the target; the overshoot is carried by the label and the lap.
    expect(bar).toHaveAttribute('aria-valuenow', '1800')
    const circles = [...container.querySelectorAll('circle')]
    expect(circles.some((c) => c.getAttribute('class')?.includes('text-foreground'))).toBe(true)
    expect(container.innerHTML).not.toMatch(/(?:text|stroke|fill|bg)-(?:destructive|red)/)
    const lap = circles.find((c) => c.getAttribute('class')?.includes('text-foreground'))
    // 120 over a 1800 target = 6.67% of a second lap.
    expect(Number((lap as SVGCircleElement).style.strokeDashoffset)).toBeCloseTo(100 - (120 / 1800) * 100, 1)
  })

  it('exactly on target is full, not over', () => {
    const { container } = render(<Ring value={1800} target={1800} />)
    expect(screen.queryByText(/^\+/)).toBeNull()
    const lap = [...container.querySelectorAll('circle')].find((c) => c.getAttribute('class')?.includes('text-foreground'))
    expect(Number((lap as SVGCircleElement).style.strokeDashoffset)).toBe(100)
    expect((lap as SVGCircleElement).style.opacity).toBe('0')
  })

  it('animates over 400 ms and turns the transition off for reduced motion', () => {
    const { container } = render(<Ring value={900} target={1800} />)
    const fill = container.querySelector('circle[pathLength="100"]')
    expect(fill?.getAttribute('class')).toContain('duration-[400ms]')
    expect(fill?.getAttribute('class')).toContain('motion-reduce:transition-none')
  })

  it('without a target it reports what was logged and draws no progress arc', () => {
    const { container } = render(<Ring value={450} target={null} />)
    expect(screen.getByRole('progressbar', { name: '450 calories logged, no daily target set' })).not.toHaveAttribute('aria-valuemax')
    expect(container.querySelectorAll('circle[pathLength="100"]')).toHaveLength(0)
    expect(screen.getByText('kcal')).toBeInTheDocument()
  })

  it('lets the caller replace the label', () => {
    render(<Ring value={100} target={200} label="Today's calories" />)
    expect(screen.getByRole('progressbar', { name: "Today's calories" })).toBeInTheDocument()
  })
})
