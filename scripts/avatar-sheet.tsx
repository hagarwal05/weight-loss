/** @jsxRuntime automatic */
/** @jsxImportSource react */
/**
 * Renders the avatar to PNG sheets for visual review (react-dom/server -> SVG -> resvg).
 *
 *   npx tsx --tsconfig tsconfig.app.json scripts/avatar-sheet.tsx [sheet ...] [--template=belly-forward|hip-forward|neutral|all]
 *
 * Sheets: sheet, morph, offkey, joins, tones, templates, hips, phone, looks, literal, props, detail (default: all).
 * sheet / morph / offkey / joins / tones are per-template: without --template they are written for all three
 * bodies (sheet-belly-forward.png, sheet-hip-forward.png, sheet-neutral.png, ...); templates.png compares
 * the three side by side. Output goes to artifacts/avatar/ (git-ignored). resvg ignores CSS filter functions, so the figure only uses SVG filter primitives.
 * resvg 2.6 aborts the whole process on a filtered/clipped group lying entirely outside the canvas,
 * so rasterisation runs in a child process (resvg-worker.mjs) and reports a readable error instead.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderToStaticMarkup } from 'react-dom/server'
import { Resvg } from '@resvg/resvg-js'
import type { ReactElement, ReactNode } from 'react'
import { AVATAR_HEIGHT, AVATAR_VIEWBOX, AVATAR_WIDTH, AvatarFigure } from '../src/avatar/Figure'
import { planFor, regionPath } from '../src/avatar/body/templates'
import { REGION_NAMES } from '../src/avatar/body/template'
import { DEFAULT_AVATAR_LOOK, type AvatarLook, type BodyBase, type HealthStyle } from '../src/avatar/config'
import { resolveLook } from '../src/avatar/palettes'
import { figureArgs, shapeBmiFor } from '../src/avatar/render'
import { fatness, health } from '../src/domain/avatarScalars'
import { healthChip } from '../src/domain/copy'
import { bmiBand } from '../src/domain/bmi'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'artifacts', 'avatar')
const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'resvg-worker.mjs')

const BG = '#FBF8F3'
const CARD = '#F4EEE5'
const INK = '#3B2F33'
const MUTED = '#8A7D78'
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif"
const RESVG_FONT = { loadSystemFonts: true, defaultFontFamily: 'Helvetica Neue', sansSerifFamily: 'Helvetica Neue' }

// ---------------------------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------------------------

function toSvg(content: ReactElement, width: number, height: number): string {
  const markup = renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT}>
      {content}
    </svg>,
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}\n`
}

function rasterise(svg: string, width: number): Buffer {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-avatar-'))
  const inFile = path.join(dir, 'in.svg')
  const outFile = path.join(dir, 'out.png')
  try {
    fs.writeFileSync(inFile, svg)
    const options = { fitTo: { mode: 'width', value: Math.round(width) }, background: BG, font: RESVG_FONT, shapeRendering: 2, textRendering: 1, logLevel: 'error' }
    const res = spawnSync(process.execPath, [WORKER, 'png', inFile, outFile, JSON.stringify(options)], { encoding: 'utf8', maxBuffer: 1 << 20 })
    if (res.status !== 0 || !fs.existsSync(outFile)) {
      const keep = path.join(os.tmpdir(), `mirror-avatar-failed-${Date.now()}.svg`)
      fs.copyFileSync(inFile, keep)
      throw new Error(`resvg failed (exit ${res.status ?? res.signal}); SVG kept at ${keep}\n${(res.stderr || '').split('\n').slice(0, 3).join('\n')}`)
    }
    return fs.readFileSync(outFile)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

let fontsOk = false
/** resvg drops text silently when no font matches; render a label and count dark pixels. */
function assertFonts(): void {
  if (fontsOk) return
  const svg = toSvg(<text x={10} y={60} fontSize={48} fill="#000">BMI 17 · frown</text>, 400, 80)
  const px = new Resvg(svg, { background: '#ffffff', font: RESVG_FONT, logLevel: 'off' }).render().pixels
  let dark = 0
  for (let i = 0; i < px.length; i += 4) if ((px[i] ?? 255) < 128) dark++
  if (dark < 500) throw new Error(`Label text did not render (${dark} dark pixels): no usable system font for ${FONT}`)
  fontsOk = true
}

function write(name: string, svg: string, width: number): string {
  fs.mkdirSync(OUT, { recursive: true })
  const file = path.join(OUT, `${name}.png`)
  fs.writeFileSync(file, rasterise(svg, width))
  return file
}

// ---------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------

interface Cell {
  bmi: number
  m: number
  look?: Partial<AvatarLook>
  healthStyle?: HealthStyle
  bodyChanges?: 'on' | 'subtle' | 'off'
  bodyBase?: BodyBase
  key: string
}

let TEMPLATE: BodyBase = 'belly-forward'

function Figure(props: { cell: Cell; x: number; y: number; h: number }): ReactElement {
  const { cell, x, y, h } = props
  const look = resolveLook({ ...DEFAULT_AVATAR_LOOK, ...cell.look, bodyBase: cell.bodyBase ?? TEMPLATE })
  const args = figureArgs({
    bmi: cell.bmi,
    shapeBmi: shapeBmiFor(cell.bmi, cell.bodyChanges ?? 'on'),
    m: cell.m,
    look,
    healthStyle: cell.healthStyle ?? 'vitality',
    idPrefix: `c-${cell.key.replace(/[^A-Za-z0-9_]/g, '_')}-`,
  })
  const w = (h * AVATAR_WIDTH) / AVATAR_HEIGHT
  return (
    <svg x={x} y={y} width={w} height={h} viewBox={AVATAR_VIEWBOX} preserveAspectRatio="xMidYMid meet" overflow="hidden">
      <AvatarFigure {...args} />
    </svg>
  )
}

function Label(props: { x: number; y: number; size: number; children: ReactNode; anchor?: 'start' | 'middle' | 'end'; weight?: number; color?: string }): ReactElement {
  return (
    <text x={props.x} y={props.y} fontSize={props.size} textAnchor={props.anchor ?? 'start'} fontWeight={props.weight ?? 400} fill={props.color ?? INK}>
      {props.children}
    </text>
  )
}

function Chip(props: { x: number; y: number; text: string | null; size?: number }): ReactElement | null {
  if (!props.text) return null
  const size = props.size ?? 15
  const w = props.text.length * size * 0.56 + size * 1.4
  return (
    <g>
      <rect x={props.x} y={props.y - size * 1.05} width={w} height={size * 1.55} rx={size * 0.77} fill="#ECE3D6" />
      <Label x={props.x + size * 0.7} y={props.y} size={size}>{props.text}</Label>
    </g>
  )
}

const MOODS = [
  { m: -1, name: 'frown' },
  { m: 0, name: 'neutral' },
  { m: 1, name: 'smile' },
] as const
const signed = (x: number, digits = 2) => (x > 0 ? '+' : x < 0 ? '-' : '') + Math.abs(x).toFixed(digits)
const chipOf = (bmi: number) => healthChip(bmiBand(bmi)).label

// ---------------------------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------------------------

function sheetMain(): string {
  const W = 1680
  const left = 48
  const headerW = 190
  const gap = 24
  const cellW = (W - left * 2 - headerW - gap * 2) / 3
  const figH = 600
  const cellH = figH + 54
  const top = 170
  const bmis = [17, 25, 40]
  const rows = bmis.map((bmi, r) => {
    const y = top + r * (cellH + gap)
    return (
      <g key={bmi}>
        <Label x={left} y={y + 40} size={30} weight={700}>{`BMI ${bmi}`}</Label>
        <Label x={left} y={y + 70} size={16} color={MUTED}>{`f ${fatness(bmi).toFixed(2)} · h ${signed(health(bmi))}`}</Label>
        <Chip x={left} y={y + 104} text={chipOf(bmi)} />
        {MOODS.map((mood, c) => {
          const x = left + headerW + c * (cellW + gap)
          const fw = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
          return (
            <g key={mood.name}>
              <rect x={x} y={y} width={cellW} height={cellH} rx={18} fill={CARD} />
              <Figure cell={{ bmi, m: mood.m, key: `s${bmi}${mood.name}` }} x={x + (cellW - fw) / 2} y={y + 10} h={figH} />
              <Label x={x + cellW / 2} y={y + cellH - 18} size={19} anchor="middle">{`BMI ${bmi} · ${mood.name}`}</Label>
            </g>
          )
        })}
      </g>
    )
  })
  const heads = MOODS.map((mood, c) => (
    <Label key={mood.name} x={left + headerW + c * (cellW + gap) + cellW / 2} y={top - 16} size={18} anchor="middle" color={MUTED}>
      {`${mood.name} (m = ${mood.m})`}
    </Label>
  ))
  const H = top + 3 * (cellH + gap) + 30
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={48} y={64} size={40} weight={700}>True Proportions</Label>
      <Label x={48} y={100} size={22} color={MUTED}>{`production port · ${TEMPLATE} · canvas ${AVATAR_WIDTH}×${AVATAR_HEIGHT}`}</Label>
      {heads}
      {rows}
    </>,
    W,
    H,
  )
  return write(`sheet-${TEMPLATE}`, svg, W)
}

const MORPH_BMIS = [17, 20, 23, 25, 30, 35, 40]
const OFFKEY_BMIS = [18.5, 21, 28, 33, 37, 44, 48]
const RAMP = ['#4C7BD9', '#3FA7C4', '#43B48A', '#8DB843', '#E0A63A', '#E0703A', '#C7405A']

const sheetMorph = (): string => morphSheet(MORPH_BMIS, 'morph', 'piecewise lerp between keyframes 17 / 25 / 40')
/** Off-keyframe BMIs (kinks and self-intersections hide between the authored columns) and the clamped extremes. */
const sheetOffKey = (): string => morphSheet(OFFKEY_BMIS, 'offkey', 'off-keyframe BMIs + the clamped extremes (44, 48)')

function morphSheet(bmis: number[], name: string, subtitle: string): string {
  const n = bmis.length
  const left = 48
  const gap = 16
  const cellW = 220
  const overlayW = 300
  const W = left * 2 + n * cellW + (n - 1) * gap + gap * 2 + overlayW
  const figH = 560
  const top = 150
  const cellH = figH + 70
  const plan = planFor(TEMPLATE)
  const cells = bmis.map((bmi, i) => {
    const x = left + i * (cellW + gap)
    const isKey = bmi === 17 || bmi === 25 || bmi === 40
    const fw = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
    return (
      <g key={bmi}>
        <rect x={x} y={top} width={cellW} height={cellH} rx={16} fill={CARD} stroke={isKey ? '#D9C7AE' : 'none'} strokeWidth={3} />
        <Figure cell={{ bmi, m: 0, key: `${name}${bmi}` }} x={x + (cellW - fw) / 2} y={top + 8} h={figH} />
        <Label x={x + cellW / 2} y={top + figH + 36} size={20} anchor="middle" weight={700}>{`BMI ${bmi}`}</Label>
        <Label x={x + cellW / 2} y={top + figH + 58} size={14} anchor="middle" color={MUTED}>{`f ${fatness(bmi).toFixed(2)}${isKey ? ' · keyframe' : ''}`}</Label>
      </g>
    )
  })
  const ox = left + n * (cellW + gap) + gap
  const overlay = (
    <g>
      <rect x={ox} y={top} width={overlayW} height={cellH} rx={16} fill="#FFFFFF" />
      <svg x={ox + 6} y={top + 8} width={overlayW - 12} height={figH} viewBox={AVATAR_VIEWBOX}>
        {bmis.map((bmi, i) =>
          REGION_NAMES.map((region) => (
            <path key={`${region}-${bmi}`} d={regionPath(plan, region, bmi)} fill="none" stroke={RAMP[i % RAMP.length]} strokeWidth={5} strokeLinejoin="round" opacity={0.9} />
          )),
        )}
      </svg>
      <Label x={ox + overlayW / 2} y={top + figH + 36} size={18} anchor="middle" weight={700}>Regions overlaid</Label>
      {bmis.map((bmi, i) => (
        <g key={bmi}>
          <rect x={ox + 22 + i * 38} y={top + figH + 48} width={14} height={14} rx={3} fill={RAMP[i % RAMP.length]} />
          <Label x={ox + 38 + i * 38} y={top + figH + 60} size={12} color={MUTED}>{String(bmi)}</Label>
        </g>
      ))}
    </g>
  )
  const H = top + cellH + 40
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={48} y={64} size={40} weight={700}>True Proportions</Label>
      <Label x={48} y={100} size={22} color={MUTED}>{`${TEMPLATE} · neutral mood · ${subtitle}`}</Label>
      {cells}
      {overlay}
    </>,
    W,
    H,
  )
  return write(`${name}-${TEMPLATE}`, svg, W)
}

function sheetPhone(): string {
  const figH = 320
  const figW = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
  const cellW = Math.ceil(figW) + 36
  const gap = 14
  const left = 24
  const top = 96
  const rowH = figH + 34
  const W = left * 2 + 3 * cellW + 2 * gap + 90
  const facePx = (533.5 * figH) / AVATAR_HEIGHT
  const rows = [17, 25, 40].map((bmi, r) => {
    const y = top + r * (rowH + gap)
    return (
      <g key={bmi}>
        <Label x={left} y={y + figH / 2} size={15} weight={700}>{`BMI ${bmi}`}</Label>
        {MOODS.map((mood, c) => {
          const x = left + 90 + c * (cellW + gap)
          return (
            <g key={mood.name}>
              <Figure cell={{ bmi, m: mood.m, key: `p${bmi}${mood.name}` }} x={x + (cellW - figW) / 2} y={y} h={figH} />
              <Label x={x + cellW / 2} y={y + figH + 18} size={12} anchor="middle" color={MUTED}>{`BMI ${bmi} · ${mood.name}`}</Label>
            </g>
          )
        })}
      </g>
    )
  })
  const H = top + 3 * (rowH + gap) + 10
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={left} y={36} size={22} weight={700}>True Proportions</Label>
      <Label x={left} y={60} size={13} color={MUTED}>{`True phone size at 1x (1 px = 1 pt): figure height ${figH} px, face ~ ${Math.round(facePx)} px wide`}</Label>
      {rows}
    </>,
    W,
    H,
  )
  return write('phone', svg, W)
}

const LOOKS: { name: string; bmi: number; m: number; look: Partial<AvatarLook> }[] = [
  { name: 'Fair / bob / coral', bmi: 23, m: 0.6, look: { skinTone: 'fair', hairStyle: 'bob', hairColor: 'blonde', clothingColor: 'coral' } },
  { name: 'Espresso / afro / navy', bmi: 27, m: 0.3, look: { skinTone: 'black', hairStyle: 'afro', hairColor: 'black', clothingColor: 'navy', accessory: 'round' } },
  { name: 'Tan / long / plum', bmi: 21, m: 0, look: { skinTone: 'tan', hairStyle: 'long', hairColor: 'orange', clothingColor: 'plum' } },
  { name: 'Rose / pixie / sage', bmi: 24, m: 0.8, look: { skinTone: 'rose', hairStyle: 'pixie', hairColor: 'pink', clothingColor: 'sage', accessory: 'tiny' } },
  { name: 'Caramel / buzz / beard', bmi: 31, m: 0, look: { skinTone: 'dark', hairStyle: 'buzz', hairColor: 'black', facialHair: 'mediumBeard', clothingColor: 'mustard' } },
  { name: 'Sand / bun / shades', bmi: 25, m: 0.5, look: { skinTone: 'yellow', hairStyle: 'bun', hairColor: 'brown', accessory: 'shades', clothingColor: 'rose' } },
  { name: 'Bronze / beanie / stubble', bmi: 28, m: -0.4, look: { skinTone: 'bronze', hairStyle: 'short', hat: 'beanie', facialHair: 'stubble', clothingColor: 'slate' } },
  { name: 'Light / balding / grey', bmi: 33, m: 0.2, look: { skinTone: 'light', hairStyle: 'balding', hairColor: 'grey', accessory: 'round', clothingColor: 'teal' } },
]

function sheetLooks(): string {
  const cellW = 270
  const figH = 560
  const gap = 18
  const left = 36
  const cols = 4
  const rows = 2
  const cellH = figH + 70
  const W = left * 2 + cols * cellW + (cols - 1) * gap
  const top = 110
  const fw = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
  const cells = LOOKS.map((l, i) => {
    const x = left + (i % cols) * (cellW + gap)
    const y = top + Math.floor(i / cols) * (cellH + gap)
    return (
      <g key={l.name}>
        <rect x={x} y={y} width={cellW} height={cellH} rx={16} fill={CARD} />
        <Figure cell={{ bmi: l.bmi, m: l.m, look: l.look, key: `l${i}` }} x={x + (cellW - fw) / 2} y={y + 8} h={figH} />
        <Label x={x + cellW / 2} y={y + figH + 34} size={16} anchor="middle" weight={700}>{l.name}</Label>
        <Label x={x + cellW / 2} y={y + figH + 56} size={13} anchor="middle" color={MUTED}>{`BMI ${l.bmi} · m ${l.m}`}</Label>
      </g>
    )
  })
  const H = top + rows * (cellH + gap) + 10
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={left} y={52} size={32} weight={700}>Looks</Label>
      <Label x={left} y={82} size={16} color={MUTED}>Skin tones, hair styles and colours, outfit colours, facial hair, glasses, hat</Label>
      {cells}
    </>,
    W,
    H,
  )
  return write('looks', svg, W)
}

function sheetLiteral(): string {
  const bmis = [25, 30, 40]
  const styles: HealthStyle[] = ['vitality', 'literal']
  const cellW = 300
  const figH = 560
  const gap = 18
  const left = 150
  const top = 130
  const cellH = figH + 54
  const W = left + bmis.length * (cellW + gap) + 30
  const fw = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
  const cells = styles.map((hs, r) =>
    bmis.map((bmi, c) => {
      const x = left + c * (cellW + gap)
      const y = top + r * (cellH + gap)
      return (
        <g key={`${hs}${bmi}`}>
          <rect x={x} y={y} width={cellW} height={cellH} rx={16} fill={CARD} />
          <Figure cell={{ bmi, m: 0, healthStyle: hs, key: `h${hs}${bmi}` }} x={x + (cellW - fw) / 2} y={y + 8} h={figH} />
          <Label x={x + cellW / 2} y={y + cellH - 16} size={17} anchor="middle">{`BMI ${bmi} · ${hs}`}</Label>
        </g>
      )
    }),
  )
  const H = top + 2 * (cellH + gap) + 10
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={36} y={52} size={32} weight={700}>Health style</Label>
      <Label x={36} y={82} size={16} color={MUTED}>Top: vitality (default, D1). Bottom: literal (opt-in sepia tint from BMI 25). Posture, chip and sweat are the same.</Label>
      {styles.map((hs, r) => (
        <Label key={hs} x={36} y={top + r * (cellH + gap) + cellH / 2} size={20} weight={700}>{hs}</Label>
      ))}
      {cells}
    </>,
    W,
    H,
  )
  return write('literal', svg, W)
}

function sheetProps(): string {
  const modes = ['on', 'subtle', 'off'] as const
  const bmis = [17, 40]
  const cellW = 300
  const figH = 560
  const gap = 18
  const left = 150
  const top = 130
  const cellH = figH + 54
  const W = left + modes.length * (cellW + gap) + 30
  const fw = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
  const cells = bmis.map((bmi, r) =>
    modes.map((mode, c) => {
      const x = left + c * (cellW + gap)
      const y = top + r * (cellH + gap)
      return (
        <g key={`${mode}${bmi}`}>
          <rect x={x} y={y} width={cellW} height={cellH} rx={16} fill={CARD} />
          <Figure cell={{ bmi, m: 0, bodyChanges: mode, key: `b${mode}${bmi}` }} x={x + (cellW - fw) / 2} y={y + 8} h={figH} />
          <Label x={x + cellW / 2} y={y + cellH - 16} size={17} anchor="middle">{`BMI ${bmi} · body ${mode}`}</Label>
        </g>
      )
    }),
  )
  const H = top + 2 * (cellH + gap) + 10
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={36} y={52} size={32} weight={700}>Body changes: on / subtle / off</Label>
      <Label x={36} y={82} size={16} color={MUTED}>Only the body SHAPE follows the setting. Tint, blush, sweat, posture and tired eyes always follow the real BMI.</Label>
      {bmis.map((bmi, r) => (
        <Label key={bmi} x={36} y={top + r * (cellH + gap) + cellH / 2} size={20} weight={700}>{`BMI ${bmi}`}</Label>
      ))}
      {cells}
    </>,
    W,
    H,
  )
  return write('props', svg, W)
}

/**
 * A figure rasterised once at `scale`x the canvas width, as a data URI. Zoomed crops embed this image
 * instead of re-rendering the vector figure through a clipped viewport: resvg 2.6 aborts when a
 * filtered group (the skin filter) lies entirely outside the visible area.
 */
function figureImage(cell: Cell, scale = 2): string {
  const w = AVATAR_WIDTH
  const h = AVATAR_HEIGHT
  const svg = toSvg(
    <>
      <rect width={w} height={h} fill={CARD} />
      <Figure cell={cell} x={0} y={0} h={h} />
    </>,
    w,
    h,
  )
  return `data:image/png;base64,${rasterise(svg, w * scale).toString('base64')}`
}

/** Zoomed crops for the critic items: shoulders (arm-outline wedge), faces (health cues), arms and hips. */
function sheetDetail(): string {
  const cw = 360
  const ch = 300
  const gap = 14
  const left = 36
  const top = 110
  /** Crop box in body units (x, y, width, height). */
  const view = (img: string, box: [number, number, number, number], w: number, h: number) => (
    <svg width={w} height={h} viewBox={`${box[0]} ${box[1]} ${box[2]} ${box[3]}`} preserveAspectRatio="xMidYMid slice">
      <image href={img} x={0} y={0} width={AVATAR_WIDTH} height={AVATAR_HEIGHT} />
    </svg>
  )
  const shoulders = [17, 19, 21, 23, 25].map((bmi, i) => (
    <g key={bmi} transform={`translate(${left + i * (cw + gap)} ${top})`}>
      <rect width={cw} height={ch} rx={12} fill={CARD} />
      {view(figureImage({ bmi, m: 0, key: `ds${bmi}` }), [180, 800, 340, 300], cw, ch)}
      <Label x={cw / 2} y={ch + 22} size={15} anchor="middle">{`BMI ${bmi} · left shoulder`}</Label>
    </g>
  ))
  const fw = cw * 0.8
  const fh = ch * 0.9
  const fy = top + ch + 60
  const faces = [17, 25, 40].flatMap((bmi) => [-1, 0].map((m) => ({ bmi, m })))
  const faceCells = faces.map(({ bmi, m }, i) => (
    <g key={`${bmi}${m}`} transform={`translate(${left + i * (fw + gap)} ${fy})`}>
      <rect width={fw} height={fh} rx={12} fill={CARD} />
      {view(figureImage({ bmi, m, key: `df${bmi}${m}` }), [150, 150, 700, 640], fw, fh)}
      <Label x={fw / 2} y={fh + 20} size={14} anchor="middle">{`BMI ${bmi} · m ${m}`}</Label>
    </g>
  ))
  const ay = fy + fh + 60
  const aw = cw + 20
  const arms = [25, 33, 40].map((bmi, i) => (
    <g key={bmi} transform={`translate(${left + i * (aw + gap)} ${ay})`}>
      <rect width={aw} height={ch + 60} rx={12} fill={CARD} />
      {view(figureImage({ bmi, m: 0, key: `da${bmi}` }), [60, 800, 880, 880], aw, ch + 60)}
      <Label x={aw / 2} y={ch + 82} size={14} anchor="middle">{`BMI ${bmi} · arms and hips`}</Label>
    </g>
  ))
  const W = left * 2 + 5 * (cw + gap)
  const H = ay + ch + 130
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={left} y={52} size={30} weight={700}>Detail crops</Label>
      <Label x={left} y={82} size={15} color={MUTED}>Shoulders at BMI 17-25 (no outline wedge), faces (health cues), arms and hips</Label>
      {shoulders}
      {faceCells}
      {arms}
    </>,
    W,
    H,
  )
  return write('detail', svg, W)
}


const TEMPLATE_NAMES: { base: BodyBase; label: string }[] = [
  { base: 'belly-forward', label: 'Around the middle' },
  { base: 'hip-forward', label: 'Around the hips' },
  { base: 'neutral', label: 'In between' },
]

/** The three bodies side by side at BMI 22 / 30 / 38 / 44, neutral mood: where the distributions differ. */
function sheetTemplates(): string {
  const bmis = [22, 30, 38, 44]
  const figH = 600
  const fw = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
  const pad = 14
  const cardW = 3 * fw + 4 * pad
  const cardH = figH + 90
  const gap = 20
  const left = 36
  const top = 120
  const cols = 2
  const W = left * 2 + cols * cardW + (cols - 1) * gap
  const cards = bmis.map((bmi, i) => {
    const x = left + (i % cols) * (cardW + gap)
    const y = top + Math.floor(i / cols) * (cardH + gap)
    return (
      <g key={bmi}>
        <rect x={x} y={y} width={cardW} height={cardH} rx={16} fill={CARD} />
        {TEMPLATE_NAMES.map((t, c) => (
          <g key={t.base}>
            <Figure cell={{ bmi, m: 0, bodyBase: t.base, key: `t${bmi}${t.base}` }} x={x + pad + c * (fw + pad)} y={y + 8} h={figH} />
            <Label x={x + pad + c * (fw + pad) + fw / 2} y={y + figH + 34} size={16} anchor="middle" weight={700}>{t.label}</Label>
            <Label x={x + pad + c * (fw + pad) + fw / 2} y={y + figH + 56} size={13} anchor="middle" color={MUTED}>{t.base}</Label>
          </g>
        ))}
        <Label x={x + cardW / 2} y={y + figH + 80} size={15} anchor="middle" color={MUTED}>{`BMI ${bmi}`}</Label>
      </g>
    )
  })
  const H = top + 2 * (cardH + gap) + 10
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={left} y={56} size={36} weight={700}>Body distribution</Label>
      <Label x={left} y={90} size={18} color={MUTED}>Same height, same head, same neutral mood: only where the body carries weight differs. Left to right: belly-forward, hip-forward, 50/50.</Label>
      {cards}
    </>,
    W,
    H,
  )
  return write('templates', svg, W)
}

const SKINS: { name: string; tone: AvatarLook['skinTone'] }[] = [
  { name: 'light skin', tone: 'fair' },
  { name: 'dark skin', tone: 'black' },
]

/** Whole body in a light and a dark skin tone from just under normal to well past the keyframes. */
function sheetTones(): string {
  const bmis = [18.5, 25, 30, 35, 40, 44]
  const figH = 560
  const fw = (figH * AVATAR_WIDTH) / AVATAR_HEIGHT
  const cellW = fw + 24
  const cellH = figH + 54
  const gap = 14
  const left = 130
  const top = 110
  const W = left + bmis.length * (cellW + gap) + 20
  const cells = SKINS.flatMap((skin, r) =>
    bmis.map((bmi, c) => {
      const x = left + c * (cellW + gap)
      const y = top + r * (cellH + gap)
      return (
        <g key={`${skin.tone}${bmi}`}>
          <rect x={x} y={y} width={cellW} height={cellH} rx={14} fill={CARD} />
          <Figure cell={{ bmi, m: 0, look: { skinTone: skin.tone }, key: `k${skin.tone}${bmi}` }} x={x + 12} y={y + 8} h={figH} />
          <Label x={x + cellW / 2} y={y + cellH - 16} size={16} anchor="middle">{`BMI ${bmi}`}</Label>
        </g>
      )
    }),
  )
  const H = top + 2 * (cellH + gap) + 10
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={36} y={52} size={30} weight={700}>{`Skin tones · ${TEMPLATE}`}</Label>
      <Label x={36} y={80} size={15} color={MUTED}>Health tint, outline and shading read on a light and a dark skin tone</Label>
      {SKINS.map((skin, r) => (
        <Label key={skin.tone} x={36} y={top + r * (cellH + gap) + cellH / 2} size={17} weight={700}>{skin.name}</Label>
      ))}
      {cells}
    </>,
    W,
    H,
  )
  return write(`tones-${TEMPLATE}`, svg, W)
}

/** Head / neck / collar crops at every BMI and mood in both skin tones: the join must stay clean. */
function sheetJoins(): string {
  const bmis = [14, 17, 20, 25, 30, 35, 40, 48]
  const box: [number, number, number, number] = [250, 600, 500, 420]
  const cw = 190
  const ch = (cw * box[3]) / box[2]
  const gap = 8
  const left = 96
  const top = 120
  const cols = SKINS.flatMap((skin) => [-1, 0, 1].map((m) => ({ skin, m })))
  const W = left + cols.length * (cw + gap) + 20
  const H = top + bmis.length * (ch + gap) + 20
  const cells = bmis.flatMap((bmi, r) =>
    cols.map(({ skin, m }, c) => {
      const img = figureImage({ bmi, m, look: { skinTone: skin.tone }, key: `j${skin.tone}${bmi}${m}` }, 1)
      return (
        <svg key={`${skin.tone}${bmi}${m}`} x={left + c * (cw + gap)} y={top + r * (ch + gap)} width={cw} height={ch} viewBox={box.join(' ')} preserveAspectRatio="xMidYMid slice" overflow="hidden">
          <rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill={CARD} />
          <image href={img} x={0} y={0} width={AVATAR_WIDTH} height={AVATAR_HEIGHT} />
        </svg>
      )
    }),
  )
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={36} y={46} size={28} weight={700}>{`Head and neck join · ${TEMPLATE}`}</Label>
      <Label x={36} y={72} size={14} color={MUTED}>Columns: frown / neutral / smile on light skin, then on dark skin. Rows: BMI.</Label>
      {cols.map(({ skin, m }, c) => (
        <Label key={`${skin.tone}${m}`} x={left + c * (cw + gap) + cw / 2} y={top - 10} size={13} anchor="middle" color={MUTED}>{`${skin.tone === 'fair' ? 'light' : 'dark'} · ${m === -1 ? 'frown' : m === 0 ? 'neutral' : 'smile'}`}</Label>
      ))}
      {bmis.map((bmi, r) => (
        <Label key={bmi} x={36} y={top + r * (ch + gap) + ch / 2 + 5} size={16} weight={700}>{`BMI ${bmi}`}</Label>
      ))}
      {cells}
    </>,
    W,
    H,
  )
  return write(`joins-${TEMPLATE}`, svg, W)
}


/** Torso / hem / hips and the legs of the three bodies zoomed in: waist definition, hem line, hip and thigh width, knees, shoes. */
function sheetHips(): string {
  const rows: { bmi: number; part: string; box: [number, number, number, number] }[] = [
    { bmi: 30, part: 'torso', box: [60, 780, 880, 1100] },
    { bmi: 40, part: 'torso', box: [60, 780, 880, 1100] },
    { bmi: 44, part: 'torso', box: [60, 780, 880, 1100] },
    { bmi: 40, part: 'legs', box: [60, 1400, 880, 1330] },
    { bmi: 40, part: 'hands', box: [40, 1360, 380, 420] },
  ]
  const cw = 440
  const gap = 10
  const left = 100
  const top = 100
  const heights = rows.map((r) => (cw * r.box[3]) / r.box[2])
  const ys = heights.map((_, i) => top + heights.slice(0, i).reduce((acc, h) => acc + h + gap + 26, 0))
  const W = left + 3 * (cw + gap) + 10
  const H = (ys[ys.length - 1] ?? 0) + (heights[heights.length - 1] ?? 0) + 40
  const cells = rows.flatMap((row, r) =>
    TEMPLATE_NAMES.map((t, c) => {
      const img = figureImage({ bmi: row.bmi, m: 0, bodyBase: t.base, key: `h${row.bmi}${row.part}${t.base}` }, 1)
      const y = ys[r] ?? 0
      const ch = heights[r] ?? 0
      return (
        <g key={`${row.bmi}${row.part}${t.base}`}>
          <svg x={left + c * (cw + gap)} y={y} width={cw} height={ch} viewBox={row.box.join(' ')} preserveAspectRatio="xMidYMid slice" overflow="hidden">
            <rect x={row.box[0]} y={row.box[1]} width={row.box[2]} height={row.box[3]} fill={CARD} />
            <image href={img} x={0} y={0} width={AVATAR_WIDTH} height={AVATAR_HEIGHT} />
          </svg>
          <Label x={left + c * (cw + gap) + cw / 2} y={y + ch + 18} size={14} anchor="middle" color={MUTED}>{`BMI ${row.bmi} · ${t.base}`}</Label>
        </g>
      )
    }),
  )
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={36} y={46} size={28} weight={700}>Torso, hips and legs</Label>
      <Label x={36} y={72} size={14} color={MUTED}>Left to right: belly-forward, hip-forward, 50/50</Label>
      {rows.map((row, r) => (
        <Label key={`${row.bmi}${row.part}`} x={20} y={(ys[r] ?? 0) + (heights[r] ?? 0) / 2} size={16} weight={700}>{`BMI ${row.bmi}`}</Label>
      ))}
      {cells}
    </>,
    W,
    H,
  )
  return write('hips', svg, W)
}

// ---------------------------------------------------------------------------------------------

const SHEETS: Record<string, () => string> = {
  sheet: sheetMain,
  morph: sheetMorph,
  offkey: sheetOffKey,
  tones: sheetTones,
  joins: sheetJoins,
  templates: sheetTemplates,
  hips: sheetHips,
  phone: sheetPhone,
  looks: sheetLooks,
  literal: sheetLiteral,
  props: sheetProps,
  detail: sheetDetail,
}

/** Sheets named after the body they draw: without --template they are written for all three bodies. */
const PER_TEMPLATE = new Set(['sheet', 'morph', 'offkey', 'tones', 'joins'])
const ALL_TEMPLATES: BodyBase[] = ['belly-forward', 'hip-forward', 'neutral']

function main(): void {
  const args = process.argv.slice(2)
  const tpl = args.find((a) => a.startsWith('--template='))?.slice('--template='.length)
  let only: BodyBase | undefined
  if (tpl === 'belly-forward' || tpl === 'hip-forward' || tpl === 'neutral') only = tpl
  else if (tpl && tpl !== 'all') throw new Error(`unknown template '${tpl}' (belly-forward | hip-forward | neutral | all)`)
  const names = args.filter((a) => !a.startsWith('--'))
  const wanted = names.length ? names : Object.keys(SHEETS)
  assertFonts()
  for (const name of wanted) {
    const make = SHEETS[name]
    if (!make) throw new Error(`unknown sheet '${name}' (${Object.keys(SHEETS).join(', ')})`)
    for (const base of PER_TEMPLATE.has(name) ? (only ? [only] : ALL_TEMPLATES) : [only ?? 'belly-forward']) {
      TEMPLATE = base
      console.log(`[avatar-sheet] wrote ${make()}`)
    }
  }
}

try {
  main()
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
}
