/**
 * Chart.js is ~200 kB: it must only load when the Calendar tab draws a chart. Walks the real
 * source graph from the app entry following STATIC imports only, so a stray
 * `import ... from './TrendChartCanvas'` (or from chart.js) anywhere on the main path fails here.
 * The dynamic import() in TrendCard is deliberately not followed: that is the lazy boundary.
 */
import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

/** `import x from 'y'`, `import 'y'`, `export ... from 'y'` (not `import('y')` and not type-only imports). */
const STATIC_IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'"()]*?\sfrom\s+)?['"]([^'"]+)['"]/g

function resolve(from: string, spec: string): string | null {
  if (spec.startsWith('@/')) spec = `/src/${spec.slice(2)}`
  else if (spec.startsWith('.')) {
    const parts = from.split('/').slice(0, -1)
    for (const part of spec.split('/')) {
      if (part === '.') continue
      if (part === '..') parts.pop()
      else parts.push(part)
    }
    spec = parts.join('/')
  } else return null
  for (const candidate of [spec, `${spec}.ts`, `${spec}.tsx`, `${spec}/index.ts`, `${spec}/index.tsx`]) {
    if (candidate in sources) return candidate
  }
  return null
}

function staticReach(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>()
  const packages = new Set<string>()
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.pop()!
    if (files.has(file)) continue
    files.add(file)
    for (const match of sources[file]!.matchAll(STATIC_IMPORT)) {
      const spec = match[1]!
      const target = resolve(file, spec)
      if (target) queue.push(target)
      else if (!spec.startsWith('.') && !spec.startsWith('@/')) packages.add(spec)
    }
  }
  return { files, packages }
}

describe('Chart.js is lazy', () => {
  const { files, packages } = staticReach('/src/main.tsx')

  it('walks the real app (guards the walker itself)', () => {
    expect(files.has('/src/features/calendar/CalendarScreen.tsx')).toBe(true)
    expect(files.has('/src/features/calendar/TrendCard.tsx')).toBe(true)
    expect(files.size).toBeGreaterThan(40)
    expect(packages.has('react')).toBe(true)
  })

  it('never statically reaches the chart module or the chart libraries from the app entry', () => {
    expect(files.has('/src/features/calendar/TrendChartCanvas.tsx')).toBe(false)
    expect([...packages].filter((name) => /^(chart\.js|react-chartjs-2)/.test(name))).toEqual([])
  })

  it('loads the chart through React.lazy + a dynamic import', () => {
    const card = sources['/src/features/calendar/TrendCard.tsx']!
    expect(card).toMatch(/lazy\(\(\) => import\('\.\/TrendChartCanvas'\)\)/)
    expect(card).not.toMatch(/^import .* from '\.\/TrendChartCanvas'/m)
  })

  it('keeps chart.js confined to the one lazy module', () => {
    const importers = Object.entries(sources)
      .filter(([, text]) => /from ['"](chart\.js|react-chartjs-2)['"]/.test(text))
      .map(([path]) => path)
    expect(importers).toEqual(['/src/features/calendar/TrendChartCanvas.tsx'])
  })
})
