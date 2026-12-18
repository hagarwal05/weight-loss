import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BACKGROUNDS } from '@/avatar'
import { HeroBackdrop, TUNED_BACKDROPS, backdropSwatch } from './HeroBackdrop'

// vitest runs with css:false, which blanks even a ?raw import of a stylesheet, so read the file itself.
// process.getBuiltinModule because the app tsconfig deliberately has no Node types (see src/test/db.ts).
const fs = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process?.getBuiltinModule?.('node:fs') as
  | { readFileSync(path: string, encoding: 'utf8'): string }
  | undefined
// vitest's cwd is the project root.
const css = fs?.readFileSync('src/features/home/home.css', 'utf8') ?? ''

describe('HeroBackdrop', () => {
  it('has a hand-tuned light and dark pair for every picked backdrop, so what you pick looks the same in the editor and on Home', () => {
    expect(css.length).toBeGreaterThan(500)
    const picked = BACKGROUNDS.filter((option) => option.stops)
    expect([...TUNED_BACKDROPS].sort()).toEqual(picked.map((option) => option.id).sort())
    const dark = css.slice(css.indexOf('@media (prefers-color-scheme: dark) {\n  :root'))
    for (const option of picked) {
      const [top, bottom] = option.stops!
      // light pair mirrors the palette (lower-cased hex), dark pair is tuned and different
      expect(css).toContain(`--bg-${option.id}-1: ${top.toLowerCase()};`)
      expect(css).toContain(`--bg-${option.id}-2: ${bottom.toLowerCase()};`)
      expect(dark).toMatch(new RegExp(`--bg-${option.id}-1: oklch\\(`))
      expect(dark).toMatch(new RegExp(`--bg-${option.id}-2: oklch\\(`))
    }
  })

  it('tags a picked backdrop with its id and leaves the time-of-day gradient untagged', () => {
    const { container, rerender } = render(<HeroBackdrop background="lavender" period="day" />)
    const hero = container.firstElementChild as HTMLElement
    expect(hero.dataset.bg).toBe('lavender')
    expect(hero).toHaveAttribute('data-custom')
    // Tuned ids take their colours from the stylesheet, so no inline stops fight the dark pair.
    expect(hero.style.getPropertyValue('--stop-top')).toBe('')
    rerender(<HeroBackdrop background="default" period="day" />)
    expect(hero.dataset.bg).toBeUndefined()
    expect(hero).not.toHaveAttribute('data-custom')
  })

  it('draws the editor swatch from the same variables as the hero', () => {
    expect(backdropSwatch('lavender', ['#E9E1F7', '#D3C6EE'])).toBe('linear-gradient(135deg, var(--bg-lavender-1) 50%, var(--bg-lavender-2) 50%)')
    expect(backdropSwatch('future', ['#111111', '#222222'])).toBe('linear-gradient(135deg, #111111 50%, #222222 50%)')
  })
})
