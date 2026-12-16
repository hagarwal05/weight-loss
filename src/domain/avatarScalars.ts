/**
 * Fatness f and health h as pure functions of the (trend) BMI (REPORT §4.2). SHARED between the
 * avatar renderer (src/avatar) and the domain logic (src/domain/avatarParams.ts, which adds mood,
 * hysteresis and the per-day cap). Keep signatures stable.
 */

type Anchor = readonly [bmi: number, value: number]

function piecewise(anchors: readonly Anchor[], x: number): number {
  const first = anchors[0]!
  const last = anchors[anchors.length - 1]!
  if (x <= first[0]) return first[1]
  if (x >= last[0]) return last[1]
  for (let i = 1; i < anchors.length; i++) {
    const [x1, y1] = anchors[i]!
    if (x <= x1) {
      const [x0, y0] = anchors[i - 1]!
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    }
  }
  return last[1]
}

/** REPORT §4.2 table: 15→0, 18.5→0.15, 22→0.35, 25→0.5, 30→0.65, 35→0.8, 40→0.9, 45→1. */
export const F_ANCHORS: readonly Anchor[] = [
  [15, 0],
  [18.5, 0.15],
  [22, 0.35],
  [25, 0.5],
  [30, 0.65],
  [35, 0.8],
  [40, 0.9],
  [45, 1],
]

/**
 * REPORT §4.2: −1 at ≤16, ramp to 0 at 18.5–25, +0.2 at 25–30, +0.5 at 30–35, +0.8 at 35–40,
 * +1 at ≥40, implemented as the continuous piecewise-linear function through each band's value at
 * the band centre (27.5→0.2, 32.5→0.5, 37.5→0.8).
 */
export const H_ANCHORS: readonly Anchor[] = [
  [16, -1],
  [18.5, 0],
  [25, 0],
  [27.5, 0.2],
  [32.5, 0.5],
  [37.5, 0.8],
  [40, 1],
]

/** Fatness f ∈ [0, 1]. */
export const fatness = (bmi: number): number => piecewise(F_ANCHORS, bmi)

/** Health h ∈ [−1, 1]. */
export const health = (bmi: number): number => piecewise(H_ANCHORS, bmi)
