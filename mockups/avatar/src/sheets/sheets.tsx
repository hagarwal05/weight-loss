/**
 * Sheet layouts: <id>-sheet (3×3), <id>-morph (BMI strip + region overlay), <id>-phone (true
 * phone size), compare (all styles side by side).
 */
import { f as fOf, h as hOf, vitality } from '../lib/params'
import { piecewise } from '../lib/path'
import {
  assertFontsRender,
  BG,
  CARD,
  cellPrefix,
  Figure,
  INK,
  Label,
  MOODS,
  MUTED,
  opaqueBBox,
  toSvgString,
  writeImage,
} from '../lib/render'
import { renderArgs } from '../styles/registry'
import type { AvatarStyle } from '../styles/types'

export const SHEET_BMIS = [17, 25, 40] as const
export const MORPH_BMIS = [17, 20, 23, 25, 30, 35, 40] as const
export const PHONE_FIGURE_PX = 240
/** Bean Heads face diameter in head units. */
const FACE_DIAMETER = 533.5

const signed = (x: number, digits = 2) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(digits)
const mLabel = (m: number) => `m = ${m === 0 ? '0' : signed(m, 0)}`

function Chip(props: { x: number; y: number; text: string | null; size?: number }) {
  if (!props.text) return null
  const size = props.size ?? 15
  const w = props.text.length * size * 0.56 + size * 1.4
  return (
    <g>
      <rect x={props.x} y={props.y - size * 1.05} width={w} height={size * 1.55} rx={size * 0.77} fill="#ECE3D6" />
      <Label x={props.x + size * 0.7} y={props.y} size={size} color={INK}>
        {props.text}
      </Label>
    </g>
  )
}

function Title(props: { style: AvatarStyle; subtitle: string; width: number }) {
  return (
    <g>
      <Label x={48} y={64} size={40} weight={700}>
        {props.style.name}
      </Label>
      <Label x={48} y={100} size={22} color={MUTED}>
        {props.style.tagline}
      </Label>
      <Label x={props.width - 48} y={64} size={16} anchor="end" color={MUTED}>
        {props.subtitle}
      </Label>
    </g>
  )
}

// ---------------------------------------------------------------------------------------------
// 3×3 sheet
// ---------------------------------------------------------------------------------------------

export function renderSheet(style: AvatarStyle): string[] {
  assertFontsRender()
  const W = 1680
  const left = 48
  const headerW = 190
  const gap = 24
  const cellW = (W - left * 2 - headerW - gap * 2) / 3
  const figH = 600
  const cellH = figH + 54
  const top = 170
  const rows = SHEET_BMIS.map((bmi, r) => {
    const y = top + r * (cellH + gap)
    const v = vitality(bmi)
    return (
      <g key={bmi}>
        <Label x={left} y={y + 40} size={30} weight={700}>
          {`BMI ${bmi}`}
        </Label>
        <Label x={left} y={y + 70} size={16} color={MUTED}>
          {`f ${fOf(bmi).toFixed(2)} · h ${signed(hOf(bmi))}`}
        </Label>
        <Chip x={left} y={y + 104} text={v.chip} />
        {MOODS.map((mood, c) => {
          const x = left + headerW + c * (cellW + gap)
          return (
            <g key={mood.name}>
              <rect x={x} y={y} width={cellW} height={cellH} rx={18} fill={CARD} />
              <Figure style={style} args={renderArgs(bmi, mood.m, cellPrefix('s', bmi, mood.m))} x={x + 8} y={y + 10} w={cellW - 16} h={figH} />
              <Label x={x + cellW / 2} y={y + cellH - 18} size={19} anchor="middle">
                {`BMI ${bmi} · ${mood.name}`}
              </Label>
            </g>
          )
        })}
      </g>
    )
  })
  const colHeads = MOODS.map((mood, c) => (
    <Label key={mood.name} x={left + headerW + c * (cellW + gap) + cellW / 2} y={top - 16} size={18} anchor="middle" color={MUTED}>
      {`${mood.name} (${mLabel(mood.m)})`}
    </Label>
  ))
  const H = top + 3 * (cellH + gap) + 30
  const svg = toSvgString(
    <>
      <rect width={W} height={H} fill={BG} />
      <Title style={style} width={W} subtitle={`${style.id} · canvas ${style.width}×${style.height}`} />
      {colHeads}
      {rows}
    </>,
    W,
    H,
  )
  return [writeImage(`${style.id}-sheet`, svg, { width: W, withSvg: true })]
}

// ---------------------------------------------------------------------------------------------
// Morph strip + region overlay
// ---------------------------------------------------------------------------------------------

const RAMP = ['#4C7BD9', '#3FA7C4', '#43B48A', '#8DB843', '#E0A63A', '#E0703A', '#C7405A']

export function renderMorph(style: AvatarStyle): string[] {
  assertFontsRender()
  const n = MORPH_BMIS.length
  const left = 48
  const gap = 16
  const cellW = 220
  const overlayW = 300
  const W = left * 2 + n * cellW + (n - 1) * gap + gap * 2 + overlayW
  const figH = 560
  const top = 150
  const cellH = figH + 70
  const cells = MORPH_BMIS.map((bmi, i) => {
    const x = left + i * (cellW + gap)
    const isKey = (Object.values(style.keyframes)[0] ?? []).some((k) => k.bmi === bmi)
    return (
      <g key={bmi}>
        <rect x={x} y={top} width={cellW} height={cellH} rx={16} fill={CARD} stroke={isKey ? '#D9C7AE' : 'none'} strokeWidth={3} />
        <Figure style={style} args={renderArgs(bmi, 0, cellPrefix('m', bmi))} x={x + 6} y={top + 8} w={cellW - 12} h={figH} />
        <Label x={x + cellW / 2} y={top + figH + 36} size={20} anchor="middle" weight={700}>
          {`BMI ${bmi}`}
        </Label>
        <Label x={x + cellW / 2} y={top + figH + 58} size={14} anchor="middle" color={MUTED}>
          {`f ${fOf(bmi).toFixed(2)}${isKey ? ' · keyframe' : ''}`}
        </Label>
      </g>
    )
  })
  // Overlay: every region's piecewise path at each BMI, colour-ramped, in canvas units.
  const ox = left + n * (cellW + gap) + gap
  const regions = Object.entries(style.keyframes)
  const overlay = (
    <g>
      <rect x={ox} y={top} width={overlayW} height={cellH} rx={16} fill="#FFFFFF" />
      <svg x={ox + 6} y={top + 8} width={overlayW - 12} height={figH} viewBox={`0 0 ${style.width} ${style.height}`}>
        {MORPH_BMIS.map((bmi, i) =>
          regions.map(([name, keys]) => (
            <path key={`${name}-${bmi}`} d={piecewise(keys, bmi)} fill="none" stroke={RAMP[i % RAMP.length]} strokeWidth={5} strokeLinejoin="round" opacity={0.9} />
          )),
        )}
      </svg>
      <Label x={ox + overlayW / 2} y={top + figH + 36} size={18} anchor="middle" weight={700}>
        Regions overlaid
      </Label>
      {MORPH_BMIS.map((bmi, i) => (
        <g key={bmi}>
          <rect x={ox + 22 + i * 38} y={top + figH + 48} width={14} height={14} rx={3} fill={RAMP[i % RAMP.length]} />
          <Label x={ox + 38 + i * 38} y={top + figH + 60} size={12} color={MUTED}>
            {String(bmi)}
          </Label>
        </g>
      ))}
    </g>
  )
  const H = top + cellH + 40
  const svg = toSvgString(
    <>
      <rect width={W} height={H} fill={BG} />
      <Title style={style} width={W} subtitle="neutral mood · piecewise lerp between keyframes 17 / 25 / 40" />
      {cells}
      {overlay}
    </>,
    W,
    H,
  )
  return [writeImage(`${style.id}-morph`, svg, { width: W })]
}

// ---------------------------------------------------------------------------------------------
// True phone size: canvas height → 240 px at 1×
// ---------------------------------------------------------------------------------------------

export function renderPhone(style: AvatarStyle): string[] {
  assertFontsRender()
  const figH = PHONE_FIGURE_PX
  const figW = (style.width * figH) / style.height
  const cellW = Math.max(150, Math.ceil(figW) + 24)
  const gap = 14
  const left = 24
  const top = 96
  const rowH = figH + 34
  const W = left * 2 + 3 * cellW + 2 * gap + 90
  const facePx = (FACE_DIAMETER * figH) / style.height
  const cells = SHEET_BMIS.map((bmi, r) => {
    const y = top + r * (rowH + gap)
    return (
      <g key={bmi}>
        <Label x={left} y={y + figH / 2} size={15} weight={700}>
          {`BMI ${bmi}`}
        </Label>
        {MOODS.map((mood, c) => {
          const x = left + 90 + c * (cellW + gap)
          return (
            <g key={mood.name}>
              <svg x={x + (cellW - figW) / 2} y={y} width={figW} height={figH} viewBox={`0 0 ${style.width} ${style.height}`}>
                {style.render(renderArgs(bmi, mood.m, cellPrefix('p', bmi, mood.m)))}
              </svg>
              <Label x={x + cellW / 2} y={y + figH + 18} size={12} anchor="middle" color={MUTED}>
                {`BMI ${bmi} · ${mood.name}`}
              </Label>
            </g>
          )
        })}
      </g>
    )
  })
  const H = top + 3 * (rowH + gap) + 10
  const svg = toSvgString(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={left} y={36} size={22} weight={700}>
        {style.name}
      </Label>
      <Label x={left} y={60} size={13} color={MUTED}>
        {`True phone size at 1× (1 px = 1 pt): canvas height → ${figH} px, face ≈ ${Math.round(facePx)} px wide`}
      </Label>
      {cells}
    </>,
    W,
    H,
  )
  // 1×: output width equals the SVG width, no scaling.
  return [writeImage(`${style.id}-phone`, svg, { width: W })]
}

// ---------------------------------------------------------------------------------------------
// Comparison sheet
// ---------------------------------------------------------------------------------------------

export const COMPARE_ROWS = [
  { bmi: 17, m: 0, label: 'BMI 17 · neutral' },
  { bmi: 25, m: 0, label: 'BMI 25 · neutral' },
  { bmi: 40, m: 0, label: 'BMI 40 · neutral' },
  { bmi: 25, m: 1, label: 'BMI 25 · smile' },
  { bmi: 40, m: -1, label: 'BMI 40 · frown' },
] as const

export function renderCompare(styles: AvatarStyle[]): string {
  assertFontsRender()
  const left = 48
  const headerW = 150
  const gap = 24
  const cellW = styles.length <= 3 ? 420 : 320
  const figH = 470
  const cellH = figH + 20
  const top = 250
  const gridW = headerW + styles.length * cellW + (styles.length - 1) * gap
  const W = Math.max(left * 2 + gridW, 1200)
  const x0 = (W - gridW) / 2 // grid is centred when there are few columns
  const heads = styles.map((s, c) => {
    const x = x0 + headerW + c * (cellW + gap)
    return (
      <g key={s.id}>
        <Label x={x + cellW / 2} y={top - 74} size={30} anchor="middle" weight={700}>
          {s.name}
        </Label>
        <Label x={x + cellW / 2} y={top - 40} size={15} anchor="middle" color={MUTED}>
          {s.tagline.length > 54 ? s.tagline.slice(0, 52) + '…' : s.tagline}
        </Label>
        <Label x={x + cellW / 2} y={top - 18} size={13} anchor="middle" color={MUTED}>
          {s.id}
        </Label>
      </g>
    )
  })
  const rows = COMPARE_ROWS.map((row, r) => {
    const y = top + r * (cellH + gap)
    return (
      <g key={row.label}>
        <Label x={x0} y={y + cellH / 2 - 6} size={22} weight={700}>
          {`BMI ${row.bmi}`}
        </Label>
        <Label x={x0} y={y + cellH / 2 + 20} size={17} color={MUTED}>
          {row.m < 0 ? 'frown' : row.m > 0 ? 'smile' : 'neutral'}
        </Label>
        {styles.map((s, c) => {
          const x = x0 + headerW + c * (cellW + gap)
          return (
            <g key={s.id}>
              <rect x={x} y={y} width={cellW} height={cellH} rx={18} fill={CARD} />
              <Figure style={s} args={renderArgs(row.bmi, row.m, cellPrefix('x', s.id, row.bmi, row.m))} x={x + 8} y={y + 10} w={cellW - 16} h={figH} />
            </g>
          )
        })}
      </g>
    )
  })
  const H = top + COMPARE_ROWS.length * (cellH + gap) + 24
  const svg = toSvgString(
    <>
      <rect width={W} height={H} fill={BG} />
      <Label x={left} y={64} size={40} weight={700}>
        Mirror avatar styles — comparison
      </Label>
      <Label x={left} y={98} size={18} color={MUTED}>
        Same head and identity in every column; only the body style differs.
      </Label>
      {heads}
      {rows}
    </>,
    W,
    H,
  )
  return writeImage('compare', svg, { width: W, withSvg: true })
}

// ---------------------------------------------------------------------------------------------
// Clipping probe: does the figure touch its canvas edge (i.e. is something cut off)?
// ---------------------------------------------------------------------------------------------

export function clipWarnings(style: AvatarStyle): string[] {
  const out: string[] = []
  const pxW = 400
  for (const bmi of SHEET_BMIS) {
    for (const mood of MOODS) {
      const svg = toSvgString(style.render(renderArgs(bmi, mood.m, cellPrefix('clip', bmi, mood.m))), style.width, style.height)
      let b: ReturnType<typeof opaqueBBox>
      try {
        b = opaqueBBox(svg, pxW)
      } catch (e) {
        out.push(`BMI ${bmi} ${mood.name}: could not rasterise the bare canvas (${(e as Error).message.split('.')[0]})`)
        continue
      }
      if (b.x1 < 0) {
        out.push(`BMI ${bmi} ${mood.name}: nothing visible on the canvas`)
        continue
      }
      const edges = [b.x0 <= 0 && 'left', b.y0 <= 0 && 'top', b.x1 >= b.w - 1 && 'right', b.y1 >= b.h - 1 && 'bottom'].filter(Boolean)
      if (edges.length) out.push(`BMI ${bmi} ${mood.name}: figure touches the canvas ${edges.join('/')} edge — probably clipped`)
    }
  }
  return out
}
