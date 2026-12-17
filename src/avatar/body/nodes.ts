/**
 * A tiny node-table DSL for authoring lerp-able closed cubic paths.
 *
 * A region is a list of ROWS; each row is ONE node written at the three keyframe BMIs side by side
 * (17 | 25 | 40). The BMI 17 column was authored first; the 25 and 40 columns are the same node
 * dragged to a new place (and its tangent turned). Every keyframe is emitted from the same row
 * list by the same code, so the command letters and argument counts are identical by construction
 * ("M C C ... C Z"); structure.test.ts then verifies it for every template.
 *
 * A node is [x, y, a?, b?, li?, lo?]:
 *   a   direction of travel ARRIVING at the node, in degrees (SVG: 0 = +x/right, 90 = +y/down).
 *       null/omitted = auto: Catmull-Rom tangent (direction from the previous to the next node),
 *       so runs of auto nodes are smooth and cannot wobble.
 *   b   direction of travel LEAVING the node; null/omitted = smooth node (b = a).
 *   li  in-handle length; null/omitted = auto (K x chord of the incoming segment).
 *   lo  out-handle length; null/omitted = auto (K x chord of the outgoing segment).
 */
import { at, type PathKeyframe } from '../lib/path'

export const KEYFRAME_BMIS = [17, 25, 40] as const

export type N = [x: number, y: number, a?: number | null, b?: number | null, li?: number | null, lo?: number | null]
/** One node at BMI 17, 25 and 40. */
export type Row = readonly [N, N, N]

interface Node {
  x: number
  y: number
  a: number | null
  b: number | null
  li: number | null
  lo: number | null
}

interface ResolvedNode extends Omit<Node, 'a' | 'b'> {
  a: number
  b: number
}

const K = 0.36
const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
const r2 = (v: number) => Math.round(v * 100) / 100
const pt = (x: number, y: number) => `${r2(x)},${r2(y)}`

const toNode = ([x, y, a, b, li, lo]: N): Node => ({ x, y, a: a ?? null, b: b ?? null, li: li ?? null, lo: lo ?? null })

/** Fill in auto tangents (Catmull-Rom) on a closed ring. */
function resolve(ring: readonly Node[]): ResolvedNode[] {
  const n = ring.length
  return ring.map((p, i) => {
    const prev = at(ring, (i - 1 + n) % n, 'ring')
    const next = at(ring, (i + 1) % n, 'ring')
    const auto = deg(Math.atan2(next.y - prev.y, next.x - prev.x))
    const a = p.a ?? auto
    return { x: p.x, y: p.y, a, b: p.b ?? a, li: p.li, lo: p.lo }
  })
}

/** Closed path through the nodes: M n0 (C ...) x n Z. */
function closedPath(ring: readonly Node[]): string {
  const nodes = resolve(ring)
  const first = at(nodes, 0, 'nodes')
  let d = `M${pt(first.x, first.y)}`
  for (let i = 0; i < nodes.length; i++) {
    const A = at(nodes, i, 'nodes')
    const B = at(nodes, (i + 1) % nodes.length, 'nodes')
    const chord = Math.hypot(B.x - A.x, B.y - A.y)
    const lo = A.lo ?? chord * K
    const li = B.li ?? chord * K
    const c1 = pt(A.x + Math.cos(rad(A.b)) * lo, A.y + Math.sin(rad(A.b)) * lo)
    const c2 = pt(B.x - Math.cos(rad(B.a)) * li, B.y - Math.sin(rad(B.a)) * li)
    d += ` C${c1} ${c2} ${pt(B.x, B.y)}`
  }
  return d + ' Z'
}

const neg = (v: number | null) => (v == null ? null : -v)

/**
 * Left half -> full outline, mirror-symmetric about x = 500. The first row is the top centre node
 * and the last row the bottom centre node (both get x = 500 and a horizontal tangent); the half
 * runs top -> down the viewer-left side -> bottom, and the right side is its mirror image traversed
 * back up. A reflected direction theta traversed in reverse is -theta.
 */
function mirrorHalf(half: readonly Node[]): Node[] {
  const top: Node = { ...at(half, 0, 'half'), x: 500, a: 180, b: 180 }
  top.li = top.lo
  const bot: Node = { ...at(half, half.length - 1, 'half'), x: 500, a: 0, b: 0 }
  bot.lo = bot.li
  const mid = half.slice(1, -1)
  const mirrored: Node[] = [...mid].reverse().map((p) => ({
    x: 1000 - p.x,
    y: p.y,
    a: p.b == null ? neg(p.a) : -p.b,
    b: p.b == null ? null : neg(p.a),
    li: p.lo,
    lo: p.li,
  }))
  return [top, ...mid, bot, ...mirrored]
}

/** Keyframes (BMI 17 / 25 / 40) of a region authored as rows. `symmetric` = the rows are the left half. */
export function region(rows: readonly Row[], symmetric = false): PathKeyframe[] {
  return KEYFRAME_BMIS.map((bmi, k) => {
    const nodes = rows.map((r) => toNode(at(r, k, 'row')))
    return { bmi, d: closedPath(symmetric ? mirrorHalf(nodes) : nodes) }
  })
}

/** Build a row from one function evaluated at each keyframe index (0 = BMI 17, 1 = 25, 2 = 40). */
export const rowOf = (fn: (k: 0 | 1 | 2) => N): Row => [fn(0), fn(1), fn(2)]

/** Shorthand for a hand-written row: the node at BMI 17, 25 and 40. */
export const row = (a: N, b: N, c: N): Row => [a, b, c]
