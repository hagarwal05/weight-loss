/** @jsxRuntime automatic */
/** @jsxImportSource react */
/**
 * Frame-cost benchmark for the avatar (Node, no browser): renderToStaticMarkup of the whole figure
 * and of the body regions alone, averaged over many runs, plus the size of the generated geometry.
 *
 *   npx tsx --tsconfig tsconfig.app.json scripts/avatar-bench.tsx [runs]
 *
 * Node numbers are a lower bound for a phone (no layout, no paint); they show React + path work only.
 */
import { gzipSync } from 'node:zlib'
import { renderToStaticMarkup } from 'react-dom/server'
import { AvatarFigure } from '../src/avatar/Figure'
import { planFor, regionPath } from '../src/avatar/body/templates'
import { BELLY_FORWARD } from '../src/avatar/body/bellyForward'
import { REGION_NAMES } from '../src/avatar/body/template'
import { DEFAULT_AVATAR_LOOK } from '../src/avatar/config'
import { resolveLook } from '../src/avatar/palettes'
import { figureArgs } from '../src/avatar/render'

const runs = Number(process.argv[2] ?? 200)
const look = resolveLook(DEFAULT_AVATAR_LOOK)
const plan = planFor('belly-forward')

function time(label: string, fn: (i: number) => unknown): void {
  for (let i = 0; i < 20; i++) fn(i) // warm up the JIT and the path caches
  const start = performance.now()
  for (let i = 0; i < runs; i++) fn(i)
  const ms = (performance.now() - start) / runs
  console.log(`${label.padEnd(46)} ${ms.toFixed(3)} ms/frame  (${runs} runs)`)
}

for (const bmi of [17, 25, 40]) {
  const args = figureArgs({ bmi, m: 0, look, healthStyle: 'vitality', idPrefix: 'b-' })
  time(`full figure, BMI ${bmi} (renderToStaticMarkup)`, () => renderToStaticMarkup(<svg>{<AvatarFigure {...args} />}</svg>))
}
// A morph frame: a different BMI every run, so no path string is reused.
time('full figure, morphing BMI 17-40', (i) => {
  const bmi = 17 + ((i * 0.37) % 23)
  return renderToStaticMarkup(<svg><AvatarFigure {...figureArgs({ bmi, m: Math.sin(i), look, healthStyle: 'vitality', idPrefix: 'b-' })} /></svg>)
})
time('21 body regions only (path lerp), morphing BMI', (i) => {
  const bmi = 17 + ((i * 0.37) % 23)
  let n = 0
  for (const name of REGION_NAMES) n += regionPath(plan, name, bmi).length
  return n
})

const bmi40 = figureArgs({ bmi: 40, m: 0, look, healthStyle: 'vitality', idPrefix: 'b-' })
const markup = renderToStaticMarkup(<svg><AvatarFigure {...bmi40} /></svg>)
console.log(`\nfigure markup at BMI 40: ${markup.length} bytes (${gzipSync(markup).length} gzip)`)
const geometry = Object.values(BELLY_FORWARD.regions).flatMap((kfs) => kfs.map((k) => k.d)).join('')
console.log(`belly-forward geometry (21 regions x 3 keyframes of d strings): ${geometry.length} bytes (${gzipSync(geometry).length} gzip)`)
