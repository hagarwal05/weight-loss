import { renderToStaticMarkup } from 'react-dom/server'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AvatarView } from './AvatarView'
import { AVATAR_HEIGHT, AVATAR_VIEWBOX } from './Figure'
import { figureHeight } from './body/proportions'
import { BODY_BASES, CHEST_SHAPES, type AvatarLook } from './config'

const viewBoxOf = (html: string): number[] => (/viewBox="([^"]+)"/.exec(html)?.[1] ?? '').split(' ').map(Number)

describe('<AvatarView> with body proportions', () => {
  it('renders every combination without a NaN, undefined or broken path', () => {
    // Slider ends + a mid value on every axis, both chests, all bases and BMIs across the range: 1,440 renders.
    const ends = [-1, 0, 0.37, 1]
    let count = 0
    for (const bodyBase of BODY_BASES) {
      for (const chest of CHEST_SHAPES) {
        for (const height of ends) {
          for (const shoulders of [-1, 1]) {
            for (const hips of ends) {
              for (const build of [-5, 5]) {
                for (const bmi of [16, 25, 40]) {
                  const look: Partial<AvatarLook> = { bodyBase, chest, height, shoulders, hips, build }
                  const html = renderToStaticMarkup(<AvatarView bmi={bmi} m={0} look={look} idPrefix="t-" animate={false} />)
                  expect(html).not.toMatch(/NaN|undefined|Infinity/)
                  count++
                }
              }
            }
          }
        }
      }
    }
    expect(count).toBe(BODY_BASES.length * CHEST_SHAPES.length * ends.length * 2 * ends.length * 2 * 3)
  }, 30_000)

  it('keeps the default viewBox and AVATAR_* exports at the default proportions', () => {
    expect(AVATAR_VIEWBOX).toBe('0 0 1000 2730')
    expect(AVATAR_HEIGHT).toBe(2730)
    expect(viewBoxOf(renderToStaticMarkup(<AvatarView bmi={25} m={0} idPrefix="t-" animate={false} />))).toEqual([0, 0, 1000, 2730])
  })

  it('makes the viewBox follow the height slider, and the backdrop rect with it', () => {
    for (const height of [-1, -0.5, 0.5, 1]) {
      const html = renderToStaticMarkup(<AvatarView bmi={25} m={0} look={{ height, background: 'mint' }} idPrefix="t-" animate={false} />)
      const h = figureHeight({ height })
      expect(viewBoxOf(html)).toEqual([0, 0, 1000, h])
      expect(html).toContain(`height="${h}" rx="90"`)
    }
  })

  it('does not scale or move the head: its markup is identical at any proportions', () => {
    const head = (look: Partial<AvatarLook>) => {
      const html = renderToStaticMarkup(<AvatarView bmi={30} m={0.3} look={look} idPrefix="t-" animate={false} />)
      return html.slice(html.indexOf('data-part="figure"'), html.indexOf('data-part="lower-body"'))
    }
    expect(head({ height: 1, shoulders: 1, hips: 1, chest: 'bust' })).toBe(head({}))
  })

  it('draws the bust contour only for chest "bust", clipped inside the tee group', () => {
    const flat = renderToStaticMarkup(<AvatarView bmi={25} m={0} idPrefix="t-" animate={false} />)
    const bust = renderToStaticMarkup(<AvatarView bmi={25} m={0} look={{ chest: 'bust' }} idPrefix="t-" animate={false} />)
    expect(flat).not.toContain('data-part="bust"')
    expect(bust).toContain('data-part="bust"')
    // It sits inside the group clipped to the tee, so it can never leave the silhouette.
    const host = document.createElement('div')
    host.innerHTML = bust
    expect(host.querySelector('[data-part="bust"]')?.parentElement?.getAttribute('clip-path')).toBe('url(#t-cp-tee)')
  })

  it('is deterministic: the same props give the same markup', () => {
    const look = { height: 0.3, hips: -0.6, chest: 'bust' as const, build: 2 }
    const a = renderToStaticMarkup(<AvatarView bmi={31} m={0.2} look={look} idPrefix="t-" animate={false} />)
    expect(renderToStaticMarkup(<AvatarView bmi={31} m={0.2} look={{ ...look }} idPrefix="t-" animate={false} />)).toBe(a)
  })

  it('shape follows build but the health look follows the real BMI (the skin filter and sweat stay)', () => {
    const at = (build: number) => renderToStaticMarkup(<AvatarView bmi={40} m={0} look={{ build }} idPrefix="t-" animate={false} />)
    const slim = at(-5)
    const plain = at(0)
    expect(slim).not.toBe(plain)
    const filterOf = (html: string) => /<filter[^>]*>[\s\S]*?<\/filter>/.exec(html)?.[0]
    expect(filterOf(slim)).toBeDefined()
    expect(filterOf(slim)).toBe(filterOf(plain))
    expect(slim.includes('<ellipse') || slim.includes('sweat')).toBe(plain.includes('<ellipse') || plain.includes('sweat'))
  })

  it('re-renders to the new viewBox when only the proportions change', () => {
    const { container, rerender } = render(<AvatarView bmi={25} m={0} animate={false} idPrefix="t-" />)
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 1000 2730')
    rerender(<AvatarView bmi={25} m={0} animate={false} idPrefix="t-" look={{ height: 1 }} />)
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe(`0 0 1000 ${figureHeight({ height: 1 })}`)
  })
})
