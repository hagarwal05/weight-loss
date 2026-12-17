/**
 * Tiny path geometry for tests and tooling: flatten a cubic path into a polygon, point-in-polygon, and
 * the x extent of a polygon at a height. Not used at runtime.
 */
import { at, parsePath } from './path'

export type Pt = readonly [x: number, y: number]

/** Sample a path of M / C / L / Z commands into a polygon (every curve in `steps` segments). */
export function flattenPath(d: string, steps = 24): Pt[] {
  const out: Pt[] = []
  let cur: Pt = [0, 0]
  for (const c of parsePath(d)) {
    const a = c.args
    if (c.cmd === 'M' || c.cmd === 'L') {
      cur = [at(a, 0), at(a, 1)]
      out.push(cur)
    } else if (c.cmd === 'C') {
      const [x0, y0] = cur
      const [x1, y1, x2, y2, x3, y3] = [at(a, 0), at(a, 1), at(a, 2), at(a, 3), at(a, 4), at(a, 5)]
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const u = 1 - t
        out.push([
          u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        ])
      }
      cur = [x3, y3]
    } else if (c.cmd !== 'Z') {
      throw new Error(`flattenPath: unsupported command '${c.cmd}'`)
    }
  }
  return out
}

export function bounds(poly: readonly Pt[]): { x0: number; y0: number; x1: number; y1: number } {
  const xs = poly.map((p) => p[0])
  const ys = poly.map((p) => p[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** The x values where the polygon's edges cross the horizontal line at `y`, ascending. */
export function xsAtY(poly: readonly Pt[], y: number): number[] {
  const xs: number[] = []
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = at(poly, i)
    const [bx, by] = at(poly, (i + 1) % poly.length)
    if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
  }
  return xs.sort((p, q) => p - q)
}
