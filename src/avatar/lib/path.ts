/**
 * SVG path utilities for lerp-able silhouettes.
 *
 * Rule (DECISIONS D5, REPORT §17.3 §3): every morphing region is ONE closed path whose keyframes
 * have the identical command sequence (same letters, same case, same argument counts). Author the
 * BMI 17 keyframe, duplicate it, and only move nodes/handles for BMI 25 and BMI 40.
 * Interpolation happens in JS and the result is written to the `d` attribute: CSS `d`
 * animation is unsupported on iOS Safari.
 *
 * Two layers: string helpers (parsePath, lerpPath, piecewise: simple, used by tests and tools) and
 * `compilePath`/`evalPath` (parse once, then a per-frame lerp that only touches numbers).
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

const ARG_COUNT: Readonly<Record<string, number>> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }

const argCount = (letter: string): number => ARG_COUNT[letter.toLowerCase()] ?? 0

/** Checked index: the invariant violation names the caller instead of surfacing as `undefined`. */
export function at<T>(items: readonly T[], i: number, what = 'array'): T {
  const v = items[i]
  if (v === undefined) throw new Error(`${what}: index ${i} out of range (length ${items.length})`)
  return v
}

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
  for (const m of d.matchAll(TOKEN_RE)) {
    const [, letter, num, , bad] = m
    if (letter) out.push({ kind: 'cmd', value: letter, pos: m.index })
    else if (num) out.push({ kind: 'num', value: parseFloat(num), pos: m.index })
    else if (bad) throw new Error(`Unexpected character '${bad}' at ${m.index} in path "${preview(d, m.index)}"`)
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
    const t = at(tokens, i, 'tokens')
    if (t.kind !== 'cmd') throw new Error(`Path must start with a command, got number at ${t.pos}: "${preview(d, t.pos)}"`)
    let letter = t.value
    const n = argCount(letter)
    i++
    if (n === 0) {
      cmds.push({ cmd: letter, args: [] })
      continue
    }
    let first = true
    for (;;) {
      const next = tokens[i]
      if (!first && next?.kind !== 'num') break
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

/** 2-decimal rounding keeps `d` strings short; String() already prints -0 as "0". */
const fmt = (x: number): string => String(Math.round(x * 100) / 100)

export function serializePath(cmds: readonly PathCommand[]): string {
  return cmds.map((c) => (c.args.length ? c.cmd + c.args.map(fmt).join(',') : c.cmd)).join(' ')
}

/** Compact structure signature, e.g. "M C C C C Z". */
export function pathSignature(d: string): string {
  return parsed(d)
    .map((c) => c.cmd)
    .join(' ')
}

// ---------------------------------------------------------------------------------------------
// Structure check + lerp (string API)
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

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e))

const isArc = (cmd: string): boolean => cmd === 'a' || cmd === 'A'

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
    throw new Error(`${label}: first path does not parse: ${errorMessage(e)}`)
  }
  try {
    pb = parsed(b)
  } catch (e) {
    throw new Error(`${label}: second path does not parse: ${errorMessage(e)}`)
  }
  const n = Math.min(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    const ca = at(pa, i)
    const cb = at(pb, i)
    if (ca.cmd !== cb.cmd) {
      throw new Error(
        `${label}: command #${i + 1} differs: '${ca.cmd}' vs '${cb.cmd}' ` +
          `(context: …${ctx(pa, i)}… vs …${ctx(pb, i)}…)`,
      )
    }
    if (isArc(ca.cmd) && (ca.args[3] !== cb.args[3] || ca.args[4] !== cb.args[4])) {
      throw new Error(`${label}: arc #${i + 1} flags differ (${ca.args[3]},${ca.args[4]} vs ${cb.args[3]},${cb.args[4]})`)
    }
  }
  if (pa.length !== pb.length) {
    const longer = pa.length > pb.length ? pa : pb
    const extra = at(longer, n)
    throw new Error(
      `${label}: command count differs: ${pa.length} vs ${pb.length}; first extra command is #${n + 1} ` +
        `'${extra.cmd}' (${serializePath([extra])})`,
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
      const other = at(pb, i).args
      return {
        cmd: c.cmd,
        args: c.args.map((v, k) => (isArc(c.cmd) && (k === 3 || k === 4) ? v : lerp(v, other[k] ?? v, t))),
      }
    }),
  )
}

/** The two neighbouring keyframes of a BMI-sorted list and the blend factor between them. */
function bracket<T extends { bmi: number }>(keys: readonly T[], bmi: number): readonly [T, T, number] {
  const first = keys[0]
  const last = keys[keys.length - 1]
  if (!first || !last) throw new Error('piecewise: no keyframes')
  if (bmi <= first.bmi) return [first, first, 0]
  if (bmi >= last.bmi) return [last, last, 0]
  for (let i = 1; i < keys.length; i++) {
    const k1 = at(keys, i)
    if (bmi <= k1.bmi) {
      const k0 = at(keys, i - 1)
      return [k0, k1, invLerp(k0.bmi, k1.bmi, bmi)]
    }
  }
  return [last, last, 0]
}

const bySortedBmi = <T extends { bmi: number }>(keys: readonly T[]): T[] => [...keys].sort((p, q) => p.bmi - q.bmi)

/** Piecewise-linear path between the neighbouring keyframes, clamped outside the keyframe range. */
export function piecewise(keyframes: readonly PathKeyframe[], bmi: number): string {
  const [k0, k1, t] = bracket(bySortedBmi(keyframes), bmi)
  return k0 === k1 ? serializePath(parsed(k0.d)) : lerpPath(k0.d, k1.d, t)
}

// ---------------------------------------------------------------------------------------------
// Compiled tracks (per-frame hot path)
// ---------------------------------------------------------------------------------------------

/** A region's keyframes parsed once: shared command letters plus one flat number list per keyframe. */
export interface PathTrack {
  readonly bmis: readonly number[]
  readonly cmds: readonly string[]
  /** Numbers consumed by each command (0 for Z). */
  readonly counts: readonly number[]
  readonly values: readonly (readonly number[])[]
  /** 1 where the flat number index is an arc flag (not interpolated). */
  readonly flags: readonly number[]
}

/** Parse + structure-check a region's keyframes. Throws (naming the region) on any mismatch. */
export function compilePath(keyframes: readonly PathKeyframe[], label = 'path'): PathTrack {
  const keys = bySortedBmi(keyframes)
  const head = keys[0]
  if (!head) throw new Error(`${label}: no keyframes`)
  for (const k of keys) assertSameStructure(head.d, k.d, `${label} (BMI ${head.bmi} vs BMI ${k.bmi})`)
  const base = parsed(head.d)
  const flags: number[] = []
  for (const c of base) for (let i = 0; i < c.args.length; i++) flags.push(isArc(c.cmd) && (i === 3 || i === 4) ? 1 : 0)
  return {
    bmis: keys.map((k) => k.bmi),
    cmds: base.map((c) => c.cmd),
    counts: base.map((c) => c.args.length),
    values: keys.map((k) => parsed(k.d).flatMap((c) => c.args)),
    flags,
  }
}

/** Throws (naming `label`) unless two tracks share command structure and keyframe BMIs, so they can be blended. */
export function assertTracksCompatible(a: PathTrack, b: PathTrack, label = 'path'): void {
  if (a.cmds.length !== b.cmds.length || a.cmds.some((c, i) => c !== b.cmds[i])) {
    throw new Error(`${label}: command structure differs between templates`)
  }
  if (a.bmis.length !== b.bmis.length || a.bmis.some((v, i) => v !== b.bmis[i])) {
    throw new Error(`${label}: keyframe BMIs differ between templates (${a.bmis.join('/')} vs ${b.bmis.join('/')})`)
  }
}

/**
 * Interpolated `d` of a compiled region at `bmi` (clamped to the keyframe range). With `blend`, the
 * result is lerp(track, blend.track, blend.weight) per number, so weight 0.5 is the exact midpoint of
 * two templates (compatibility is the caller's job: see assertTracksCompatible).
 */
export function evalPath(track: PathTrack, bmi: number, blend?: { track: PathTrack; weight: number }): string {
  const keys = track.bmis.map((b, i) => ({ bmi: b, i }))
  const [k0, k1, t] = bracket(keys, bmi)
  const a0 = at(track.values, k0.i, 'track.values')
  const a1 = at(track.values, k1.i, 'track.values')
  const b0 = blend ? at(blend.track.values, k0.i, 'blend.values') : null
  const b1 = blend ? at(blend.track.values, k1.i, 'blend.values') : null
  const same = k0 === k1
  let out = ''
  let n = 0
  for (let c = 0; c < track.cmds.length; c++) {
    if (c > 0) out += ' '
    out += at(track.cmds, c)
    const count = at(track.counts, c)
    for (let j = 0; j < count; j++, n++) {
      const frozen = track.flags[n] === 1
      const x = at(a0, n)
      let v = same || frozen ? x : x + (at(a1, n) - x) * t
      if (blend && b0 && b1) {
        const y = at(b0, n)
        const w = same || frozen ? y : y + (at(b1, n) - y) * t
        v += (w - v) * blend.weight
      }
      out += (j > 0 ? ',' : '') + fmt(v)
    }
  }
  return out
}

/** Evaluate every keyframe of the compiled track as a plain keyframe list (for blending templates). */
export function trackKeyframes(track: PathTrack): PathKeyframe[] {
  return track.bmis.map((bmi, i) => {
    const vals = at(track.values, i, 'track.values')
    let n = 0
    const cmds: PathCommand[] = track.cmds.map((cmd, c) => {
      const count = at(track.counts, c)
      const args = vals.slice(n, n + count)
      n += count
      return { cmd, args }
    })
    return { bmi, d: serializePath(cmds) }
  })
}

/**
 * Mirror a path horizontally about x = cx (default 500, the head's centre line). Keeps the command
 * structure, so a mirrored keyframe set still lerps. Use it to author one arm/leg and derive the
 * other: `mirrorPathX(leftArm17)`.
 */
export function mirrorPathX(d: string, cx = 500): string {
  return serializePath(
    parsed(d).map((c) => {
      const a = [...c.args]
      const lower = c.cmd.toLowerCase()
      const abs = c.cmd === c.cmd.toUpperCase()
      const flipX = (i: number) => {
        const v = a[i]
        if (v !== undefined) a[i] = abs ? 2 * cx - v : -v
      }
      if (lower === 'h') flipX(0)
      else if (lower === 'v' || lower === 'z') {
        /* unchanged */
      } else if (lower === 'a') {
        flipX(5)
        a[4] = a[4] ? 0 : 1 // sweep flag flips under reflection
        a[2] = -(a[2] ?? 0) // x-axis rotation
      } else for (let i = 0; i < a.length; i += 2) flipX(i)
      return { cmd: c.cmd, args: a }
    }),
  )
}

/** Mirror every keyframe of a region (see mirrorPathX). */
export const mirrorKeyframesX = (keys: readonly PathKeyframe[], cx = 500): PathKeyframe[] =>
  keys.map((k) => ({ bmi: k.bmi, d: mirrorPathX(k.d, cx) }))

// ---------------------------------------------------------------------------------------------
// Numbers and colours by BMI (same piecewise-linear rule as paths)
// ---------------------------------------------------------------------------------------------

/** Keys must be sorted by ascending bmi (module constants are; byBmi sorts for you). */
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

const toHex2 = (x: number): string => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, '0')

/** Lerp two hex colours in sRGB. Returns #rrggbb. */
export function lerpColor(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  return '#' + toHex2(lerp(ar, br, t)) + toHex2(lerp(ag, bg, t)) + toHex2(lerp(ab, bb, t))
}

/** Keys must be sorted by ascending bmi. */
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
  const keys = bySortedBmi(Object.entries(table).map(([k, v]) => ({ bmi: Number(k), v })))
  const first = keys[0]
  if (!first) throw new Error('byBmi: empty table')
  if (typeof first.v === 'number') {
    return piecewiseNumber(
      keys.flatMap((k) => (typeof k.v === 'number' ? [{ bmi: k.bmi, v: k.v }] : [])),
      bmi,
    )
  }
  return piecewiseColor(
    keys.flatMap((k) => (typeof k.v === 'string' ? [{ bmi: k.bmi, v: k.v }] : [])),
    bmi,
  )
}

// ---------------------------------------------------------------------------------------------

function preview(d: string, pos: number): string {
  return d.slice(Math.max(0, pos - 20), pos + 20)
}

function ctx(p: readonly PathCommand[], i: number): string {
  return serializePath(p.slice(Math.max(0, i - 1), i + 1))
}
