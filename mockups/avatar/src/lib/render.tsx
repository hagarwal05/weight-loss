/**
 * Render pipeline: React element → static SVG markup (react-dom/server) → PNG (@resvg/resvg-js).
 * Plus small layout helpers shared by the sheet scripts.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Resvg } from '@resvg/resvg-js'
import type { AvatarStyle, StyleRenderArgs } from '../styles/types'

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const OUT_DIR = path.join(ROOT_DIR, 'out')

/** Warm light background used by every sheet. */
export const BG = '#FBF8F3'
export const CARD = '#F4EEE5'
export const INK = '#3B2F33'
export const MUTED = '#8A7D78'

/** System sans for labels. resvg loads macOS system fonts; the first available family wins. */
export const FONT_FAMILY = "'Helvetica Neue', Helvetica, Arial, sans-serif"
const RESVG_FONT: { loadSystemFonts: boolean; defaultFontFamily: string; sansSerifFamily: string } = { loadSystemFonts: true, defaultFontFamily: 'Helvetica Neue', sansSerifFamily: 'Helvetica Neue' }

export function toSvgString(content: React.ReactElement, width: number, height: number): string {
  const markup = renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fontFamily={FONT_FAMILY}
    >
      {content}
    </svg>,
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}\n`
}

export function resvgOptions(width: number, background: string) {
  return {
    fitTo: { mode: 'width' as const, value: Math.round(width) },
    background,
    font: RESVG_FONT,
    shapeRendering: 2 as const,
    textRendering: 1 as const,
    logLevel: 'error' as const,
  }
}

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'resvg-worker.mjs')

/**
 * SVG string → PNG bytes. Rasterises in a child process (see resvg-worker.mjs) so a resvg abort
 * becomes a readable error.
 */
export function svgToPng(svg: string, opts: { width: number; background?: string }): Buffer {
  return runWorker('png', svg, resvgOptions(opts.width, opts.background ?? BG)) as Buffer
}

/** Bounding box (in output pixels) of all non-transparent pixels, rendered on a transparent background. */
export function opaqueBBox(svg: string, width: number): { x0: number; y0: number; x1: number; y1: number; w: number; h: number } {
  const o = resvgOptions(width, 'rgba(0,0,0,0)')
  return JSON.parse(runWorker('bbox', svg, o) as string)
}

function runWorker(mode: 'png' | 'bbox', svg: string, options: object): Buffer | string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-avatar-'))
  const inFile = path.join(dir, 'in.svg')
  const outFile = path.join(dir, 'out.png')
  try {
    fs.writeFileSync(inFile, svg)
    const res = spawnSync(process.execPath, [WORKER, mode, inFile, outFile, JSON.stringify(options)], {
      encoding: 'utf8',
      maxBuffer: 1 << 20,
    })
    if (res.status !== 0 || (mode === 'png' && !fs.existsSync(outFile))) {
      const keep = path.join(os.tmpdir(), `mirror-avatar-failed-${Date.now()}.svg`)
      fs.copyFileSync(inFile, keep)
      throw new Error(
        `resvg failed (exit ${res.status ?? res.signal}). A known resvg 2.6 crash: a group with a ` +
          `filter or clip-path that lies entirely outside the image canvas. Keep all drawing inside ` +
          `the style's canvas. Offending SVG saved to ${keep}\n${(res.stderr || '').split('\n').slice(0, 3).join('\n')}`,
      )
    }
    return mode === 'png' ? fs.readFileSync(outFile) : res.stdout
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** Write <name>.png (and <name>.svg when withSvg) to out/. Returns the PNG path. */
export function writeImage(name: string, svg: string, opts: { width: number; withSvg?: boolean }): string {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const png = path.join(OUT_DIR, `${name}.png`)
  fs.writeFileSync(png, svgToPng(svg, { width: opts.width }))
  if (opts.withSvg) fs.writeFileSync(path.join(OUT_DIR, `${name}.svg`), svg)
  return png
}

let fontsVerified = false
/**
 * Renders a label with the sheet font and checks that glyph pixels actually appear (resvg drops
 * text silently when no font matches). Throws with a clear message if not.
 */
export function assertFontsRender(): void {
  if (fontsVerified) return
  const svg = toSvgString(
    <text x={10} y={60} fontSize={48} fill="#000">
      BMI 17 · frown
    </text>,
    400,
    80,
  )
  const r = new Resvg(svg, { background: '#ffffff', font: RESVG_FONT, logLevel: 'off' }).render()
  const px = r.pixels
  let dark = 0
  for (let i = 0; i < px.length; i += 4) if (px[i] < 128) dark++
  if (dark < 500) {
    throw new Error(
      `Label text did not render (only ${dark} dark pixels). resvg found no usable system font for ${FONT_FAMILY}.`,
    )
  }
  fontsVerified = true
}

// ---------------------------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------------------------

/**
 * Draws a style's figure fitted (aspect preserved, centred) into the box (x, y, w, h). The nested
 * <svg> clips to the style's canvas, so anything drawn outside the canvas is visibly cut off.
 */
export function Figure(props: {
  style: AvatarStyle
  args: StyleRenderArgs
  x: number
  y: number
  w: number
  h: number
}): React.ReactElement {
  const { style, args, x, y, w, h } = props
  return (
    <svg x={x} y={y} width={w} height={h} viewBox={`0 0 ${style.width} ${style.height}`} preserveAspectRatio="xMidYMid meet">
      {style.render(args)}
    </svg>
  )
}

export function Label(props: {
  x: number
  y: number
  size: number
  children: React.ReactNode
  anchor?: 'start' | 'middle' | 'end'
  weight?: number
  color?: string
}): React.ReactElement {
  return (
    <text
      x={props.x}
      y={props.y}
      fontSize={props.size}
      textAnchor={props.anchor ?? 'start'}
      fontWeight={props.weight ?? 400}
      fill={props.color ?? INK}
    >
      {props.children}
    </text>
  )
}

/** Mood columns used by the sheets. */
export const MOODS = [
  { m: -1, name: 'frown' },
  { m: 0, name: 'neutral' },
  { m: 1, name: 'smile' },
] as const

export const moodName = (m: number) => (m <= -0.5 ? 'frown' : m >= 0.5 ? 'smile' : 'neutral')

/** Make a cell-unique id prefix, e.g. "c-17-n1-". Only [A-Za-z0-9_-]. */
export function cellPrefix(...parts: (string | number)[]): string {
  return (
    'c-' +
    parts
      .map((p) => String(p).replace(/\./g, 'p').replace(/-/g, 'n').replace(/[^A-Za-z0-9_]/g, ''))
      .join('-') +
    '-'
  )
}
