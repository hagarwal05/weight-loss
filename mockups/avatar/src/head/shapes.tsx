/**
 * Shape data + renderer for the forked Bean Heads parts.
 *
 * Upstream parts read colours from ThemeContext. Here every part is plain data whose colours are
 * semantic tokens, resolved from BeanHead props at render time, so a style can change skin, hair,
 * outline colour/width (including width 0) and apply a skin-only filter without touching parts.
 */
import React from 'react'
import type { ColorPair } from './theme'

/** Fill tokens. */
export type FillToken =
  | 'skin' // skin.base (health filter applies)
  | 'skinShadow' // skin.shadow (health filter applies)
  | 'hair'
  | 'hairShadow'
  | 'hairLine' // hair linework (strands, sideburn ticks): outline colour; dropped when outlines are off
  | 'hat'
  | 'hatShadow'
  | 'hatLine' // hat linework: outline colour; hat shadow when outlines are off
  | 'ink' // facial-feature ink (pupils, brows, stubble dots, glasses)
  | 'white'
  | 'tongue'
  | 'shade' // black at the shape's opacity (upstream relies on the SVG default fill here)
  | 'none'

/** Stroke tokens. `outline` scales with outline.width (0 removes it); `ink` with ink.width. */
export type StrokeToken = 'outline' | 'ink' | 'hatShadow'

export interface Shape {
  tag?: 'path' | 'circle' | 'rect' | 'line'
  d?: string
  cx?: number
  cy?: number
  r?: number
  x?: number
  y?: number
  width?: number
  height?: number
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  fill: FillToken
  stroke?: StrokeToken
  /** Upstream stroke width in head units (12 for outlines). */
  sw?: number
  opacity?: number
  fillRule?: 'evenodd' | 'nonzero'
  cap?: 'round' | 'square' | 'butt'
  /** Upstream `{!hasHat && …}`: omitted when a hat is worn (e.g. the bun). */
  unlessHat?: boolean
}

export interface HairPart {
  back: Shape[]
  front: Shape[]
  /** Upstream hat scale for this hair style (1.12 for big hair, 0 hides the hat). Default 1. */
  hatScale?: number
}

export interface HatPart {
  back: Shape[]
  front: Shape[]
}

export interface Palette {
  skin: ColorPair
  hair: ColorPair
  hat: ColorPair
  outlineColor: string
  outlineWidth: number
  inkColor: string
  inkWidth: number
  white: string
  tongue: string
  hasHat: boolean
  skinFilterId?: string
}

export const UPSTREAM_OUTLINE_WIDTH = 12

export function resolveFill(t: FillToken, p: Palette): string {
  switch (t) {
    case 'skin':
      return p.skin.base
    case 'skinShadow':
      return p.skin.shadow
    case 'hair':
      return p.hair.base
    case 'hairShadow':
      return p.hair.shadow
    case 'hairLine':
      return p.outlineWidth > 0 ? p.outlineColor : 'none'
    case 'hat':
      return p.hat.base
    case 'hatShadow':
      return p.hat.shadow
    case 'hatLine':
      return p.outlineWidth > 0 ? p.outlineColor : p.hat.shadow
    case 'ink':
      return p.inkColor
    case 'white':
      return p.white
    case 'tongue':
      return p.tongue
    case 'shade':
      return '#000000'
    case 'none':
      return 'none'
  }
}

/** Stroke colour + width for a token, or null when the stroke is switched off. */
export function resolveStroke(t: StrokeToken, sw: number, p: Palette): { color: string; width: number } | null {
  if (t === 'outline') {
    if (p.outlineWidth <= 0) return null
    return { color: p.outlineColor, width: (sw * p.outlineWidth) / UPSTREAM_OUTLINE_WIDTH }
  }
  if (t === 'ink') {
    if (p.inkWidth <= 0) return null
    return { color: p.inkColor, width: (sw * p.inkWidth) / UPSTREAM_OUTLINE_WIDTH }
  }
  return { color: p.hat.shadow, width: sw }
}

export const isSkinToken = (t: FillToken) => t === 'skin' || t === 'skinShadow'

/** Render one shape; returns null if it resolves to nothing visible. */
export function renderShape(s: Shape, p: Palette, key: React.Key): React.ReactElement | null {
  if (s.unlessHat && p.hasHat) return null
  const fill = resolveFill(s.fill, p)
  const stroke = s.stroke ? resolveStroke(s.stroke, s.sw ?? UPSTREAM_OUTLINE_WIDTH, p) : null
  if (fill === 'none' && !stroke) return null
  const common: React.SVGProps<SVGElement> = {
    fill,
    opacity: s.opacity,
    fillRule: s.fillRule,
    ...(stroke
      ? { stroke: stroke.color, strokeWidth: stroke.width, strokeMiterlimit: 10, strokeLinecap: s.cap }
      : {}),
  }
  let el: React.ReactElement
  switch (s.tag ?? 'path') {
    case 'path':
      el = <path key={key} d={s.d} {...(common as React.SVGProps<SVGPathElement>)} />
      break
    case 'circle':
      el = <circle key={key} cx={s.cx} cy={s.cy} r={s.r} {...(common as React.SVGProps<SVGCircleElement>)} />
      break
    case 'rect':
      el = (
        <rect
          key={key}
          x={s.x}
          y={s.y}
          width={s.width}
          height={s.height}
          {...(common as React.SVGProps<SVGRectElement>)}
        />
      )
      break
    case 'line':
      el = <line key={key} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} {...(common as React.SVGProps<SVGLineElement>)} />
      break
  }
  if (p.skinFilterId && isSkinToken(s.fill)) {
    return (
      <g key={key} filter={`url(#${p.skinFilterId})`}>
        {el}
      </g>
    )
  }
  return el
}

export function renderShapes(shapes: readonly Shape[], p: Palette, keyPrefix: string): React.ReactElement[] {
  const out: React.ReactElement[] = []
  shapes.forEach((s, i) => {
    const el = renderShape(s, p, `${keyPrefix}${i}`)
    if (el) out.push(el)
  })
  return out
}
