/**
 * SVG path utilities for lerp-able silhouettes.
 *
 * Rule (DECISIONS D5, REPORT §17.3 §3): every morphing region is ONE closed path whose keyframes
 * have the identical command sequence (same letters, same case, same argument counts). Author the
 * BMI 17 keyframe, duplicate it, and only move nodes/handles for BMI 25 and BMI 40.
 * Interpolation happens in JS and the result is written to the `d` attribute: CSS `d`
 * animation is unsupported on iOS Safari.
 */

export interface PathCommand {
  /** Command letter exactly as authored (case matters: relative and absolute do not mix). */
  cmd: string
  args: number[]
}

export interface PathKeyframe {
  bmi: number
  d: string
}

export interface ValueKeyframe<T> {
  bmi: number
  v: T
}

const ARG_COUNT: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }

// ---------------------------------------------------------------------------------------------
// Scalars
// ---------------------------------------------------------------------------------------------

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** Inverse lerp: where x sits between a and b (unclamped). */
export const invLerp = (a: number, b: number, x: number): number => (b === a ? 0 : (x - a) / (b - a))

/** Hermite smoothstep: 0 below e0, 1 above e1, smooth in between. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp(invLerp(e0, e1, x), 0, 1)
  return t * t * (3 - 2 * t)
}

// ---------------------------------------------------------------------------------------------
// Tokenizer / parser
// ---------------------------------------------------------------------------------------------

export type PathToken = { kind: 'cmd'; value: string; pos: number } | { kind: 'num'; value: number; pos: number }

const TOKEN_RE = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|([\s,]+)|(.)/g

/** Split a path `d` string into command letters and numbers. Throws on unexpected characters. */
export function tokenize(d: string): PathToken[] {
  const out: PathToken[] = []
  TOKEN_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TOKEN_RE.exec(d))) {
    if (m[1]) out.push({ kind: 'cmd', value: m[1], pos: m.index })
    else if (m[2]) out.push({ kind: 'num', value: parseFloat(m[2]), pos: m.index })
    else if (m[4]) throw new Error(`Unexpected character '${m[4]}' at ${m.index} in path "${preview(d, m.index)}"`)
  }
  return out
}

/**
 * Parse into explicit commands. Implicit repeats ("C x y x y x y x y x y x y") are expanded into
 * separate commands of the same letter (after M/m they become L/l, per the SVG spec), so two
 * paths that differ only in how repeats are written still compare equal.
 */
export function parsePath(d: string): PathCommand[] {
  const tokens = tokenize(d)
  const cmds: PathCommand[] = []
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i]
    if (t.kind !== 'cmd') throw new Error(`Path must start with a command, got number at ${t.pos}: "${preview(d, t.pos)}"`)
    let letter = t.value
    const n = ARG_COUNT[letter.toLowerCase()]
    i++
    if (n === 0) {
      cmds.push({ cmd: letter, args: [] })
      continue
    }
    let first = true
    while (first || (i < tokens.length && tokens[i].kind === 'num')) {
      const args: number[] = []
      for (let k = 0; k < n; k++) {
        const tk = tokens[i]
        if (!tk || tk.kind !== 'num') {
          const pos = tk ? tk.pos : d.length
          throw new Error(`Command '${letter}' needs ${n} numbers, got ${k} at ${pos}: "${preview(d, pos)}"`)
        }
        args.push(tk.value)
        i++
      }
      cmds.push({ cmd: letter, args })
      if (letter === 'M') letter = 'L'
      else if (letter === 'm') letter = 'l'
      first = false
    }
  }
  return cmds
}

const fmt = (x: number): string => {
  const r = Math.round(x * 100) / 100
  return Object.is(r, -0) ? '0' : String(r)
}

export function serializePath(cmds: PathCommand[]): string {
  return cmds.map((c) => (c.args.length ? c.cmd + c.args.map(fmt).join(',') : c.cmd)).join(' ')
}

/** Compact structure signature, e.g. "M C C C C Z". */
export function pathSignature(d: string): string {
  return parsePath(d)
    .map((c) => c.cmd)
    .join(' ')
}

// ---------------------------------------------------------------------------------------------
// Structure check + lerp
// ---------------------------------------------------------------------------------------------

const parseCache = new Map<string, PathCommand[]>()
function parsed(d: string): PathCommand[] {
  let p = parseCache.get(d)
  if (!p) {
    p = parsePath(d)
    parseCache.set(d, p)
  }
  return p
}

/**
 * Throws if `a` and `b` cannot be lerped: different command count, a different letter (or case)
 * at some index, or different arc flags. The message names the first mismatch.
 */
export function assertSameStructure(a: string, b: string, label = 'path'): void {
  let pa: PathCommand[]
  let pb: PathCommand[]
  try {
    pa = parsed(a)
  } catch (e) {
    throw new Error(`${label}: first path does not parse: ${(e as Error).message}`)
  }
  try {
    pb = parsed(b)
  } catch (e) {
    throw new Error(`${label}: second path does not parse: ${(e as Error).message}`)
  }
  const n = Math.min(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    if (pa[i].cmd !== pb[i].cmd) {
      throw new Error(
        `${label}: command #${i + 1} differs: '${pa[i].cmd}' vs '${pb[i].cmd}' ` +
          `(context: …${ctx(pa, i)}… vs …${ctx(pb, i)}…)`,
      )
    }
    if (pa[i].cmd.toLowerCase() === 'a' && (pa[i].args[3] !== pb[i].args[3] || pa[i].args[4] !== pb[i].args[4])) {
      throw new Error(`${label}: arc #${i + 1} flags differ (${pa[i].args[3]},${pa[i].args[4]} vs ${pb[i].args[3]},${pb[i].args[4]})`)
    }
  }
  if (pa.length !== pb.length) {
    const longer = pa.length > pb.length ? pa : pb
    throw new Error(
      `${label}: command count differs: ${pa.length} vs ${pb.length}; first extra command is #${n + 1} ` +
        `'${longer[n].cmd}' (${serializePath([longer[n]])})`,
    )
  }
}

/** Linear interpolation of two structurally identical paths. t is not clamped. */
export function lerpPath(a: string, b: string, t: number): string {
  if (t === 0) return serializePath(parsed(a))
  if (t === 1) return serializePath(parsed(b))
  assertSameStructure(a, b, 'lerpPath')
  const pa = parsed(a)
  const pb = parsed(b)
  return serializePath(
    pa.map((c, i) => {
      const isArc = c.cmd.toLowerCase() === 'a'
      return {
        cmd: c.cmd,
        args: c.args.map((v, k) => (isArc && (k === 3 || k === 4) ? v : lerp(v, pb[i].args[k], t))),
      }
    }),
  )
}

function bracket<T extends { bmi: number }>(keys: readonly T[], bmi: number): [T, T, number] {
  if (keys.length === 0) throw new Error('piecewise: no keyframes')
  const sorted = [...keys].sort((p, q) => p.bmi - q.bmi)
  if (bmi <= sorted[0].bmi) return [sorted[0], sorted[0], 0]
  const last = sorted[sorted.length - 1]
  if (bmi >= last.bmi) return [last, last, 0]
  for (let i = 0; i < sorted.length - 1; i++) {
    const k0 = sorted[i]
    const k1 = sorted[i + 1]
    if (bmi >= k0.bmi && bmi <= k1.bmi) return [k0, k1, invLerp(k0.bmi, k1.bmi, bmi)]
  }
  return [last, last, 0]
}

/** Piecewise-linear path between the neighbouring keyframes, clamped outside the keyframe range. */
export function piecewise(keyframes: readonly PathKeyframe[], bmi: number): string {
  const [k0, k1, t] = bracket(keyframes, bmi)
  return k0 === k1 ? serializePath(parsed(k0.d)) : lerpPath(k0.d, k1.d, t)
}

/**
 * Mirror a path horizontally about x = cx (default 500, the head's centre line). Keeps the command
 * structure, so a mirrored keyframe set still lerps. Use it to author one arm/leg and derive the
 * other: `mirrorPathX(leftArm17)`.
 */
export function mirrorPathX(d: string, cx = 500): string {
  return serializePath(
    parsePath(d).map((c) => {
      const a = [...c.args]
      const L = c.cmd
      const abs = L === L.toUpperCase()
      const lower = L.toLowerCase()
      const flipX = (i: number) => (a[i] = abs ? 2 * cx - a[i] : -a[i])
      if (lower === 'h') flipX(0)
      else if (lower === 'v' || lower === 'z') {
        /* unchanged */
      } else if (lower === 'a') {
        flipX(5)
        a[4] = a[4] ? 0 : 1 // sweep flag flips under reflection
        a[2] = -a[2] // x-axis rotation
      } else for (let i = 0; i < a.length; i += 2) flipX(i)
      return { cmd: L, args: a }
    }),
  )
}

/** Mirror every keyframe of a region (see mirrorPathX). */
export const mirrorKeyframesX = (keys: readonly PathKeyframe[], cx = 500): PathKeyframe[] =>
  keys.map((k) => ({ bmi: k.bmi, d: mirrorPathX(k.d, cx) }))

// ---------------------------------------------------------------------------------------------
// Numbers and colours by BMI (same piecewise-linear rule as paths)
// ---------------------------------------------------------------------------------------------

export function piecewiseNumber(keyframes: readonly ValueKeyframe<number>[], bmi: number): number {
  const [k0, k1, t] = bracket(keyframes, bmi)
  return lerp(k0.v, k1.v, t)
}

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, '')
  if (h.length === 3) h = h.replace(/./g, (c) => c + c)
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`lerpColor: expected #rgb or #rrggbb, got '${hex}'`)
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

const toHex2 = (x: number) => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, '0')

/** Lerp two hex colours in sRGB. Returns #rrggbb. */
export function lerpColor(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  return '#' + ca.map((v, i) => toHex2(lerp(v, cb[i], t))).join('')
}

export function piecewiseColor(keyframes: readonly ValueKeyframe<string>[], bmi: number): string {
  const [k0, k1, t] = bracket(keyframes, bmi)
  return lerpColor(k0.v, k1.v, t)
}

/**
 * Shorthand for numbers or colours keyed by BMI:
 *   byBmi(bmi, { 17: 12, 25: 14, 40: 20 })              // number
 *   byBmi(bmi, { 17: '#7FB6D9', 40: '#6FA4C8' })         // colour
 * Piecewise-linear between neighbouring keys, clamped outside.
 */
export function byBmi(bmi: number, table: Record<number, number>): number
export function byBmi(bmi: number, table: Record<number, string>): string
export function byBmi(bmi: number, table: Record<number, number | string>): number | string {
  const keys = Object.entries(table).map(([k, v]) => ({ bmi: Number(k), v }))
  if (keys.length === 0) throw new Error('byBmi: empty table')
  if (typeof keys[0].v === 'number') return piecewiseNumber(keys as ValueKeyframe<number>[], bmi)
  return piecewiseColor(keys as ValueKeyframe<string>[], bmi)
}

// ---------------------------------------------------------------------------------------------

function preview(d: string, pos: number): string {
  return d.slice(Math.max(0, pos - 20), pos + 20)
}

function ctx(p: PathCommand[], i: number): string {
  return serializePath(p.slice(Math.max(0, i - 1), i + 1))
}
