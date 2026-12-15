# Mirror avatar mockups: render harness

M3 step one (DECISIONS D5): three flat-cartoon body styles under one shared Bean Heads-derived
head, rendered to PNG so the owner can pick one. This folder is self-contained (its own
`package.json` and `node_modules`) and is not part of the app bundle.

```
src/head/BeanHead.tsx      shared head (forked from Bean Heads, MIT; see src/head/LICENSE-beanheads.txt)
src/head/parts/**          forked hair / hats / eyes / brows / facial hair / glasses, as shape data
src/lib/path.ts            tokenize, assertSameStructure, lerpPath, piecewise, byBmi, mirrorPathX, lerp/clamp/smoothstep
src/lib/params.ts          f(bmi), h(bmi), vitality(bmi), healthFilter(id, bmi)
src/styles/types.ts        AvatarStyle / StyleRenderArgs (the contract)
src/styles/<id>/index.tsx  one folder per style; `export default defineStyle({...})`
src/styles/_harness-demo/  placeholder body that only proves the pipeline (not a design)
scripts/*.ts               check / render entry points
out/                       generated PNG/SVG (safe to delete)
```

## Adding a style

1. `mkdir src/styles/<id>` (lowercase, dashes; a leading `_` makes it internal, so it is left out of `compare.png`).
2. `src/styles/<id>/index.tsx`:

```tsx
import { BeanHead } from '../../head/BeanHead'
import { healthFilter } from '../../lib/params'
import { piecewise } from '../../lib/path'
import { defineStyle, type StyleRenderArgs } from '../types'

const keyframes = {
  torso: [
    { bmi: 17, d: 'M… C… C… Z' },
    { bmi: 25, d: 'M… C… C… Z' }, // same commands as BMI 17, nodes moved
    { bmi: 40, d: 'M… C… C… Z' },
  ],
}

export default defineStyle({
  id: '<id>', // must equal the folder name
  name: 'Soft Pebble',
  tagline: 'One line on what makes this style different',
  width: 1000,
  height: 2300,
  keyframes,
  render({ bmi, m, f, vitality, idPrefix }: StyleRenderArgs) {
    const skinF = `${idPrefix}skin`
    return (
      <g>
        <defs>{healthFilter(skinF, bmi)}</defs>
        <BeanHead layer="back" idPrefix={idPrefix} skinFilterId={skinF} />
        <path d={piecewise(keyframes.torso, bmi)} fill="#6FB3A8" stroke="#592d3d" strokeWidth={12} />
        <BeanHead layer="front" m={m} idPrefix={idPrefix} skinFilterId={skinF}
          blush={vitality.flush} tired={vitality.tired} sweat={vitality.sweat} />
      </g>
    )
  },
})
```

No shared file needs editing: the scripts find styles by listing `src/styles/`.

## Coordinate conventions

- **Head space** = Bean Heads' 1000-unit space. Canvas x = head x, so the head is drawn with no
  transform and the canvas is 1000 wide. The head never scales: identity lives in the head, weight
  lives in the body (Mii precedent).
- **Neck-seam anchor (500, 758.7)**. The body's neck top must meet the head here. The jaw bottom is
  y ≈ 755. Start the neck a little higher (y ≈ 700) so it tucks under the jaw. Neck half-width is
  roughly 56–60 at BMI 17 and 90–95 at BMI 40. The upstream collar seam spans x 380.5–613.8.
- **Face circle**: centre (500, 500), r 266.75 (x 233–767, top y 233.25). Mouth centre (500, 630);
  eyes at (339, 549) and (658, 549).
- **Suggested canvas 1000 × 2300** (about 2.4 heads tall, chibi proportions). The figure's feet go near
  y ≈ 2200.
- **Room above the head**: leave ≥ 150 units above y = 233 for hair and hats. Measured head extents:
  short y ≥ 181; bun / beanie y ≥ 56; afro y ≥ 20, x 156–839; balding x 116–883. Long hair and the
  turban hang down to y ≈ 1123, so render `<BeanHead layer="back">` **before** the body and
  `<BeanHead layer="front">` after it (the demo does this). `faceFullness = 1` extends the chin to
  y ≈ 811.
- **Shoulders**: about 0.70 head-diameters at BMI 17 (half-width ≈ 186) up to about 1.05–1.3 at BMI 40.
- At phone size the canvas is shown 240 pt tall, so 1 pt ≈ 9.6 units: a 12-unit outline is about 1.25 pt.
  Detail smaller than about 20 units disappears on the phone.
- Draw everything inside the canvas. The sheets clip at the canvas edge, and `render-style` warns
  when a figure touches it.

## The identical-node-count rule (lerp-able regions)

1. Each morphing region (torso, each arm, each leg, neck, belly overlay, and so on) is **one closed
   path** (`M … C … Z`) built from cubics.
2. **Author BMI 17 first**, then duplicate it and **only move nodes and handles** for BMI 25 and
   BMI 40. Never add, delete or retype a node, and keep relative/absolute case identical.
3. List every region in `keyframes`. `scripts/check.ts` asserts identical command structure and
   names the first mismatch, e.g. `torso (BMI 17 vs BMI 40): command #7 differs: 'C' vs 'L'`.
4. Morph in **JS** with `piecewise(keyframes.region, bmi)` and set `d`. Never use CSS `d`
   transitions, because iOS Safari does not support them. For numbers and colours use
   `byBmi(bmi, { 17: a, 25: b, 40: c })`, or `piecewiseNumber` / `piecewiseColor` /
   `lerpColor`. Mirror the left limb with `mirrorKeyframesX` / `mirrorPathX` (about x = 500).
5. The morph strip (`<id>-morph.png`) overlays every region at BMI 17–40. Kinks or crossovers there
   mean the handles moved inconsistently between keyframes.

## Scalars a style receives (`StyleRenderArgs`)

- `bmi`: the trend BMI being shown.
- `m ∈ [−1, 1]`: mood. Pass it to `<BeanHead m>`. Styles may also use it for posture.
- `f = f(bmi) ∈ [0, 1]`: fatness, from the REPORT §4.2 anchors 15→0, 18.5→.15, 22→.35, 25→.5,
  30→.65, 35→.8, 40→.9, 45→1. Bodies normally morph by `bmi` through `piecewise`. Use `f` for
  extras such as `faceFullness` (the demo uses `clamp((f − 0.4) / 0.5, 0, 1)`).
- `h = h(bmi) ∈ [−1, 1]`: health. −1 at BMI ≤ 16, 0 on 18.5–25, then +0.2 / +0.5 / +0.8 at the
  overweight, class 1 and class 2 band centres, and +1 at BMI ≥ 40.
- `vitality`: the D1 default look, `{ desaturate, coolShift, flush, sweat, slump, tired, band, chip }`.
  Every value is 0 on 18.5–25 and rises symmetrically towards both ends (REPORT §4.4). Map
  `flush → blush`, `sweat → sweat`, `tired → tired`, and `slump` to your own posture. `chip` is the
  text label; colour is never the only cue.
- `idPrefix`: unique per figure. **Every** `id` you define (filters, gradients, clipPaths) must
  start with it, and you must pass it to `<BeanHead idPrefix>`. The check enforces this.

## Health filter on skin only

`healthFilter(id, bmi)` returns an SVG `<filter>` built only from `feColorMatrix` primitives
(saturate, hueRotate and matrix). resvg and iOS Safari both support those, but resvg ignores CSS
`filter:` functions, so never use CSS filters. At BMI 18.5–25 it is an identity filter.

```tsx
const skinF = `${idPrefix}skin`
<defs>{healthFilter(skinF, bmi)}</defs>
<BeanHead skinFilterId={skinF} … />                              // face, jowls, lids
<g filter={`url(#${skinF})`}><path d={arms} fill={skin.base} /></g> // body skin
<path d={shirt} fill="#6FB3A8" />                                 // clothing: never filtered
```

`healthFilter(id, bmi, { mode: 'literal' })` is the opt-in sepia "jaundiced" toggle (not the
default). Use `DEFAULT_IDENTITY.skin` (brown `#D8985D` / `#C6854E`) for body skin so it matches the head.

## BeanHead in one paragraph

`<BeanHead>` is a head-only `<g>` in head space. Every prop is optional. `m` drives one continuous
mouth path (a frown line, then a smile line, then an open smile above m ≈ 0.5), the brow tilt, the
eye openness and a sad droop of the eyelids. `blush`, `tired`, `faceFullness` and `sweat` go from
0 to 1. `outline={{ color, width }}` defaults to `#592d3d` / 12, and `width: 0` gives a clean,
outline-free look (facial features keep a 10-unit ink line; override it with
`ink={{ color, width }}`). The identity props are `skin`, `hairStyle` (short, bob, long, pixie,
buzz, afro, bun, balding, none), `hairColor`, `facialHair`, `accessory` and `hat`. Keep the
defaults in mockups: all three must show the identical default identity. `layer` takes
'all' | 'back' | 'front'.

## Scripts

Run these from `mockups/avatar/`:

| Command | Output |
|---|---|
| `npx tsx scripts/check.ts [<id>\|all]` | structure + markup checks; exits 1 on any error |
| `npx tsx scripts/render-style.ts <id>` | runs the check, then writes `out/<id>-sheet.png` + `.svg` (3×3: BMI 17/25/40 × frown/neutral/smile), `out/<id>-morph.png` (BMI 17, 20, 23, 25, 30, 35, 40 at neutral, plus a region overlay) and `out/<id>-phone.png` (the 9 variants at true phone size, 240 px tall at 1×) |
| `npx tsx scripts/render-compare.ts` | `out/compare.png` + `.svg`: one column per public style; rows BMI 17/25/40 neutral, BMI 25 smile, BMI 40 frown |
| `npx tsx scripts/render-head-test.ts` | `out/head-test.png` + `.svg`: bare head across moods, modifiers, outline variants, hair, extras and phone scale |
| `npx tsc --noEmit -p .` | type check |

Pipeline: `react-dom/server` `renderToStaticMarkup` produces an SVG string, then `@resvg/resvg-js`
(fitTo width, background `#FBF8F3`, macOS system fonts with Helvetica Neue first) produces the
PNG. Label rendering is verified before each sheet. resvg 2.6 aborts the process on a filtered or
clipped group lying entirely outside the image, so rasterisation runs in a child process and
reports a readable error instead.

## Rules

- Static stills only: no `<animate>`, no CSS animation, transition or filter (the check rejects them).
- `render()` must be pure: the same args give the same markup.
- Never copy from GPL/AGPL projects (Chompass, OpenCalorieTracker). Bean Heads is MIT and is forked
  with attribution headers.

## Owner pick

All outputs were regenerated on 2026-12-15: `render-style.ts` for each style, then `render-compare.ts`. There were no check errors and no edge-clip warnings. Look at them in this order:

1. `out/compare.png`: the three styles side by side (BMI 17 / 25 / 40 neutral, BMI 25 smile, BMI 40 frown).
2. `out/<id>-phone.png`: true iPhone size, with the figure 240 pt tall. This is how you will actually see it every day.
3. `out/<id>-sheet.png`: 3×3 close-ups (BMI 17 / 25 / 40 × frown / neutral / smile).
4. `out/<id>-morph.png`: BMI 17 → 40 strip plus the overlay of every region.

**All three styles share the same head.** Each one uses the same forked Bean Heads head (MIT) with the
same default identity, the same mood-driven mouth, brows and lids, and the same blush, sweat, tired-eyes
and face-fullness cues. The head is never scaled. So the hair, the face, the expressions and everything a
future editor would offer for identity (skin, hair, glasses, hats) stay the same whichever style you pick.
**Only the body differs**: proportions, clothes, line weight, shading, and how weight and posture are
drawn. The styles also dial a few head settings differently (outline width, ink weight, how strongly the
tired lids, sweat and face fullness apply), so the same face can look slightly different in each.

### At a glance

| | Bean Classic | Soft Shapes | True Proportions |
|---|---|---|---|
| Look | Bean Heads body, thick plum outline, white die-cut sticker border | Outline-free chibi, coral sweatshirt with a teal stripe | Taller Mii / Wii Fit-style adult, thin outline, tee and jeans |
| Height (hair top to sole) | ≈ 3.6 heads | ≈ 2.3 heads | ≈ 4.4 heads |
| Face width on the phone | ≈ 56 px | ≈ 79 px | ≈ 49 px |
| Morphing regions | 9 | 22 | 21 |
| SVG per figure | 61–69 KB, 107–134 paths | 31–37 KB, 83–99 paths | 36–39 KB, 74–86 paths |
| Critic | 7.5/10, approved after 1 round | 7 → 8/10, approved after 2 rounds | 7 → 8/10, approved after 2 rounds |

### Bean Classic (`bean-classic`)

This is the body Bean Heads never had. It uses the same thick plum outline, flat fills and single shadow
tone as the head, so head and body look as if one person drew them. A white die-cut border and a small
offset shadow make the figure look like a sticker on the screen, and weight shows as a rounder belly,
thicker arms and legs, and a wider stance.

Pros
- Best head-to-body match of the three: outline, colours and light direction all come straight from Bean Heads.
- The sticker border lifts the figure off any background and gives the app a look people will recognise.
- Clearest step from thin to typical. BMI 17 is visibly narrow (neck, torso, limbs) and BMI 25 is clearly fuller. BMI 40 is a plausible, dignified belly-forward body with no strain lines and no joke props.
- Lowest morph risk. It has only 9 regions, the arms never touch the body, and each shadow is drawn from its own piece, so shading can't drift between keyframes. The overlay shows evenly spaced contours, and the in-between BMIs I checked (16, 18.5, 21, 28, 33, 37) all look right.
- Straightforward to extend. The body is a few compact node tables (each node given as a BMI 17 / 25 / 40 triple), so a hip-forward template means a second set of triples for the tee and trousers. Any hair or hat an editor adds gets the sticker border automatically.
- Smile and frown read clearly on the phone.

Cons
- It had only one critique round, so it is the least polished. Small open flaws: a ghost second crotch line on the trousers, a stray shadow tab on the right sleeve, a weak mitten thumb, and no line between shoe and sole. They are visible in close-up, minor on the phone, and fixable.
- It reads young (about 10–12) at BMI 17–25: narrow shoulders and thin stick arms under the big head, with knob-like hands at BMI 17.
- The BMI 40 neutral face looks glum (full heavy lids, blush and two sweat drops), so on the phone neutral and frown differ mainly by a 2–3 px mouth.
- Heaviest to draw: about twice the SVG of the others, and the head is drawn three times per frame to build the border. That's fine for a still image, but a breathing animation on an older iPhone may need the border cached or switched off while it animates. The white rim also needs a dark-mode variant.

### Soft Shapes (`soft-shapes`)

A cute, chunky chibi (about 2.3 heads tall) with no outlines, soft pastels and one gentle shadow per
colour. He wears a coral sweatshirt with a teal stripe, periwinkle joggers and teal sneakers. It's the
closest of the three to the "warm wellness" Finch / Headspace direction in REPORT §8.5, and the big head
makes the face by far the easiest to read.

Pros
- Most legible on the phone: the face is about 79 px wide, against 56 and 49 for the others, so frown, neutral and smile are unmistakable at a glance. That matters because the default "honest" mode (D2) relies on the frown being noticed.
- Friendliest and most app-like look. The coral and teal are the exact §8.5 accent colours, so it will sit naturally in the UI.
- BMI 40 is cute and dignified: the sweatshirt rounds out, the hem curves under a soft belly, and there are no ridicule cues. The BMI 40 smile reads genuinely happy.
- Compact canvas (1000×1620), so it fills a squarish home-screen card without wasting height.
- Light to draw (31–37 KB per figure).

Cons
- Childlike and toy-like. It's the least like a real adult body, so it may feel less like "you", and REPORT §8.8 gives self-resemblance as one reason avatars motivate.
- The baggy sweatshirt hides the thin end. BMI 17 and BMI 20 have nearly the same outline, so underweight reads mostly through the thin neck and legs, the greyer skin and the "Low energy" chip.
- At BMI 40 the face looks a little as if it sits in a bowl: a flat jowl edge, plus a tan chin-crease line that reads as a faint second mouth under the frown. This shows more here than in the other styles because the face is biggest and has no outline.
- Hardest to extend. It has 22 regions, and the stripe, side shadows, belly lens and hem all have to line up with the torso at every BMI. A hip-forward template or a new outfit means re-authoring several layers that depend on each other. The posture warp works on a fixed vertical band, so changing proportions means retuning it. Some torso tables are script-generated numbers rather than hand-tuned ones.
- Medium morph risk. It's smooth today, but the last critique still found a sash-like double shadow on the right sleeve, a small wobble in the torso side at BMI 17–20, and slightly drumstick-shaped legs at BMI 40. Every layered overlap is another place where an in-between BMI could look wrong.
- The sneakers read a bit like slippers, and the hands are simple mittens with no thumb.

### True Proportions (`true-proportions`)

A taller, more realistic adult body in the Mii / Wii Fit spirit, with shoulders, waist and knees. He wears
a fitted teal tee, blue jeans and white sneakers, drawn with a thin outline that matches the head. Weight
goes where it really goes: a low belly, love handles over the waistband, thighs that touch and a wider
stance.

Pros
- The most believable adult body and the most dignified heavy end. At BMI 40 it looks like a real heavier person, not a cartoon of one.
- The easiest to see as "you": an adult build in an everyday tee and jeans. It's also the plainest base for an outfit editor, since colour swaps and new garments are simple.
- Easiest to give a hip-forward template. It already has separate waist, hip, thigh and knee nodes, so hip-forward mostly means moving width from the belly rows to the hip rows.
- Lightest to draw (fewest paths), so a breathing animation costs the least.
- Clean, consistent linework everywhere, and hands with a proper thumb. The critic scored it 8/10 after two rounds.

Cons
- Smallest face on the phone (about 49 px). Expressions still read, but less strongly. The single small sweat drop at BMI 40 is practically invisible, so at the heavy end the health signal is mostly blush plus body shape.
- Tall and narrow (about 4.4 heads), so it needs a tall home-screen slot, and much of that height is legs.
- Realism cuts both ways. A lifelike heavier body may feel more confronting than a cartoon one, so the "Body changes: Subtle / Off" setting matters more here.
- One open flaw sits in the BMI range you will see most. At BMI 22 and below, the arm outline pokes past the sleeve cap, leaving a small brown wedge on each shoulder that is gone by BMI 25. It's exactly the kind of in-between-BMI glitch a morph can produce. It's fixable but not yet fixed.
- BMI 25 looks slim, close to BMI 23, and most of the visible weight change happens between 25 and 40. At BMI 40 the arms splay out into a slightly stiff A-frame.

### Applies to whichever you pick

- Only the belly-forward template exists. The hip-forward template from D5 is still to be built for the chosen style; the effort differs per style, as noted above.
- The body stops changing outside BMI 17–40. BMI 15 looks like 17 and 45 like 40; only the skin colour, the chip and the face cues keep moving. That's fine for v1, and BMI 15 and 45 keyframes can be added later.
- The body is interpolated in two straight segments (17 → 25 and 25 → 40), so the rate of change shifts at BMI 25. The daily `|Δf| ≤ 0.02` cap makes that invisible in practice.
- The slightly square BMI 40 lower face and the faint chin-crease line come from the shared head, so they would be fixed once, in the head, for all three styles.
- Blinking lives in the shared head, so it behaves the same in all three. Breathing would be a small extra posture offset, and every style already has a posture hook for slump and mood.
- Nothing has been animated or run on a real iPhone yet. These are still images.

### Recommendation (your call)

My lean is **Soft Shapes**, with **True Proportions** a close second. The avatar is the hero of the home
screen and the honest frown is the main feedback, so a face about 40–60 % bigger on the phone is the
biggest practical advantage, and the look matches the planned UI. The costs are real, though: Soft Shapes
is the most childlike, the hardest to extend (hip-forward, outfits), and its sweatshirt hides the thin end.

The deciding question is whether you want the avatar to be **cute** or to **look like you**. If it's "like
me", pick **True Proportions**: it has the most dignified heavy end, the cheapest rendering and the easiest
hip-forward path, at the price of a small face. **Bean Classic** is the most charming match to Bean Heads
and has the safest morph, but it had only one critique round, reads young, and its sticker border doubles
the drawing cost. Choose it if the sticker look is what you love.

Whichever you pick, the remaining critic issues for that style get fixed before M3 continues. A mix is also
possible at the cost of another design round, for example Soft Shapes with longer legs, or True Proportions
with shorter legs so the face gets bigger.
