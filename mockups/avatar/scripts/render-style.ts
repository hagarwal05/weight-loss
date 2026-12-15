/**
 * Check, then render one style:
 *   npx tsx scripts/render-style.ts <id>
 * Writes out/<id>-sheet.png + .svg (3×3), out/<id>-morph.png (BMI strip), out/<id>-phone.png (1×).
 */
import { checkStyle, printResult } from '../src/sheets/check'
import { clipWarnings, renderMorph, renderPhone, renderSheet } from '../src/sheets/sheets'
import { listStyleIds, loadStyle } from '../src/styles/registry'

async function main() {
  const id = process.argv[2]
  if (!id || id === 'all') {
    console.error(`usage: npx tsx scripts/render-style.ts <id>   (styles: ${listStyleIds({ includeInternal: true }).join(', ')})`)
    process.exit(2)
  }
  const style = await loadStyle(id)
  const r = checkStyle(style)
  printResult(r)
  if (r.errors.length) {
    console.error(`[render] ${id}: check failed, not rendering`)
    process.exit(1)
  }
  const files = [...renderSheet(style), ...renderMorph(style), ...renderPhone(style)]
  for (const w of clipWarnings(style)) console.log(`  warn:  ${id}: ${w}`)
  for (const f of files) console.log(`[render] wrote ${f}`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
