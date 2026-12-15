/**
 * Style checks used by scripts/check.ts and scripts/render-style.ts.
 *
 * Errors (fail the build):
 *  - a region's keyframes do not share one command structure (assertSameStructure);
 *  - a region has < 2 keyframes, a bad BMI, or a duplicate BMI;
 *  - render() throws, emits NaN/undefined numbers, defines an id without the idPrefix, references
 *    an undefined url(#id), or uses CSS animation / CSS filters / <animate> (iOS + resvg rules);
 *  - piecewise lerp fails anywhere on BMI 15–45.
 * Warnings: keyframes not at exactly BMI 17 / 25 / 40, or a region path that is not closed (Z).
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { assertSameStructure, parsePath, piecewise } from '../lib/path'
import { renderArgs } from '../styles/registry'
import { KEYFRAME_BMIS, type AvatarStyle } from '../styles/types'

export interface CheckResult {
  id: string
  errors: string[]
  warnings: string[]
  regions: { name: string; commands: number; bmis: number[] }[]
}

export function checkStyle(style: AvatarStyle): CheckResult {
  const errors: string[] = []
  const warnings: string[] = []
  const regions: CheckResult['regions'] = []
  const sid = style.id

  if (!(style.width > 0 && style.height > 0)) errors.push(`${sid}: width/height must be positive numbers`)
  if (!style.name) errors.push(`${sid}: missing name`)
  if (!style.tagline) warnings.push(`${sid}: missing tagline`)

  const entries = Object.entries(style.keyframes ?? {})
  if (entries.length === 0) errors.push(`${sid}: keyframes is empty (list every morphing region)`)

  for (const [region, keys] of entries) {
    const label = `${sid}.${region}`
    if (!Array.isArray(keys) || keys.length < 2) {
      errors.push(`${label}: needs ≥ 2 keyframes, has ${Array.isArray(keys) ? keys.length : 0}`)
      continue
    }
    const bmis = keys.map((k) => k.bmi)
    if (bmis.some((b) => typeof b !== 'number' || !Number.isFinite(b))) errors.push(`${label}: keyframe bmi must be a finite number`)
    if (new Set(bmis).size !== bmis.length) errors.push(`${label}: duplicate keyframe BMI in [${bmis.join(', ')}]`)
    const missing = KEYFRAME_BMIS.filter((b) => !bmis.includes(b))
    if (missing.length) warnings.push(`${label}: no keyframe at BMI ${missing.join(', ')} (convention is 17 / 25 / 40)`)

    let ok = true
    for (let i = 1; i < keys.length; i++) {
      try {
        assertSameStructure(keys[0].d, keys[i].d, `${label} (BMI ${keys[0].bmi} vs BMI ${keys[i].bmi})`)
      } catch (e) {
        errors.push((e as Error).message)
        ok = false
      }
    }
    if (!ok) continue
    const cmds = parsePath(keys[0].d)
    const last = cmds[cmds.length - 1]?.cmd
    if (last !== 'Z' && last !== 'z') warnings.push(`${label}: path is not closed (does not end with Z)`)
    regions.push({ name: region, commands: cmds.length, bmis: [...bmis].sort((a, b) => a - b) })
    try {
      for (let b = 15; b <= 45; b += 0.5) piecewise(keys, b)
    } catch (e) {
      errors.push(`${label}: piecewise lerp failed: ${(e as Error).message}`)
    }
  }

  // Render probes.
  const probes: [number, number][] = [
    [17, -1],
    [17, 1],
    [21.3, 0.3],
    [25, 0],
    [32.7, -0.6],
    [40, 1],
    [44, -1],
  ]
  for (const [bmi, m] of probes) {
    const prefix = `chk-${String(bmi).replace('.', 'p')}-${m < 0 ? 'n' : ''}${Math.abs(m * 10)}-`
    const where = `${sid} render(bmi ${bmi}, m ${m})`
    let markup: string
    try {
      const el = style.render(renderArgs(bmi, m, prefix))
      markup = renderToStaticMarkup(
        <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${style.width} ${style.height}`}>
          {el}
        </svg>,
      )
    } catch (e) {
      errors.push(`${where} threw: ${(e as Error).message}`)
      continue
    }
    if (/NaN|undefined|Infinity/.test(markup)) {
      const i = markup.search(/NaN|undefined|Infinity/)
      errors.push(`${where}: markup contains NaN/undefined/Infinity near "…${markup.slice(Math.max(0, i - 60), i + 20)}…"`)
    }
    const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1])
    for (const id of ids) {
      if (!id.startsWith(prefix)) errors.push(`${where}: id "${id}" does not start with idPrefix "${prefix}"`)
    }
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
    if (dup.length) errors.push(`${where}: duplicate ids ${[...new Set(dup)].join(', ')}`)
    for (const ref of markup.matchAll(/url\(#([^)]+)\)/g)) {
      if (!ids.includes(ref[1])) errors.push(`${where}: url(#${ref[1]}) references an id that is not defined in the figure`)
    }
    if (/<animate|<set\s/.test(markup)) errors.push(`${where}: SMIL animation found; the harness renders stills only`)
    if (/style="[^"]*(animation|transition|filter\s*:|[\s;"]d\s*:)/.test(markup)) {
      errors.push(`${where}: CSS animation/transition/filter/d in a style attribute (unsupported by resvg / iOS Safari)`)
    }
  }

  return { id: sid, errors, warnings, regions }
}

export function printResult(r: CheckResult): void {
  const status = r.errors.length ? 'FAIL' : 'ok'
  console.log(`[check] ${r.id}: ${status} — ${r.regions.length} region(s)`)
  for (const reg of r.regions) console.log(`         ${reg.name}: ${reg.commands} commands, BMI ${reg.bmis.join(' / ')}`)
  for (const w of r.warnings) console.log(`  warn:  ${w}`)
  for (const e of r.errors) console.log(`  ERROR: ${e}`)
}
