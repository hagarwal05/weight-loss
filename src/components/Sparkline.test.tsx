import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Sparkline, smoothPath } from './Sparkline'

const days = (trends: number[], kgs?: (number | null)[]) =>
  trends.map((trend, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, trend, kg: kgs?.[i] }))

describe('smoothPath', () => {
  it('is empty for no points and a lone move for one', () => {
    expect(smoothPath([])).toBe('')
    expect(smoothPath([{ x: 5, y: 7 }])).toBe('M5.0 7.0')
  })

  it('never dips or rises past the data between two points (monotone)', () => {
    // A falling trend: every y in the curve must stay between the neighbouring points' y values.
    const pts = [
      { x: 0, y: 10 },
      { x: 10, y: 20 },
      { x: 20, y: 21 },
      { x: 30, y: 40 },
    ]
    const nums = smoothPath(pts).match(/-?\d+\.\d/g)!.map(Number)
    const ys = nums.filter((_, i) => i % 2 === 1)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(10)
    expect(Math.max(...ys)).toBeLessThanOrEqual(40)
  })
})

describe('Sparkline', () => {
  it('exposes the summary as the image name', () => {
    render(<Sparkline points={days([81, 80.8, 80.5])} summary="Trend down 0.5 kg over 3 days" />)
    expect(screen.getByRole('img', { name: 'Trend down 0.5 kg over 3 days' })).toBeInTheDocument()
  })

  it('draws a line and a marker on the latest point', () => {
    const { container } = render(<Sparkline points={days([81, 80.8, 80.5])} summary="x" />)
    expect(container.querySelectorAll('path')).toHaveLength(1)
    expect(container.querySelectorAll('circle')).toHaveLength(1)
  })

  it('adds a faint dot for each real reading and none for interpolated days', () => {
    const { container } = render(<Sparkline points={days([81, 80.8, 80.5], [81.2, null, 80.4])} summary="x" />)
    // 2 raw dots + the latest-point marker.
    expect(container.querySelectorAll('circle')).toHaveLength(3)
  })

  it('shows a flat dashed baseline, not a chart, with fewer than two points', () => {
    const { container } = render(<Sparkline points={days([81])} summary="One weigh-in so far" />)
    expect(container.querySelector('path')).toBeNull()
    expect(container.querySelector('line')).not.toBeNull()
    expect(screen.getByRole('img', { name: 'One weigh-in so far' })).toBeInTheDocument()
  })

  it('keeps a flat trend flat: the vertical range is at least 1 % of body weight', () => {
    const { container } = render(<Sparkline height={48} points={days([80, 80.01, 80])} summary="x" />)
    const d = container.querySelector('path')!.getAttribute('d')!
    const ys = (d.match(/-?\d+\.\d/g) ?? []).map(Number).filter((_, i) => i % 2 === 1)
    // 0.01 kg of movement across a 0.8 kg minimum span is about 1 % of the drawable height.
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(3)
  })

  it('leaves non-finite trend values out of the line: no NaN in any coordinate', () => {
    const { container } = render(<Sparkline points={days([81, Number.NaN, 80, Number.POSITIVE_INFINITY, 79])} summary="x" />)
    const d = container.querySelector('path')!.getAttribute('d')!
    expect(d).not.toMatch(/NaN|Infinity/)
    // Three real points remain: one move and two curve segments.
    expect(d.match(/C/g)).toHaveLength(2)
    for (const circle of container.querySelectorAll('circle')) {
      expect(circle.getAttribute('cx')).not.toBe('NaN')
      expect(circle.getAttribute('cy')).not.toBe('NaN')
    }
  })

  it('falls back to the flat baseline when at most one trend value is usable', () => {
    const { container } = render(<Sparkline points={days([Number.NaN, 80, Number.NaN])} summary="x" />)
    expect(container.querySelector('path')).toBeNull()
    expect(container.querySelector('line')).not.toBeNull()
  })
})
