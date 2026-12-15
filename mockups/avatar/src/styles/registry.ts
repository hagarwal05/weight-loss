/**
 * Style discovery by directory listing: every folder in src/styles/ containing an index.tsx is a
 * style. No shared file needs editing when a style is added.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { f, h, vitality } from '../lib/params'
import type { AvatarStyle, StyleRenderArgs } from './types'

export const STYLES_DIR = path.dirname(fileURLToPath(import.meta.url))

/** Style ids found on disk, sorted. Internal ids (leading "_") only when includeInternal. */
export function listStyleIds(opts: { includeInternal?: boolean } = {}): string[] {
  return fs
    .readdirSync(STYLES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(STYLES_DIR, e.name, 'index.tsx')))
    .map((e) => e.name)
    .filter((n) => opts.includeInternal || !n.startsWith('_'))
    .sort()
}

export async function loadStyle(id: string): Promise<AvatarStyle> {
  const file = path.join(STYLES_DIR, id, 'index.tsx')
  if (!fs.existsSync(file)) {
    const known = listStyleIds({ includeInternal: true }).join(', ') || '(none)'
    throw new Error(`No style '${id}' (expected ${file}). Known styles: ${known}`)
  }
  const mod = (await import(pathToFileURL(file).href)) as { default?: AvatarStyle }
  const style = mod.default
  if (!style || typeof style.render !== 'function') {
    throw new Error(`${file} must \`export default\` an AvatarStyle (use defineStyle from ../types)`)
  }
  if (style.id !== id) throw new Error(`Style in folder '${id}' has id '${style.id}'; they must match`)
  return style
}

/** Resolve a CLI argument (<id> or "all") to style ids. "all" includes internal styles. */
export function resolveIds(arg: string | undefined): string[] {
  if (!arg || arg === 'all') return listStyleIds({ includeInternal: true })
  return [arg]
}

/** Build the args a style is rendered with. */
export function renderArgs(bmi: number, m: number, idPrefix: string): StyleRenderArgs {
  return { bmi, m, f: f(bmi), h: h(bmi), vitality: vitality(bmi), idPrefix }
}
