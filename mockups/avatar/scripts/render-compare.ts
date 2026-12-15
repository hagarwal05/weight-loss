/**
 * Side-by-side comparison of every public style (folders not starting with "_"):
 *   npx tsx scripts/render-compare.ts
 * Writes out/compare.png + .svg. Columns = styles; rows = BMI 17 / 25 / 40 neutral,
 * BMI 25 smile, BMI 40 frown. Styles failing the check are skipped with a message.
 * Pass --include-internal to also include "_" styles (harness testing only).
 */
import { checkStyle, printResult } from '../src/sheets/check'
import { renderCompare } from '../src/sheets/sheets'
import { listStyleIds, loadStyle } from '../src/styles/registry'
import type { AvatarStyle } from '../src/styles/types'

async function main() {
  const ids = listStyleIds({ includeInternal: process.argv.includes('--include-internal') })
  const styles: AvatarStyle[] = []
  for (const id of ids) {
    try {
      const s = await loadStyle(id)
      const r = checkStyle(s)
      if (r.errors.length) {
        printResult(r)
        console.log(`[compare] skipping ${id}: check failed`)
        continue
      }
      styles.push(s)
    } catch (e) {
      console.log(`[compare] skipping ${id}: ${(e as Error).message}`)
    }
  }
  if (styles.length === 0) {
    console.error('[compare] no public styles to compare (internal "_" styles are excluded)')
    process.exit(1)
  }
  console.log(`[compare] wrote ${renderCompare(styles)} (${styles.map((s) => s.id).join(', ')})`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
