import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AvatarFigure, type FigureArgs } from './Figure'
import { DEFAULT_AVATAR_LOOK } from './config'
import { resolveLook } from './palettes'
import { figureArgs } from './render'

const args = (over: Partial<Parameters<typeof resolveLook>[0]>, m = 0): FigureArgs =>
  ({ ...figureArgs({ bmi: 28, m, look: resolveLook({ ...DEFAULT_AVATAR_LOOK, ...over }), healthStyle: 'vitality', idPrefix: 'm-' }), eyeOpenness: undefined })

describe('memoised body layers', () => {
  it('keep the very same DOM nodes when only the mood changes, and rebuild them when a proportion changes', () => {
    const { container, rerender } = render(<svg><AvatarFigure {...args({ height: 0.3, hips: 0.5 })} /></svg>)
    const torso = container.querySelector('[data-part="torso"]')
    const lower = container.querySelector('[data-part="lower-body"]')
    const legPath = lower?.querySelector('path[fill="#4476b7"]')?.getAttribute('d')
    expect(torso).not.toBeNull()
    expect(legPath).toBeTruthy()

    rerender(<svg><AvatarFigure {...args({ height: 0.3, hips: 0.5 }, -0.8)} /></svg>)
    expect(container.querySelector('[data-part="torso"]')).toBe(torso)
    expect(container.querySelector('[data-part="lower-body"]')).toBe(lower)

    rerender(<svg><AvatarFigure {...args({ height: 0.3, hips: 0.6 })} /></svg>)
    expect(container.querySelector('[data-part="lower-body"]')?.querySelector('path[fill="#4476b7"]')?.getAttribute('d')).not.toBe(legPath)
  })
})
