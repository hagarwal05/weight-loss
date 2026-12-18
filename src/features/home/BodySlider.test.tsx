import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { BodySlider, describeBuild, describeProportion } from './BodySlider'

function Harness({ initial = 0, disabled = false }: { initial?: number; disabled?: boolean }) {
  const [value, setValue] = useState(initial)
  return (
    <BodySlider
      label="Hips"
      minLabel="Narrower"
      maxLabel="Wider"
      value={value}
      min={-1}
      max={1}
      step={0.05}
      largeStep={0.25}
      onChange={setValue}
      describe={(v) => describeProportion(v, 'narrower', 'wider')}
      disabled={disabled}
      hint="A hint"
    />
  )
}

describe('<BodySlider>', () => {
  it('is a named slider with its value in words and its hint attached', () => {
    render(<Harness />)
    const slider = screen.getByRole('slider', { name: 'Hips' })
    expect(slider).toHaveAttribute('aria-valuetext', 'average')
    expect(slider).toHaveAccessibleDescription('A hint')
    expect(screen.getByText('Narrower')).toBeInTheDocument()
    expect(screen.getByText('Wider')).toBeInTheDocument()
  })

  it('steps with the arrow keys, jumps with Page keys, and reaches both ends with Home and End', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    const slider = screen.getByRole('slider', { name: 'Hips' })
    slider.focus()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(slider).toHaveValue('0.1')
    await user.keyboard('{PageUp}')
    expect(slider).toHaveValue('0.35')
    expect(slider).toHaveAttribute('aria-valuetext', 'a little wider')
    await user.keyboard('{End}')
    expect(slider).toHaveAttribute('aria-valuetext', 'much wider')
    await user.keyboard('{Home}')
    expect(slider).toHaveAttribute('aria-valuetext', 'much narrower')
  })

  it('cannot be moved while disabled', async () => {
    render(<Harness disabled initial={0} />)
    const slider = screen.getByRole('slider', { name: 'Hips' })
    expect(slider).toBeDisabled()
    await userEvent.setup().keyboard('{ArrowRight}')
    expect(slider).toHaveValue('0')
  })

  it('opts out of the sheet swipe so a sideways drag stays with the slider', () => {
    render(<Harness />)
    expect(screen.getByRole('slider', { name: 'Hips' }).closest('[data-base-ui-swipe-ignore]')).not.toBeNull()
  })
})

describe('slider wording', () => {
  it('describes a proportion in plain words, never as a number', () => {
    expect(describeProportion(0, 'shorter', 'taller')).toBe('average')
    expect(describeProportion(0.05, 'shorter', 'taller')).toBe('average')
    expect(describeProportion(0.25, 'shorter', 'taller')).toBe('a little taller')
    expect(describeProportion(-0.25, 'shorter', 'taller')).toBe('a little shorter')
    expect(describeProportion(0.5, 'narrower', 'broader')).toBe('broader')
    expect(describeProportion(1, 'narrower', 'broader')).toBe('much broader')
    expect(describeProportion(-1, 'narrower', 'broader')).toBe('much narrower')
  })

  it('describes the build nudge in plain words with no judgement attached to either end', () => {
    expect(describeBuild(0)).toBe('as your weight suggests')
    expect(describeBuild(1)).toBe('a little fuller')
    expect(describeBuild(-1)).toBe('a little slimmer')
    expect(describeBuild(2.5)).toBe('noticeably fuller')
    expect(describeBuild(-5)).toBe('much slimmer')
    for (let v = -5; v <= 5; v += 0.5) expect(describeBuild(v)).not.toMatch(/fat|obese|overweight|skinny|thin\b/i)
  })
})

describe('<BodySlider> on a touch screen', () => {
  it('lets only the thumb take a press: the track row ignores pointers so a swipe over it scrolls the sheet', () => {
    render(<Harness />)
    const thumb = screen.getByRole('slider', { name: 'Hips' }).closest('[data-index]') as HTMLElement
    const control = thumb.parentElement as HTMLElement
    expect(control.className).toContain('pointer-events-none')
    expect(control.className).not.toContain('touch-none')
    expect(thumb.className).toContain('pointer-events-auto')
    expect(thumb.className).toContain('touch-none')
    expect(thumb.className).toContain('after:-inset-2')
  })

  it('reports focus and blur so the editor can echo the active slider', async () => {
    const calls: boolean[] = []
    render(
      <BodySlider label="Hips" minLabel="Narrower" maxLabel="Wider" value={0} min={-1} max={1} step={0.05} onChange={() => {}} describe={() => 'average'} onActiveChange={(on) => calls.push(on)} />,
    )
    const slider = screen.getByRole('slider', { name: 'Hips' })
    slider.focus()
    expect(calls).toEqual([true])
    slider.blur()
    expect(calls).toEqual([true, false])
  })

  it('scrolls its whole block into view when it is reached by keyboard, so the label comes with the thumb', async () => {
    const scrolled: ScrollIntoViewOptions[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (options?: boolean | ScrollIntoViewOptions) {
      scrolled.push((typeof options === 'object' ? options : {}) as ScrollIntoViewOptions)
    }
    try {
      render(<Harness />)
      screen.getByRole('slider', { name: 'Hips' }).focus()
      expect(scrolled).toEqual([{ block: 'nearest' }])
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('does not scroll under a finger that is dragging', async () => {
    const scrolled: unknown[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = () => void scrolled.push(1)
    try {
      render(<Harness />)
      const thumbWrap = screen.getByRole('slider', { name: 'Hips' }).closest('[data-index]') as HTMLElement
      await userEvent.setup({ pointerEventsCheck: 0 }).pointer({ target: thumbWrap, keys: '[MouseLeft>]' })
      expect(scrolled).toEqual([])
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('describes an extra paused-explanation id together with the hint', () => {
    render(
      <>
        <p id="why">Paused for a while.</p>
        <BodySlider label="Hips" minLabel="Narrower" maxLabel="Wider" value={0} min={-1} max={1} step={0.05} onChange={() => {}} describe={() => 'average'} hint="A hint" describedBy="why" disabled />
      </>,
    )
    expect(screen.getByRole('slider', { name: 'Hips' })).toHaveAccessibleDescription('A hint Paused for a while.')
  })
})
