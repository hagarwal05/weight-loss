/**
 * Structure check for avatar styles.
 *   npx tsx scripts/check.ts            # all styles (including internal "_" ones)
 *   npx tsx scripts/check.ts <id>       # one style
 * Exits 1 on any error (keyframe structure mismatch, bad ids, NaN in markup, …).
 */
import { checkStyle, printResult } from '../src/sheets/check'
import { listStyleIds, loadStyle, resolveIds } from '../src/styles/registry'

async function main() {
  const ids = resolveIds(process.argv[2])
  if (ids.length === 0) {
    console.log('[check] no styles found in src/styles/')
    return
  }
  let failed = 0
  for (const id of ids) {
    try {
      const r = checkStyle(await loadStyle(id))
      printResult(r)
      if (r.errors.length) failed++
    } catch (e) {
      console.log(`[check] ${id}: FAIL — ${(e as Error).message}`)
      failed++
    }
  }
  console.log(`[check] ${ids.length - failed}/${ids.length} passed (known: ${listStyleIds({ includeInternal: true }).join(', ')})`)
  if (failed) process.exit(1)
}

main()
