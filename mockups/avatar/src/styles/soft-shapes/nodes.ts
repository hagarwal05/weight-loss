/**
 * Soft Shapes authoring helper: closed cubic paths from anchor-node tables.
 *
 * A node is a literal tuple, so each keyframe is a hand-authored table and the BMI 25 / 40 tables
 * are copies of the BMI 17 table with only numbers moved. Every table of a region has the same
 * node count, so the generated `d` strings have identical command structure by construction.
 *
 *   smooth node  [x, y, angle, inLen, outLen]              (collinear handles: no kinks)
 *   corner node  [x, y, inAngle, inLen, outAngle, outLen]
 *
 * Angles are the direction of travel in SVG degrees (0 = right, 90 = down, 180 = left, 270 = up).
 */
import { parsePath, serializePath } from '../../lib/path'

export type Node = readonly [number, number, number, number, number] | readonly [number, number, number, number, number, number]

const r2 = (v: number) => Math.round(v * 100) / 100
const rad = (deg: number) => (deg * Math.PI) / 180

function handles(n: Node) {
  const [x, y] = n
  const [ai, li, ao, lo] = n.length === 6 ? [n[2], n[3], n[4], n[5]] : [n[2], n[3], n[2], n[4]]
  return {
    x,
    y,
    ix: x - li * Math.cos(rad(ai)),
    iy: y - li * Math.sin(rad(ai)),
    ox: x + lo * Math.cos(rad(ao)),
    oy: y + lo * Math.sin(rad(ao)),
  }
}

const P = (x: number, y: number) => `${r2(x)},${r2(y)}`

/** Closed path through the nodes in order: M + one C per node + Z. */
export function closedPath(nodes: readonly Node[]): string {
  const h = nodes.map(handles)
  let d = `M${P(h[0].x, h[0].y)}`
  for (let i = 0; i < h.length; i++) {
    const a = h[i]
    const b = h[(i + 1) % h.length]
    d += ` C${P(a.ox, a.oy)} ${P(b.ix, b.iy)} ${P(b.x, b.y)}`
  }
  return d + ' Z'
}

/** Mirror a node about x = cx and reverse its travel direction. */
function mirrorNode(n: Node, cx: number): Node {
  if (n.length === 6) return [2 * cx - n[0], n[1], -n[4], n[5], -n[2], n[3]]
  return [2 * cx - n[0], n[1], -n[2], n[4], n[3]]
}

/**
 * Left-right symmetric closed path from its viewer-left half. `half[0]` is on the axis heading
 * left (angle 180) and the last node is on the axis heading right (angle 0); the right half is
 * the mirror image traversed back up.
 */
export function symPath(half: readonly Node[], cx = 500): string {
  const right: Node[] = []
  for (let i = half.length - 2; i >= 1; i--) right.push(mirrorNode(half[i], cx))
  return closedPath([...half, ...right])
}

/** Apply a point warp to every coordinate pair of an absolute M/C/L/Z path (anchors and handles). */
export function warpPath(d: string, fn: (x: number, y: number) => [number, number]): string {
  return serializePath(
    parsePath(d).map((c) => {
      const a = [...c.args]
      for (let i = 0; i + 1 < a.length; i += 2) {
        const [x, y] = fn(a[i], a[i + 1])
        a[i] = x
        a[i + 1] = y
      }
      return { cmd: c.cmd, args: a }
    }),
  )
}
