/**
 * True Proportions, belly-forward (android) template: body geometry. Every region is ONE closed
 * cubic path per keyframe, authored as node rows (see nodes.ts): one row per node, written at
 * BMI 17 | 25 | 40. The BMI 17 column was drawn first; the 25 and 40 columns only move those same
 * nodes (and turn their tangents), so the command structure is identical by construction.
 *
 * Canvas units = Bean Heads head units (the head is drawn unscaled, neck seam at (500, 758.7)).
 * Vertical landmarks: collar ~800-866, shoulder point ~850, armpit ~1040, waist ~1250,
 * belly (widest at BMI 40) ~1390, tee hem ~1465-1510, crotch ~1600-1650, knee ~2040,
 * jeans hem ~2480, floor 2604. Light comes from the viewer's right (as on the Bean Heads face),
 * so each material's one shadow tone sits on the viewer-left / underside of a form.
 *
 * A second template (hip-forward) is authored the same way in its own file with the SAME region
 * names and node counts; see templates.ts.
 */
import { at, mirrorKeyframesX, type PathKeyframe } from '../lib/path'
import { region, row as r, rowOf, type N, type Row } from './nodes'
import type { BodyTemplate, RegionName, Triple } from './template'

// ---------------------------------------------------------------------------------------------
// Neck (skin, shadow tone). Symmetric: rows are the left half, top centre -> bottom centre.
// Width 120 | 140 | 206: it carries the double-chin mass the capped face fullness no longer does.
// The top tucks under the jaw (y 690 < jaw 755); the bottom hides under the collar.
// ---------------------------------------------------------------------------------------------
const NECK: Row[] = [
  r([500, 690], [500, 690], [500, 690]),
  r([440, 700, 180, 90], [430, 700, 180, 90], [397, 700, 180, 90]),
  r([441, 800, 91], [431, 800, 91], [397, 795, 92]),
  r([420, 884, 118, 0], [410, 884, 118, 0], [366, 904, 118, 0]),
  r([500, 896], [500, 896], [500, 912]),
]

// ---------------------------------------------------------------------------------------------
// Tee body (teal). Symmetric. Crew neck -> shoulder line -> armhole (under the sleeve) -> armpit ->
// chest -> waist -> flank / love handle -> hem. At BMI 40 the widest point drops to the lower belly
// (y ~1392), the flank overhangs the jeans (love handles) and the hem curls under the belly and
// dips at the centre where it drapes over it.
// ---------------------------------------------------------------------------------------------
const TEE: Row[] = [
  r([500, 866], [500, 862], [500, 872]), // neckline centre
  r([428, 812, -120, 150, null, 40], [418, 808, -120, 158, null, 52], [380, 818, -128, 156, null, 58]), // neckline side
  r([330, 880, 146, 100, 30, 30], [296, 858, 162, 98, 36, 30], [270, 848, 164, 100, 44, 34]), // shoulder point (BMI 17 rolled forward + down)
  r([322, 958], [286, 950], [258, 955]), // armhole (under the sleeve)
  r([332, 1044], [298, 1040], [256, 1050]), // armpit
  r([336, 1130], [302, 1130], [244, 1135]), // chest
  r([348, 1252], [316, 1252], [214, 1258]), // waist (narrowest at 17/25; belly already at 40)
  r([344, 1384], [306, 1384], [174, 1394]), // flank / love handle (widest at 40)
  r([342, 1462, 92, 4, 20, 50], [304, 1472, 92, 4, 22, 54], [180, 1496, 62, 9, 52, 104]), // hem corner (love handles overhang the waistband)
  r([500, 1468], [500, 1479], [500, 1510]), // hem centre
]

/** Crew-neck rib (teal shadow tone). Symmetric band whose inner edge is the tee's neckline. */
const COLLAR: Row[] = [
  r([500, 866], [500, 862], [500, 872]),
  r([428, 812, -120, 150, null, 8], [418, 808, -120, 158, null, 8], [380, 818, -128, 156, null, 8]),
  r([407, 823, 160, 58, 8, null], [397, 819, 161, 58, 8, null], [356, 829, 162, 58, 8, null]),
  r([500, 890], [500, 886], [500, 896]),
]

/**
 * Tee shadow (teal shadow tone), clipped to the tee: a strip down the viewer-left flank that turns
 * into the belly's underside along the hem. Flat near the hem at BMI 17; a low, deep bowl at BMI 40
 * (the belly protrudes and sits low). Nodes outside the tee are cut away by the clip.
 */
const TEE_SHADE: Row[] = [
  r([340, 1040, 80, 64, null, 40], [306, 1038, 80, 66, null, 40], [262, 1050, 90, 72, null, 50]), // starts as a sliver at the armpit
  r([366, 1180, 90], [338, 1180, 91], [262, 1190, 96]), // strip inner edge
  r([372, 1300, 90], [344, 1300, 91], [250, 1290, 92]), // strip inner edge at the waist
  r([388, 1420, 58], [352, 1414, 56], [258, 1404, 46]), // the under-belly bowl starts
  r([500, 1442, 0], [500, 1456, 0], [490, 1462, 0]), // lowest point of the belly's lit area
  r([636, 1446, 4], [648, 1450, 0], [700, 1460, -6]),
  r([710, 1478, 24, 90], [730, 1486, 26, 90], [850, 1480, 10, 90]), // leaves the tee on the right
  r([710, 1570, 90, 180], [730, 1580, 90, 180], [850, 1600, 90, 180]),
  r([250, 1570, 180, -90], [240, 1580, 180, -90], [130, 1600, 180, -90]),
  r([250, 1036, -90, 0], [240, 1038, -90, 0], [130, 1050, -90, 0]),
]

/** The tee's cast shadow on the jeans just below the hem (denim shadow tone, clipped to the legs). */
const HEM_SHADOW: Row[] = [
  r([500, 1400], [500, 1400], [500, 1400]),
  r([300, 1400, 180, 90], [270, 1400, 180, 90], [150, 1400, 180, 90]),
  r([304, 1486, 90, 0, null, 60], [274, 1496, 90, 0, null, 60], [160, 1516, 90, 8, null, 100]),
  r([500, 1492], [500, 1503], [500, 1536]),
]

// ---------------------------------------------------------------------------------------------
// Arms. Stations down the viewer-left arm: [y, centre x, outer half-width, inner half-width] per
// BMI. The arm hangs from the shoulder joint and angles out a little more as the body widens, so at
// BMI 40 it rests along the belly instead of cutting into it. Upper arms thicken most.
// ---------------------------------------------------------------------------------------------
type Station = readonly [y: number, cx: number, wo: number, wi: number]
type Stations = readonly [Station, Station, Station]
const ARM_STATIONS: readonly Stations[] = [
  // cap (hidden under the sleeve)
  [[954, 314, 10, 14], [934, 278, 18, 22], [934, 258, 28, 34]],
  // deltoid / upper arm (under the sleeve)
  [[1012, 306, 22, 27], [1005, 270, 36, 40], [1010, 234, 66, 68]],
  // biceps (just below the cuff)
  [[1145, 300, 29, 28], [1140, 260, 44, 41], [1140, 210, 69, 65]],
  // elbow
  [[1275, 297, 25, 24], [1272, 254, 35, 34], [1275, 180, 55, 51]],
  // forearm
  [[1410, 295, 26, 25], [1410, 250, 35, 34], [1414, 160, 49, 45]],
  // wrist (the hand covers it)
  [[1578, 294, 20, 20], [1578, 246, 26, 26], [1585, 132, 34, 34]],
]
const WRIST = at(ARM_STATIONS, ARM_STATIONS.length - 1, 'ARM_STATIONS')
const WRIST_BOTTOM: Triple = [1622, 1626, 1640]

function armRows(): Row[] {
  const rows: Row[] = []
  const last = ARM_STATIONS.length - 1
  rows.push(
    rowOf((k) => {
      const [y, cx] = at(at(ARM_STATIONS, 0), k)
      return [cx, y - 18, 180]
    }),
  )
  // Outer edge, top -> bottom. The wrist station (last) runs straight down so the hand's wrist
  // nodes continue it without a kink.
  ARM_STATIONS.forEach((st, i) =>
    rows.push(
      rowOf((k) => {
        const [y, cx, wo] = at(st, k)
        return [cx - wo, y, i === last ? 90 : null]
      }),
    ),
  )
  rows.push(rowOf((k) => [at(WRIST, k)[1], at(WRIST_BOTTOM, k), 0]))
  // Inner edge, bottom -> top.
  ;[...ARM_STATIONS].reverse().forEach((st, i) =>
    rows.push(
      rowOf((k) => {
        const [y, cx, , wi] = at(st, k)
        return [cx + wi, y, i === 0 ? -90 : null]
      }),
    ),
  )
  return rows
}

// ---------------------------------------------------------------------------------------------
// Hand (skin): a rounded mitten with a separated thumb on the body side, seen from the front with
// the palm towards the thigh. [dx, dy] about the wrist centre; scaled per BMI.
// ---------------------------------------------------------------------------------------------
type HandAt = readonly [x: number, y: number, s: number]
const HAND_AT: readonly [HandAt, HandAt, HandAt] = [
  [294, 1596, 1.0],
  [246, 1600, 1.1],
  [132, 1612, 1.3],
]
function handRows(): Row[] {
  const nd = (dx: number, dy: number, a?: number | null, b?: number | null, li?: number | null, lo?: number | null): Row =>
    rowOf((k) => {
      const [wx, wy, s] = at(HAND_AT, k)
      const sc = (v: number | null | undefined) => (v == null ? v : v * s)
      return [wx + dx * s, wy + dy * s, a, b, sc(li), sc(lo)]
    })
  // The wrist nodes sit exactly on the arm's edge at the wrist station, so hand and forearm share
  // one silhouette line.
  const wrist = (side: -1 | 1, a: number): Row =>
    rowOf((k) => {
      const [y, cx, wo, wi] = at(WRIST, k)
      return [cx + side * (side < 0 ? wo : wi), y, a]
    })
  return [
    nd(0, -34, 180), // top (inside the wrist)
    wrist(-1, 92), // outer wrist
    nd(-28, 62, 90), // outer edge of the fingers
    nd(-17, 121), // fingertips, outer curve
    nd(-1, 132, 0), // fingertips, bottom
    nd(13, 112, -76), // fingertips, inner side
    nd(15, 72, -82, 40, 8, 8), // short cleft between fingers and thumb (a soft notch, not a slit)
    nd(33, 92, -12, null, 11, 13), // thumb tip: a short rounded lobe, tilted in toward the fingers
    nd(45, 50, -98), // thumb, outer edge
    wrist(1, -92), // inner wrist
  ]
}

// ---------------------------------------------------------------------------------------------
// Sleeve (teal), viewer-left. Shoulder point -> deltoid cap -> cuff outer -> cuff inner -> armpit ->
// armhole seam -> shoulder point. The cuff sits just outside the arm at y ~1090.
// ---------------------------------------------------------------------------------------------
const SLEEVE_L: Row[] = [
  r([330, 880, -82, 150, 30, 26], [296, 858, -82, 164, 30, 32], [270, 848, -84, 168, 30, 40]), // shoulder point
  r([293, 930, 118], [244, 916, 120], [186, 930, 124]), // deltoid cap
  r([268, 1096, 96, 4, null, 30], [210, 1092, 97, 4, null, 32], [130, 1104, 102, 6, null, 40]), // cuff outer
  r([340, 1088, 4, -92, 30], [310, 1084, 4, -94, 32], [262, 1096, 6, -100, 40]), // cuff inner
  r([338, 1040, -92], [306, 1036, -93], [262, 1046, -95]), // armpit
  r([328, 956, -96], [296, 946, -96], [262, 950, -92]), // armhole seam
]

// ---------------------------------------------------------------------------------------------
// Jeans leg (denim), viewer-left: its half of the seat (fly line at x = 500) + the leg to the hem.
// Thighs meet at BMI 40 (inner edge on the centre line down to y ~1800); the stance widens
// (ankle centre 404 | 398 | 375). Knee: the thigh tapers into it, the calf swells a little below.
// ---------------------------------------------------------------------------------------------
const LEG_L: Row[] = [
  r([500, 1410, -90, 180], [500, 1410, -90, 180], [500, 1420, -90, 180]), // fly top (under the tee)
  r([352, 1420, 180, 98], [316, 1425, 180, 98], [234, 1440, 180, 101]), // hip top (under the tee)
  r([334, 1560], [296, 1560], [216, 1585]), // hip
  r([345, 1820], [317, 1820], [230, 1830]), // thigh
  r([366, 2090], [344, 2090], [281, 2095]), // knee (narrower than thigh and calf)
  r([355, 2290], [332, 2290], [267, 2295]), // calf
  r([363, 2584, 89, 2], [343, 2584, 88, 2], [287, 2584, 87, 1]), // hem outer
  r([445, 2588, 2, -88], [453, 2588, 2, -88], [463, 2588, 1, -87]), // hem inner
  r([456, 2290], [465, 2290], [484, 2295]), // calf inner
  r([444, 2090], [454, 2090], [472, 2095]), // knee inner
  r([468, 1820, -85], [482, 1820, -85], [500.5, 1830, -90]), // inner thigh (meets the other leg at 40)
  r([500, 1600, -62, -90, null, 30], [500, 1606, -60, -90, null, 30], [500.5, 1660, -90, -90, null, 44]), // crotch
]

/** Rolled denim cuff (denim shadow tone), clipped to the legs: a band just above the hem. */
const CUFF_L: Row[] = [
  r([330, 2536, 2], [310, 2536, 2], [250, 2534, 1]),
  r([480, 2542, 2, 90], [488, 2542, 2, 90], [500, 2540, 1, 90]),
  r([480, 2610, 90, 180], [488, 2610, 90, 180], [500, 2610, 90, 180]),
  r([330, 2610, 180, -90], [310, 2610, 180, -90], [250, 2610, 180, -90]),
]

// ---------------------------------------------------------------------------------------------
// Sneaker (white), viewer-left, front view: toe box under the jeans hem, flat sole; the toe sits
// slightly outward. [centre x, half-width] per BMI.
// ---------------------------------------------------------------------------------------------
const SHOE_AT: readonly [readonly [number, number], readonly [number, number], readonly [number, number]] = [
  [404, 58],
  [398, 68],
  [376, 88],
]
function shoeRows(): Row[] {
  const nd = (fx: number, y: number, a?: number | null, b?: number | null, li?: number | null, lo?: number | null): Row =>
    rowOf((k) => {
      const [cx, w] = at(SHOE_AT, k)
      return [cx + fx * w, y, a, b, li, lo]
    })
  return [
    nd(0.1, 2562, 180), // top (under the hem)
    nd(-0.72, 2590, 150), // instep, outer
    nd(-1.22, 2628, 116), // toe box top (the toe turns out a little)
    nd(-1.55, 2668, 90), // toe tip
    nd(-1.26, 2693, 0, null, 18, null), // sole, outer
    nd(0.8, 2693, 0, null, null, 16), // sole, inner (heel side)
    nd(0.96, 2650, -90), // heel counter
    nd(0.74, 2588, -118), // collar, inner
  ]
}

// ---------------------------------------------------------------------------------------------
// Form shadows. Light comes from the viewer's right (as on the Bean Heads face), so every limb gets
// a band of its material's one shadow tone along its viewer-left edge. Each band is a closed path
// (clipped to its limb at render time) that runs down just outside the edge and back up `w` inside.
// ---------------------------------------------------------------------------------------------
type Pt = readonly [x: number, y: number]
type Edge = readonly [Pt, Pt, Pt]
function edgeBand(edge: readonly Edge[], w: Triple, ext = 60): Row[] {
  const first = at(edge, 0, 'edge')
  const last = at(edge, edge.length - 1, 'edge')
  const rows: Row[] = []
  rows.push(rowOf((k) => [at(first, k)[0] - 40, at(first, k)[1] - 60, 90]))
  edge.forEach((e) => rows.push(rowOf((k) => [at(e, k)[0] - 40, at(e, k)[1]])))
  rows.push(rowOf((k) => [at(last, k)[0] - 40, at(last, k)[1] + ext, 90, 0]))
  rows.push(rowOf((k) => [at(last, k)[0] + at(w, k), at(last, k)[1] + ext, 0, -90]))
  ;[...edge].reverse().forEach((e) => rows.push(rowOf((k) => [at(e, k)[0] + at(w, k), at(e, k)[1]])))
  rows.push(rowOf((k) => [at(first, k)[0] + at(w, k), at(first, k)[1] - 60, -90, 180]))
  return rows
}
const edgeOf = (fn: (k: 0 | 1 | 2) => Pt): Edge => [fn(0), fn(1), fn(2)]
/** Viewer-left edge of the viewer-left arm = its outer edge. */
const ARM_L_EDGE: Edge[] = ARM_STATIONS.map((st) =>
  edgeOf((k) => [at(st, k)[1] - at(st, k)[2], at(st, k)[0]]),
)
/** Viewer-left edge of the viewer-right arm = the mirror of the left arm's inner edge. */
const ARM_R_EDGE: Edge[] = ARM_STATIONS.map((st) =>
  edgeOf((k) => [1000 - (at(st, k)[1] + at(st, k)[3]), at(st, k)[0]]),
)
function legPts(i: number, mirror: boolean): Edge {
  const rowI = at(LEG_L, i, 'LEG_L')
  return edgeOf((k) => {
    const [x, y] = at(rowI, k)
    return [mirror ? 1000 - x : x, y]
  })
}
/** Viewer-left leg: its outer edge (hip top -> hem). Viewer-right leg: fly line + the mirror of the inner seam. */
const LEG_L_EDGE = [1, 2, 3, 4, 5, 6].map((i) => legPts(i, false))
/** For the right leg the band also runs down the fly line, so it reads as the fly placket's shade. */
const LEG_R_EDGE = [0, 11, 10, 9, 8, 7].map((i) => legPts(i, true))

// ---------------------------------------------------------------------------------------------

const armL = region(armRows())
const handL = region(handRows())
const sleeveL = region(SLEEVE_L)
const legL = region(LEG_L)
const shoeL = region(shoeRows())
const cuffL = region(CUFF_L)

const regions: Record<RegionName, PathKeyframe[]> = {
  neck: region(NECK, true),
  tee: region(TEE, true),
  collar: region(COLLAR, true),
  teeShade: region(TEE_SHADE),
  hemShadow: region(HEM_SHADOW, true),
  sleeveL,
  sleeveR: mirrorKeyframesX(sleeveL),
  armL,
  armR: mirrorKeyframesX(armL),
  handL,
  handR: mirrorKeyframesX(handL),
  legL,
  legR: mirrorKeyframesX(legL),
  shoeL,
  shoeR: mirrorKeyframesX(shoeL),
  cuffL,
  cuffR: mirrorKeyframesX(cuffL),
  // The arm bands run on down through the hand (also drawn clipped to the hand), so the shade
  // continues across the wrist instead of stopping under the hand.
  armShadeL: region(edgeBand(ARM_L_EDGE, [15, 20, 30], 240)),
  armShadeR: region(edgeBand(ARM_R_EDGE, [15, 20, 30], 240)),
  legShadeL: region(edgeBand(LEG_L_EDGE, [20, 25, 36])),
  legShadeR: region(edgeBand(LEG_R_EDGE, [20, 25, 36])),
}

export const BELLY_FORWARD: BodyTemplate = {
  id: 'belly-forward',
  regions,
  /** Landmarks for flat decorations (knee folds, shoe sole, pockets), keyed [BMI 17, 25, 40]. */
  marks: {
    kneeX: [405, 399, 377],
    kneeY: [2090, 2090, 2095],
    kneeW: [39, 55, 96],
    shoeCx: [404, 398, 376],
    shoeW: [58, 68, 88],
    pocketX0: [430, 418, 380],
    pocketX1: [344, 306, 222],
    pocketY0: [1476, 1488, 1524],
    pocketY1: [1536, 1550, 1600],
  },
}

export type { N }
