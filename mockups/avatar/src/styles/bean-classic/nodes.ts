/**
 * bean-classic: a tiny node-table path builder.
 *
 * Every region is authored as ONE list of anchor nodes whose coordinates are given for all three
 * keyframes side by side ([BMI 17, BMI 25, BMI 40]). That is "author BMI 17, duplicate, drag the
 * nodes" written down compactly: the node list (and so the command sequence M + n×C + Z) is shared
 * by every keyframe by construction; only the numbers differ.
 *
 * Handles are derived from the anchors (Bean Heads-like rounded shapes without hand-placing every
 * handle): a smooth node's tangent points from its previous to its next neighbour with handle
 * lengths of one third of the adjacent chords (× tension); a corner node aims each handle at its
 * neighbour. Coordinates use dx = distance LEFT of the centre line (x = 500 − dx), so the numbers
 * read as half-widths.
 */
export type V = number | readonly [number, number, number]

export interface Node {
  /** distance left of the centre line (x = 500 − dx); a number means the same for all keyframes */
  dx: V
  y: V
  /** corner node (handles aim at the neighbours) */
  c?: boolean
  /** handle tension, default 1 */
  t?: number
  /**
   * Tangent override (degrees, canvas frame: 0 = +x, 90 = +y/down) for the direction of travel
   * on the viewer-left side. Mirrored sides derive their own tangent. Used for rounded hairpins
   * such as the armpit.
   */
  a?: number
}

export const CX = 500
const pick = (v: V, k: number): number => (typeof v === 'number' ? v : v[k])
const r2 = (x: number): string => {
  const r = Math.round(x * 100) / 100
  return Object.is(r, -0) ? '0' : String(r)
}

interface Pt {
  x: number
  y: number
  c: boolean
  t: number
  /** unit tangent override */
  u?: [number, number]
}

function closedPath(pts: Pt[]): string {
  const n = pts.length
  const hin: [number, number][] = []
  const hout: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const p = pts[i]
    const a = pts[(i - 1 + n) % n]
    const b = pts[(i + 1) % n]
    if (p.u) {
      const li = (Math.hypot(p.x - a.x, p.y - a.y) / 3) * p.t
      const lo = (Math.hypot(b.x - p.x, b.y - p.y) / 3) * p.t
      hin.push([p.x - p.u[0] * li, p.y - p.u[1] * li])
      hout.push([p.x + p.u[0] * lo, p.y + p.u[1] * lo])
    } else if (p.c) {
      const s = 0.3 * p.t
      hin.push([p.x + (a.x - p.x) * s, p.y + (a.y - p.y) * s])
      hout.push([p.x + (b.x - p.x) * s, p.y + (b.y - p.y) * s])
    } else {
      let ux = b.x - a.x
      let uy = b.y - a.y
      const L = Math.hypot(ux, uy) || 1
      ux /= L
      uy /= L
      const li = (Math.hypot(p.x - a.x, p.y - a.y) / 3) * p.t
      const lo = (Math.hypot(b.x - p.x, b.y - p.y) / 3) * p.t
      hin.push([p.x - ux * li, p.y - uy * li])
      hout.push([p.x + ux * lo, p.y + uy * lo])
    }
  }
  const P = (q: [number, number] | Pt) => (Array.isArray(q) ? `${r2(q[0])},${r2(q[1])}` : `${r2(q.x)},${r2(q.y)}`)
  let d = `M${P(pts[0])}`
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    d += ` C${P(hout[i])} ${P(hin[j])} ${P(pts[j])}`
  }
  return d + ' Z'
}

const toPt = (nd: Node, k: number, side: 1 | -1, reversed = false): Pt => {
  let u: [number, number] | undefined
  if (nd.a !== undefined) {
    const r = (nd.a * Math.PI) / 180
    let tx = Math.cos(r)
    let ty = Math.sin(r)
    if (side === -1) tx = -tx // mirror
    if (reversed) {
      tx = -tx
      ty = -ty
    }
    u = [tx, ty]
  }
  return { x: CX - side * pick(nd.dx, k), y: pick(nd.y, k), c: !!nd.c, t: nd.t ?? 1, u }
}

/** An open-sided region (arm, sleeve): nodes in drawing order, on the viewer-left side. */
export function loopPath(nodes: Node[], k: number): string {
  return closedPath(nodes.map((nd) => toPt(nd, k, 1)))
}

/**
 * A left/right-symmetric region: `top` and `bottom` lie on the centre line (their dx is ignored),
 * `left` runs from top to bottom down the viewer-left side; the right side is its mirror.
 */
export function symPath(top: Node, left: Node[], bottom: Node, k: number): string {
  const axis = (nd: Node): Pt => ({ x: CX, y: pick(nd.y, k), c: !!nd.c, t: nd.t ?? 1 })
  const L = left.map((nd) => toPt(nd, k, 1))
  const R = [...left].reverse().map((nd) => toPt(nd, k, -1, true))
  return closedPath([axis(top), ...L, axis(bottom), ...R])
}
