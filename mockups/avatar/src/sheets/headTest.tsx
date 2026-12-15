/**
 * out/head-test.png (+ .svg): the bare BeanHead across moods, modifiers, outline variants, hair
 * styles and accessories, plus a row at true phone scale. Entry point: scripts/render-head-test.ts
 */
import React from 'react'
import { BeanHead, HAIR_COLORS, SKIN_TONES, type BeanHeadProps, type HairStyle } from '../head/BeanHead'
import { healthFilter, vitality } from '../lib/params'
import { assertFontsRender, BG, CARD, Label, MUTED, toSvgString, writeImage } from '../lib/render'

const W = 1640
const VB = { x: 100, y: 0, w: 800, h: 900 } // head-only viewBox in head units
const PHONE_UNITS_PER_PX = 2300 / 240 // suggested 2300-unit canvas shown 240 px tall

interface Cell {
  label: string
  props: BeanHeadProps
  defs?: React.ReactNode
}

let uid = 0
function Head(props: { x: number; y: number; w: number; cell: Cell }) {
  const { x, y, w, cell } = props
  const h = (w * VB.h) / VB.w
  const id = `ht${uid++}-`
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={14} fill={CARD} />
      <svg x={x} y={y} width={w} height={h} viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}>
        {cell.defs}
        <BeanHead idPrefix={id} {...cell.props} />
      </svg>
      <Label x={x + w / 2} y={y + h + 22} size={17} anchor="middle">
        {cell.label}
      </Label>
    </g>
  )
}

function Row(props: { y: number; title: string; note?: string; cells: Cell[]; cellW: number; gap: number }) {
  const { y, title, note, cells, cellW, gap } = props
  return (
    <g>
      <Label x={40} y={y} size={22} weight={700}>
        {title}
      </Label>
      {note && (
        <Label x={40} y={y + 22} size={15} color={MUTED}>
          {note}
        </Label>
      )}
      {cells.map((c, i) => (
        <Head key={i} x={40 + i * (cellW + gap)} y={y + 36} w={cellW} cell={c} />
      ))}
    </g>
  )
}

const rowH = (cellW: number) => 36 + (cellW * VB.h) / VB.w + 50

export function renderHeadTest(): string {
  assertFontsRender()
  const moods = [-1, -0.5, 0, 0.5, 1]
  const moodLabel = (m: number) => `m = ${m > 0 ? '+' : m < 0 ? '−' : ''}${Math.abs(m)}`

  const v40 = vitality(40)
  const v16 = vitality(16)
  const filt40 = healthFilter('hf40', 40)
  const filt16 = healthFilter('hf16', 16)

  const hairStyles: HairStyle[] = ['short', 'bob', 'long', 'pixie', 'buzz', 'afro', 'bun', 'balding']

  const rows: { title: string; note?: string; cells: Cell[]; cellW: number; gap: number }[] = [
    {
      title: 'Mood m (one continuous mouth path, brow angle, eye openness)',
      cells: moods.map((m) => ({ label: moodLabel(m), props: { m } })),
      cellW: 290,
      gap: 25,
    },
    {
      title: 'Modifiers',
      note: 'blush / tired / faceFullness each at 1, fullness 0.5, and the BMI 40 / BMI 16 vitality looks with the skin-only health filter',
      cells: [
        { label: 'blush = 1', props: { blush: 1 } },
        { label: 'tired = 1', props: { tired: 1 } },
        { label: 'faceFullness = 0.5', props: { faceFullness: 0.5 } },
        { label: 'faceFullness = 1', props: { faceFullness: 1 } },
        {
          label: 'BMI 40 vitality + filter',
          defs: <defs>{filt40}</defs>,
          props: { faceFullness: 0.9, blush: v40.flush, tired: v40.tired, sweat: v40.sweat, skinFilterId: 'hf40' },
        },
        {
          label: 'BMI 16 vitality + filter',
          defs: <defs>{filt16}</defs>,
          props: { tired: v16.tired, skinFilterId: 'hf16' },
        },
      ],
      cellW: 240,
      gap: 25,
    },
    {
      title: 'Outline variants',
      cells: [
        { label: 'outline 12 #592d3d', props: {} },
        { label: 'outline 8 warm brown', props: { outline: { color: '#7A4B35', width: 8 } } },
        { label: 'outline 0 (none)', props: { outline: { color: '#592d3d', width: 0 } } },
        { label: 'outline 0, m = −1', props: { outline: { color: '#592d3d', width: 0 }, m: -1 } },
        { label: 'outline 0, m = +1', props: { outline: { color: '#592d3d', width: 0 }, m: 1 } },
        { label: 'outline 0, full 1, tired', props: { outline: { color: '#592d3d', width: 0 }, faceFullness: 1, tired: 1, blush: 1 } },
      ],
      cellW: 240,
      gap: 25,
    },
    {
      title: 'Hair styles (upstream)',
      cells: hairStyles.map((s) => ({ label: s, props: { hairStyle: s } })),
      cellW: 180,
      gap: 22,
    },
    {
      title: 'Upstream extras (editor later) + skin tones',
      cells: [
        { label: 'beanie', props: { hat: 'beanie' } },
        { label: 'bob + turban', props: { hat: 'turban', hairStyle: 'bob' } },
        { label: 'round glasses', props: { accessory: 'roundGlasses' } },
        { label: 'stubble', props: { facialHair: 'stubble' } },
        { label: 'medium beard', props: { facialHair: 'mediumBeard', hairColor: HAIR_COLORS.black } },
        { label: 'light + lashes', props: { skin: SKIN_TONES.light, lashes: true, hairStyle: 'long', hairColor: HAIR_COLORS.blonde } },
        { label: 'black + afro', props: { skin: SKIN_TONES.black, hairStyle: 'afro', hairColor: HAIR_COLORS.black } },
        { label: 'yellow + bun', props: { skin: SKIN_TONES.yellow, hairStyle: 'bun', m: 0.6 } },
      ],
      cellW: 180,
      gap: 22,
    },
  ]

  const els: React.ReactNode[] = []
  let y = 50
  els.push(
    <Label key="t" x={40} y={y} size={30} weight={700}>
      BeanHead test — default identity (short, dark brown, brown skin)
    </Label>,
  )
  y += 40
  for (const r of rows) {
    els.push(<Row key={r.title} y={y} {...r} />)
    y += rowH(r.cellW) + 14
  }

  // Phone scale row: the figure canvas (2300 units) is ~240 px tall on the phone at 1×.
  els.push(
    <Label key="pt" x={40} y={y} size={22} weight={700}>
      True phone scale (1×): canvas 2300 units → 240 px, face ≈ 56 px wide
    </Label>,
  )
  const pw = VB.w / PHONE_UNITS_PER_PX
  const ph = VB.h / PHONE_UNITS_PER_PX
  const variants: Cell[] = [
    ...moods.map((m) => ({ label: moodLabel(m), props: { m } })),
    { label: 'm −1, BMI 40 look', defs: <defs>{healthFilter('hf40b', 40)}</defs>, props: { m: -1, faceFullness: 0.9, blush: v40.flush, tired: v40.tired, sweat: v40.sweat, skinFilterId: 'hf40b' } },
    { label: 'm −1, BMI 16 look', defs: <defs>{healthFilter('hf16b', 16)}</defs>, props: { m: -1, tired: v16.tired, skinFilterId: 'hf16b' } },
    { label: 'm +1, outline 0', props: { m: 1, outline: { color: '#592d3d', width: 0 } } },
  ]
  variants.forEach((c, i) => {
    const x = 40 + i * 140
    const id = `ph${i}-`
    els.push(
      <g key={`ph${i}`}>
        <svg x={x + (120 - pw) / 2} y={y + 24} width={pw} height={ph} viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}>
          {c.defs}
          <BeanHead idPrefix={id} {...c.props} />
        </svg>
        <Label x={x + 60} y={y + 24 + ph + 18} size={13} anchor="middle">
          {c.label}
        </Label>
      </g>,
    )
  })
  y += 24 + ph + 40

  const H = Math.ceil(y)
  const svg = toSvgString(
    <>
      <rect width={W} height={H} fill={BG} />
      {els}
    </>,
    W,
    H,
  )
  const file = writeImage('head-test', svg, { width: W, withSvg: true })
  console.log(`wrote ${file} (${W}×${H})`)
  return file
}
