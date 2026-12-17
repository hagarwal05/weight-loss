// Rasterises one SVG file in a child process. resvg-js 2.6.2 aborts the whole process
// (uncatchable) on some degenerate inputs, e.g. a filtered/clipped group lying entirely outside
// the image canvas; isolating it here lets the caller report a clear error instead.
//   node resvg-worker.mjs png  <in.svg> <out.png> <optionsJSON>
//   node resvg-worker.mjs bbox <in.svg> -         <optionsJSON>   → prints {x0,y0,x1,y1,w,h} of non-transparent pixels
import { createRequire } from 'node:module'
import fs from 'node:fs'

const require = createRequire(import.meta.url)
const { Resvg } = require('@resvg/resvg-js')
const [mode, svgPath, pngPath, optionsJson] = process.argv.slice(2)
const svg = fs.readFileSync(svgPath, 'utf8')
const img = new Resvg(svg, JSON.parse(optionsJson)).render()
if (mode === 'png') {
  fs.writeFileSync(pngPath, img.asPng())
} else if (mode === 'bbox') {
  const { width: w, height: h } = img
  const px = img.pixels
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  process.stdout.write(JSON.stringify({ x0, y0, x1, y1, w, h }))
} else {
  throw new Error(`unknown mode ${mode}`)
}
