/** @jsxRuntime automatic */
/** @jsxImportSource react */
/**
 * Proportions sheet: rows = presets (height / shoulders / hips / build / chest), columns = BMI 17 / 22 / 38,
 * neutral mood, every figure at ONE scale so height differences show.
 *
 *   npx tsx --tsconfig tsconfig.app.json scripts/avatar-proportions.tsx [--detail] [--joins] [--rows=2-4] [--base=hip-forward|neutral]
 *
 * Writes artifacts/avatar-body/proportions.png; --detail adds proportions-detail.png (large
 * single figures of the extremes), --joins adds proportions-joins.png (zoomed shoulders / neck /
 * chest / hips at the slider ends) and --rows=a-b writes only those preset rows, larger, as
 * proportions-rows-a-b.png for close review. scripts/avatar-sheet.tsx cannot be imported (it renders every sheet when
 * loaded), so this reuses only its rasteriser worker (scripts/resvg-worker.mjs: resvg runs in a child
 * process because it can abort the whole process on degenerate inputs).
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderToStaticMarkup } from 'react-dom/server'
import { Resvg } from '@resvg/resvg-js'
import type { ReactElement, ReactNode } from 'react'
import { AVATAR_WIDTH, AvatarFigure } from '../src/avatar/Figure'
import { figureHeight } from '../src/avatar/body/proportions'
import { BODY_BASES, DEFAULT_AVATAR_LOOK, type AvatarLook, type BodyBase } from '../src/avatar/config'
import { resolveLook } from '../src/avatar/palettes'
import { figureArgs } from '../src/avatar/render'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(path.resolve(HERE, '..'), 'artifacts', 'avatar-body')
const WORKER = path.join(HERE, 'resvg-worker.mjs')

const baseArg = process.argv.find((a) => a.startsWith('--base='))?.slice('--base='.length)
const BASE: BodyBase = BODY_BASES.find((b) => b === baseArg) ?? 'belly-forward'
/** Output name suffix: nothing for the default base, so proportions.png stays the documented file. */
const SUFFIX = BASE === 'belly-forward' ? '' : `-${BASE}`

const BG = '#FBF8F3'
const CARD = '#F4EEE5'
const INK = '#3B2F33'
const MUTED = '#8A7D78'
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif"
const RESVG_FONT = { loadSystemFonts: true, defaultFontFamily: 'Helvetica Neue', sansSerifFamily: 'Helvetica Neue' }

function toSvg(content: ReactElement, width: number, height: number): string {
  const markup = renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT}>
      {content}
    </svg>,
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}\n`
}

function rasterise(svg: string, width: number): Buffer {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-proportions-'))
  const inFile = path.join(dir, 'in.svg')
  const outFile = path.join(dir, 'out.png')
  try {
    fs.writeFileSync(inFile, svg)
    const options = { fitTo: { mode: 'width', value: Math.round(width) }, background: BG, font: RESVG_FONT, shapeRendering: 2, textRendering: 1, logLevel: 'error' }
    const res = spawnSync(process.execPath, [WORKER, 'png', inFile, outFile, JSON.stringify(options)], { encoding: 'utf8', maxBuffer: 1 << 20 })
    if (res.status !== 0 || !fs.existsSync(outFile)) {
      const keep = path.join(os.tmpdir(), `mirror-proportions-failed-${Date.now()}.svg`)
      fs.copyFileSync(inFile, keep)
      throw new Error(`resvg failed (exit ${res.status ?? res.signal}); SVG kept at ${keep}\n${(res.stderr || '').split('\n').slice(0, 3).join('\n')}`)
    }
    return fs.readFileSync(outFile)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** resvg drops text silently when no font matches; render a label and count dark pixels. */
function assertFonts(): void {
  const svg = toSvg(<text x={10} y={60} fontSize={48} fill="#000">BMI 20 · wider hips</text>, 500, 80)
  const px = new Resvg(svg, { background: '#ffffff', font: RESVG_FONT, logLevel: 'off' }).render().pixels
  let dark = 0
  for (let i = 0; i < px.length; i += 4) if ((px[i] ?? 255) < 128) dark++
  if (dark < 500) throw new Error(`Label text did not render (${dark} dark pixels): no usable system font for ${FONT}`)
}

function write(name: string, svg: string, width: number): string {
  fs.mkdirSync(OUT, { recursive: true })
  const file = path.join(OUT, `${name}.png`)
  fs.writeFileSync(file, rasterise(svg, width))
  return file
}

// ---------------------------------------------------------------------------------------------

type Body = Pick<AvatarLook, 'height' | 'shoulders' | 'hips' | 'build' | 'chest'>
interface Preset {
  name: string
  note: string
  body: Partial<Body>
}

const PRESETS: Preset[] = [
  { name: 'Default', note: 'all sliders at 0', body: {} },
  { name: 'Tall, broad shoulders', note: 'height +1, shoulders +1', body: { height: 1, shoulders: 1 } },
  { name: 'Short, wide hips', note: 'height -1, hips +1', body: { height: -1, hips: 1 } },
  { name: 'Narrow, slimmer build', note: 'shoulders, hips -1, build -3', body: { shoulders: -1, hips: -1, build: -3 } },
  { name: 'Bust', note: 'chest: bust', body: { chest: 'bust' } },
  { name: 'Everything +1', note: 'all +1, build +5, bust', body: { height: 1, shoulders: 1, hips: 1, build: 5, chest: 'bust' } },
  { name: 'Everything -1', note: 'all -1, build -5', body: { height: -1, shoulders: -1, hips: -1, build: -5 } },
]
// 17 is in the low range: Build, Shoulders and Hips are not drawn there, so that column stays the default figure.
const BMIS = [17, 22, 38]

/** Pixels per body unit, shared by every cell so heights are comparable. */
const SCALE = 0.15
const CELL_W = 230
const CELL_H = Math.ceil(figureHeight({ height: 1 }) * SCALE) + 20
const GAP = 12
const LABEL_W = 250
const TOP = 120

const Label = (p: { x: number; y: number; size: number; children: ReactNode; anchor?: 'start' | 'middle' | 'end'; weight?: number; color?: string }): ReactElement => (
  <text x={p.x} y={p.y} fontSize={p.size} textAnchor={p.anchor ?? 'start'} fontWeight={p.weight ?? 400} fill={p.color ?? INK}>
    {p.children}
  </text>
)

function Figure(props: { bmi: number; body: Partial<Body>; key2: string; x: number; y: number; scale: number }): ReactElement {
  const look = resolveLook({ ...DEFAULT_AVATAR_LOOK, bodyBase: BASE, ...props.body })
  const args = figureArgs({ bmi: props.bmi, m: 0, look, healthStyle: 'vitality', idPrefix: `p-${props.key2}-` })
  const h = figureHeight(look)
  const w = AVATAR_WIDTH * props.scale
  const ph = h * props.scale
  return (
    <svg x={props.x} y={props.y} width={w} height={ph} viewBox={`0 0 ${AVATAR_WIDTH} ${h}`} overflow="hidden">
      <AvatarFigure {...args} />
    </svg>
  )
}

function sheet(from = 0, to = PRESETS.length - 1): string {
  const subset = from > 0 || to < PRESETS.length - 1
  const chosen = PRESETS.slice(from, to + 1)
  const W = LABEL_W + BMIS.length * (CELL_W + GAP) + 20
  const H = TOP + chosen.length * (CELL_H + 44 + GAP) + 10
  const rows = chosen.map((preset, r) => {
    const y = TOP + r * (CELL_H + 44 + GAP)
    return (
      <g key={preset.name}>
        <Label x={24} y={y + 28} size={20} weight={700}>{preset.name}</Label>
        <Label x={24} y={y + 52} size={13} color={MUTED}>{preset.note}</Label>
        {BMIS.map((bmi, c) => {
          const x = LABEL_W + c * (CELL_W + GAP)
          const fw = AVATAR_WIDTH * SCALE
          return (
            <g key={bmi}>
              <rect x={x} y={y} width={CELL_W} height={CELL_H + 44} rx={14} fill={CARD} />
              {/* Bottom-aligned: feet share a baseline, so a taller figure rises above the shorter ones. */}
              <Figure bmi={bmi} body={preset.body} key2={`${r}${c}`} x={x + (CELL_W - fw) / 2} y={y + 8 + CELL_H - figureHeight(resolveLook({ ...DEFAULT_AVATAR_LOOK, ...preset.body })) * SCALE} scale={SCALE} />
              <Label x={x + CELL_W / 2} y={y + CELL_H + 28} size={15} anchor="middle" weight={700}>{`BMI ${bmi}`}</Label>
            </g>
          )
        })}
      </g>
    )
  })
  const svg = toSvg(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={24} y={52} size={30} weight={700}>Proportions</Label>
      <Label x={24} y={80} size={15} color={MUTED}>One scale, shared floor line · neutral mood · rows = body presets, columns = BMI 17 (low range: tweaks paused) / 22 / 38</Label>
      {rows}
    </>,
    W,
    H,
  )
  return subset ? write(`proportions${SUFFIX}-rows-${from}-${to}`, svg, W * 1.7) : write(`proportions${SUFFIX}`, svg, W * 1.2)
}

/** Large single figures for the extremes, to judge smoothness (kinks, collisions, neck join). */
function detail(): string {
  const presets = [PRESETS[0], PRESETS[5], PRESETS[6]].filter((p): p is Preset => Boolean(p))
  const bmis = [22, 38]
  const scale = 0.3
  const cw = 330
  const ch = Math.ceil(figureHeight({ height: 1 }) * scale) + 10
  const W = 20 + presets.length * bmis.length * (cw + 8)
  const H = ch + 80
  const cells = presets.flatMap((p, i) =>
    bmis.map((bmi, j) => {
      const x = 20 + (i * bmis.length + j) * (cw + 8)
      const look = resolveLook({ ...DEFAULT_AVATAR_LOOK, ...p.body })
      return (
        <g key={`${p.name}${bmi}`}>
          <rect x={x} y={50} width={cw} height={ch + 20} rx={14} fill={CARD} />
          <Figure bmi={bmi} body={p.body} key2={`d${i}${j}`} x={x + (cw - AVATAR_WIDTH * scale) / 2} y={60 + ch - figureHeight(look) * scale} scale={scale} />
          <Label x={x + cw / 2} y={36} size={14} anchor="middle" weight={700}>{`${p.name} · BMI ${bmi}`}</Label>
        </g>
      )
    }),
  )
  return write(`proportions${SUFFIX}-detail`, toSvg(<><rect width={W} height={H} fill={BG} />{cells}</>, W, H), W)
}

/**
 * Zoomed crops. The figure is rasterised once and cropped as an <image>: resvg 2.6 aborts when a
 * filtered group (the skin filter) lies entirely outside a clipped viewport.
 */
function joins(): string {
  const image = (bmi: number, body: Partial<Body>, key: string): string => {
    const look = resolveLook({ ...DEFAULT_AVATAR_LOOK, bodyBase: BASE, ...body })
    const h = figureHeight(look)
    const svg = toSvg(
      <>
        <rect width={AVATAR_WIDTH} height={h} fill={CARD} />
        <Figure bmi={bmi} body={body} key2={key} x={0} y={0} scale={1} />
      </>,
      AVATAR_WIDTH,
      h,
    )
    return `data:image/png;base64,${rasterise(svg, AVATAR_WIDTH).toString('base64')}`
  }
  const crops: { name: string; box: [number, number, number, number] }[] = [
    { name: 'shoulders + neck', box: [100, 620, 800, 700] },
    { name: 'hips + hands', box: [100, 1350, 800, 700] },
  ]
  const bodies: { name: string; body: Partial<Body> }[] = [
    { name: 'shoulders -1', body: { shoulders: -1 } },
    { name: 'shoulders +1', body: { shoulders: 1 } },
    { name: 'hips -1', body: { hips: -1 } },
    { name: 'hips +1', body: { hips: 1 } },
    { name: 'bust', body: { chest: 'bust' } },
  ]
  const bmis = [17, 25, 40]
  const cw = 280
  const ch = (cw * 700) / 800
  const left = 120
  const top = 70
  const cols = crops.flatMap((crop) => bmis.map((bmi) => ({ crop, bmi })))
  const cells = bodies.flatMap((b, bi) =>
    cols.map(({ crop, bmi }, ci) => {
      const x = left + ci * (cw + 6)
      const y = top + bi * (ch + 8)
      return (
        <g key={`${bi}${ci}`}>
          <svg x={x} y={y} width={cw} height={ch} viewBox={crop.box.join(' ')} preserveAspectRatio="xMidYMid slice" overflow="hidden">
            <image href={image(bmi, b.body, `j${bi}${ci}`)} x={0} y={0} width={AVATAR_WIDTH} height={figureHeight(resolveLook({ ...DEFAULT_AVATAR_LOOK, ...b.body }))} />
          </svg>
          {bi === 0 ? <Label x={x + cw / 2} y={top - 14} size={13} anchor="middle" weight={700}>{`${crop.name} · BMI ${bmi}`}</Label> : null}
        </g>
      )
    }),
  )
  const W = left + cols.length * (cw + 6) + 10
  const H = top + bodies.length * (ch + 8) + 10
  const labels = bodies.map((b, bi) => <Label key={b.name} x={12} y={top + bi * (ch + 8) + ch / 2} size={15} weight={700}>{b.name}</Label>)
  return write(`proportions${SUFFIX}-joins`, toSvg(<><rect width={W} height={H} fill={BG} />{labels}{cells}</>, W, H), W)
}

try {
  assertFonts()
  const rowsArg = process.argv.find((a) => a.startsWith('--rows='))?.slice('--rows='.length)
  const [from, to] = rowsArg ? rowsArg.split('-').map(Number) : [0, PRESETS.length - 1]
  console.log(`[avatar-proportions] wrote ${sheet(from, to)}`)
  if (process.argv.includes('--joins')) console.log(`[avatar-proportions] wrote ${joins()}`)
  if (process.argv.includes('--detail')) console.log(`[avatar-proportions] wrote ${detail()}`)
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
}
