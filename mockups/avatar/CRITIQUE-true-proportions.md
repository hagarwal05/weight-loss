# True Proportions — open items from the final mockup critique

The owner picked this style (2026-12-15). Final critique score 8/10, approved. These items are still open and must be fixed when the style is ported into the app (`src/avatar/`).

## 1. [medium] craft

**Issue.** Brown blob on both shoulders at BMI 22 and below. The arm's 16-unit union outline (index.tsx, the strokeWidth={OUTLINE.width*2} pass on armL/armR) sticks out past the sleeve's deltoid cap, making a thick brown wedge on the outer sleeve at about canvas (288–300, 895–935) and its mirror. It is clear at 3x and 6x renders of the sheet and in my 17 / 18.5 / 20 / 21 renders. It is gone by BMI 25, where the margin is exactly zero. Because the arm outline reaches 8 units past the arm path and the sleeve stroke only covers 4 units outside the sleeve path, the arm cap must sit at least 12 units inside the sleeve edge. At BMI 17 it does not: the cap's outer edge is at x 296 with its top at y 907, while the sleeve cap node is at (293, 930). This is the BMI range users will see most.

**Suggested fix.** geometry.ts ARM_STATIONS[0] (the cap): change the BMI 17 entry from [925, 310, 14, 20] to about [948, 314, 11, 17], and the BMI 25 entry from [915, 274, 22, 28] to about [930, 276, 20, 26] for margin. Alternatively, push the SLEEVE_L deltoid-cap node at BMI 17 from (293, 930) out to about (284, 928) and lengthen its handle. Re-render BMI 17, 19, 21 and 23 at 3x and confirm the sleeve outline has an even 8-unit width.

## 2. [low] health_cues

**Issue.** The cues are not equally strong at the two ends. BMI 17 reads clearly unwell: grey-brown skin, tired ≈ 0.70, a head drop of about 56 units and double under-eye arcs. BMI 40 has blush at 0.75, tired at 0.55, and a sweat drop only about 2 px wide that is practically invisible at phone size. This is not the 'thin looks good' failure, but §4.4 asks for roughly equal intensity at both ends, and at phone size the BMI 40 health signal is mostly the blush plus body shape.

**Suggested fix.** In index.tsx, raise sweat from 0.17·v.sweat to about 0.22·v.sweat, so the first drop is about 0.9 opacity and still one drop (the second appears only above 0.45). Raise the BMI > 25 tired factor from 0.55 to about 0.65. Leave blush at 0.75·flush. Check the phone PNG to confirm the drop shows as a few pixels.

## 3. [low] craft

**Issue.** BMI 40 face. Even at faceFullness 0.68 the shared jowl gives a squarish 'bucket' lower face. There is a small visible corner where the round cranium meets the jowl at ear height on both sides, and the chin crease curves upward like a faint second smile under the frown mouth.

**Suggested fix.** Lower the faceFullness cap from 0.68 to about 0.58 and let the 206-unit neck and collar carry the rest. If the shared head can be touched later, smooth the cranium–jowl join and fade the chin-crease opacity by about 50% when m < 0. Neither change is needed before the owner sees it.

## 4. [low] morph

**Issue.** BMI 25 looks slim, almost the same as BMI 23: the tee is a straight box with no softness. All the visible weight change happens between 25 and 40, so the 'typical' midpoint (f = 0.5) reads more like BMI 22.

**Suggested fix.** In the BMI 25 column only, add about 6–8 units of softness per side: TEE waist x 323 → 316, flank 314 → 306, hem corner 312 → 304. Move the LEG_L hip top 322 → 316 and hip 302 → 296. Lower the TEE_SHADE bowl centre 1450 → 1456. Keep the shoulder V.

## 5. [low] craft

**Issue.** At BMI 40 the arms splay out a long way from the body. The hands hang at x ≈ 117, against a jeans hip at 216, leaving an air gap of about 60 units, which gives a slightly stiff, penguin-like A-frame.

**Suggested fix.** In the BMI 40 column only, move the ARM_STATIONS forearm and wrist cx from 150 / 117 to about 160 / 132, and HAND_AT x from 117 to 132. The hands then hang about 15 units closer and still clear the tee hem corner at 180. Re-check the morph overlay for kinks.

## 6. [low] brief_fidelity

**Issue.** The figure is about 4.3–4.5 heads tall (head including hair ≈ 590 of ≈ 2520 units), not the brief's '≈ 3'. The brief contradicts itself, because its ≈ 2800 canvas implies more than 4 heads. The result reads Mii-like and clearly differs from the siblings, so this is informational.

**Suggested fix.** No change is needed for the owner preview. If the owner asks for a chunkier figure, shorten everything below the crotch by about 15% (scale LEG_L, the cuffs and the SHOE_AT y values toward y 1600) and reduce H from 2590 to about 2400, which also makes the phone face bigger.

## Strengths to keep

- This is a polished, consistent flat-cartoon language. The body outline is exactly #59392d at 8 units like the head, with 11-unit facial ink, one shadow tone per material, and light from the viewer's right on both head and body. The head–neck join is clean at every BMI and mood I checked (15–45).
- BMI 40 is dignified and plausible: a wide, low belly with the hem draping under it, love handles overhanging the waistband by about 36 units, thighs touching, a wider stance, and chunky sneakers that carry the weight. There are no ridicule cues.
- BMI 17 is visibly thin but not skeletal. The rolled-down shoulders and the neck sinking into the collar read as low energy, not illness. The grey-blue desaturation is applied only to skin fills.
- The morph is smooth. The 17→40 strip, my extra renders at 18.5 / 21 / 28 / 32 / 37 and the region overlay show no kinks or self-intersections. The head identity is stable and the head is only translated.
- Moods are unmistakable at true phone size (49 px face): the frown arc, flat neutral and open smile are distinct on every row, helped by the heavier 11-unit ink and the small shoulder lift and drop.
- Hands are much improved: one union outline with no cuff line at the wrist, the shadow band continues through the hand, and the rounded thumb lobe reads as a hand, not a claw.
- It delivers its brief as its own direction: the tallest, most anatomical of the three, with knees pinching in the silhouette, a fitted teal tee, blue jeans and white sneakers with a coral stripe.
- Technical checks are clean. scripts/check.ts true-proportions passes (21 regions, identical structure), the project tsc --noEmit passes, and clipWarnings reports none. The head is never scaled; only translate transforms are used.

## Designer's known weaknesses

- This is still the smallest face of the three at phone size (49 px, against about 56 px for the 2300-tall siblings). That is inherent to a 3-head figure. Frown, neutral and smile are clearly distinct at 1x in the magnified phone crops.
- With face fullness capped at 0.68, the BMI 40 face is rounder but a little less full than before. The neck (206 wide, a bit over the brief's ~190) carries the rest of the double-chin mass. A rounder jowl would need a change to the shared head, which I did not touch.
- Sweat is 0.17·v.sweat rather than the suggested 0.4·v.sweat. At 0.4 the head's first drop is fully opaque, and the harness gives no separate opacity control, so the lower value gets one small drop at about 0.6 opacity, as the critic intended.
- The arm and hand outline is a double-width stroke drawn behind the fills (a union outline). Where an arm overlaps the tee or jeans, the outer 8 units are what show, the same visible width as before.
- Belly protrusion in a pure front view still comes from silhouette width, the low belly and the under-belly shading bowl, not from profile depth.
- The knee crease, pocket curves, separated thumb and coral midsole stripe are detail under about 20 units, so they read on the sheet but mostly vanish at true phone size. The knee now also shows in the silhouette.
- BMI 17 slump is a vertical drop (the neck sinks into the collar) plus rolled shoulders, with no forward head tilt, because the head is never rotated or scaled.
- Tired eyes at BMI > 25 are still scaled to 0.55 of the harness value, a style choice to fit 'slightly tired'.
- I did not run render-compare, because it writes the shared out/compare.png, which is outside my out/true-proportions-* scope.

## Designer's notes (round 2)

Round 2 of "True Proportions": a taller Mii / Wii Fit-style anatomical body (about 3 heads) under the shared Bean Head. The head is unscaled, uses the default identity and is only translated. The canvas is now 1000×2590: the figure is lifted 140 units so the dead space is gone, and the phone face grows from 46 to 49 px.

Outline and ink:
- The silhouette line is 8 units of #59392d on both head and body.
- Facial ink (mouth, brows, lids, eye rims) is passed separately at 11 units, so expressions keep their weight at phone size.

Files (all in src/styles/true-proportions/): index.tsx, geometry.ts, and nodes.ts (the node-row DSL: each node written side by side at BMI 17 | 25 | 40). There are 21 regions, and the command structure is identical by construction. check.ts passes, and so does strict tsc (--noUnusedLocals --noUnusedParameters).

What the critique fixed, visible in the renders:
- **BMI 17 slump.** The head drops 80·slump and the shoulders 16·slump, so the neck sinks into the collar. The shoulders also roll down and forward to (330, 880), and the hands sit closer to the thighs. The chin still covers the neck top at every mood, checked down to BMI 16.
- **Adult build.** BMI 25 has a visible V: the shoulder point is 18 units wider each side and the chest 14, while the waist is unchanged. BMI 17's shoulders are 8–10 units wider. Sleeves, arm stations and hands moved with them. BMI 40 is untouched apart from the love handles.
- **Face fullness.** Capped at 0.68 instead of 0.92, so the BMI 40 face is rounder rather than boxy. The double-chin mass is now carried by the body: the BMI 40 neck widens to 206 units and the collar widens with it.
- **Expressions.** Besides the 11-unit ink, BMI 17 tired is capped at 0.75 when m ≥ 0, easing in over m −0.5 → 0, so neutral no longer reads as a scowl. The frown keeps the full value.
- **Sweat and blush.** Sweat is 0.17·v.sweat: one small, partly faded drop (the head's first drop is at about 0.6 opacity and about 0.83 scale at BMI 40), and the second drop never appears. Blush is 0.75·flush. The BMI 40 frown reads warm and tired, not mortified.
- **Hands.** The thumb is a short, rounded lobe tilted toward the fingers, with a shallow notch instead of a slit cleft. The hand's wrist nodes sit exactly on the arm's wrist-station edge, with matching vertical tangents. Arm and hand share one union outline: a double-width stroke drawn behind both fills, so there is no wrist cuff line. The skin shadow band continues through the hand.
- **Outline colour.** Every skin outline (neck, arms, hands) is drawn outside the health filter. A sampled arm line is exactly #59392d at BMI 17 and 40, matching the head and tee.
- **Sneakers.** Half-width is 58 → 68 → 88 (was 76 at BMI 40), the toe pushes out to −1.55, and the sole drops to 2693, so more white shows under the cuff. At BMI 40 the shoe clearly carries the body.
- **Love handles and knees.** At BMI 40 the hem corner moves out to 180 and the jeans hip comes in to 216, so the flank overhangs the waistband by about 36 units. The knee is narrowed 7–8 units per side at every BMI, so the silhouette pinches at the knee and swells at the calf. The knee creases follow the narrower knee.

Kept from round 1:
- Flat fills with one shadow tone per material, lit from the viewer's right.
- The clean head–neck join.
- The dignified BMI 40: wide, low belly; hem draping under it; A-frame arms; thighs touching; wider stance.
- A smooth 17→40 morph: the overlay shows no kinks.
- Hex-only palette (tee #32b699, coral #f37e61, sneaker #fcf8f1), with the health filter on skin fills only and never on the background.
