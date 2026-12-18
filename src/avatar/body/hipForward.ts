/**
 * True Proportions, hip-forward (gynoid) template: the same 21 regions, rows and command structure
 * as bellyForward.ts, with only node positions and handles moved, so the two blend number by number
 * ('neutral' = the exact midpoint). BMI 17 stays close to belly-forward; from BMI 20 the choice
 * already shows (a defined waist over fuller hips: ~12 units of silhouette at 22, ~16 at 25, so
 * tapping 'Around the hips' in the editor visibly changes a healthy-BMI figure), and it opens up
 * towards BMI 40, where the weight sits in the hips, bottom and thighs: the waist stays defined and
 * clearly narrower than the hips, the tee hem is nearly level (little belly, no love-handle
 * overhang), shoulders, upper arms and neck are a bit slimmer, and the stance is slightly wider.
 *
 * Same landmarks as belly-forward (collar ~800-866, shoulder ~850, armpit ~1040, waist ~1250, tee hem
 * ~1465-1495, crotch ~1600-1660, knee ~2090, jeans hem ~2584, sole 2693); the widest point at BMI 40
 * is the jeans hip at y ~1600 (half-width ~312).
 */
import { at, mirrorKeyframesX, type PathKeyframe } from '../lib/path'
import { region, row as r, rowOf, type Row } from './nodes'
import type { BodyTemplate, RegionName, Triple } from './template'

// Neck width 120 | 136 | 170 (belly-forward: 206): a leaner neck, no double-chin mass in the collar.
const NECK: Row[] = [
  r([500, 690], [500, 690], [500, 690]),
  r([440, 700, 180, 90], [432, 700, 180, 90], [415, 700, 180, 90]),
  r([441, 800, 91], [433, 800, 91], [415, 798, 92]),
  r([420, 884, 118, 0], [412, 884, 118, 0], [392, 900, 118, 0]),
  r([500, 896], [500, 896], [500, 908]),
]

// Tee: the upper body is belly-forward's, narrower at BMI 40. The waist stays in at every BMI and the
// flank flares out to the hem corner (the tee follows the hips), so the hem is nearly level. The BMI 25
// column is pulled in at the waist and hem corner so a healthy-BMI figure already differs from
// belly-forward at editor size. The mass taken off the chest and waist goes into the legs below, so the
// same BMI draws the same amount of body (structure.test.ts keeps the silhouette area within 3%).
const TEE: Row[] = [
  r([500, 866], [500, 862], [500, 870]), // neckline centre
  r([428, 812, -120, 150, null, 40], [418, 808, -120, 158, null, 52], [400, 818, -127, 155, null, 56]), // neckline side
  r([330, 880, 146, 100, 30, 30], [296, 858, 162, 98, 36, 30], [290, 850, 164, 100, 42, 32]), // shoulder point
  r([322, 958], [286, 950], [278, 956]), // armhole (under the sleeve)
  r([332, 1044], [298, 1040], [278, 1050]), // armpit
  r([336, 1130], [302, 1130], [262, 1135]), // chest
  r([352, 1252], [332, 1252], [272, 1256]), // waist (narrowest part of the torso at every BMI)
  r([346, 1384], [312, 1384], [240, 1388]), // flank flaring towards the hips
  r([340, 1462, 92, 4, 20, 50], [294, 1472, 92, 4, 22, 54], [208, 1486, 96, 5, 28, 64]), // hem corner
  r([500, 1468], [500, 1479], [500, 1494]), // hem centre (almost level with the corners)
]

const COLLAR: Row[] = [
  r([500, 866], [500, 862], [500, 870]),
  r([428, 812, -120, 150, null, 8], [418, 808, -120, 158, null, 8], [400, 818, -127, 155, null, 8]),
  r([407, 823, 160, 58, 8, null], [397, 819, 161, 58, 8, null], [377, 829, 162, 58, 8, null]),
  r([500, 890], [500, 886], [500, 894]),
]

// Tee shadow: the left-flank strip, then a shallow under-hem band (a small bowl: no belly to shade).
const TEE_SHADE: Row[] = [
  r([340, 1040, 80, 64, null, 40], [306, 1038, 80, 66, null, 40], [280, 1050, 82, 66, null, 44]),
  r([366, 1180, 90], [344, 1180, 91], [284, 1180, 92]),
  r([376, 1300, 90], [356, 1300, 91], [310, 1296, 92]),
  r([388, 1420, 58], [352, 1414, 56], [310, 1416, 54]),
  r([500, 1442, 0], [500, 1456, 0], [500, 1468, 0]),
  r([636, 1446, 4], [648, 1450, 0], [660, 1464, 2]),
  r([710, 1478, 24, 90], [730, 1486, 26, 90], [812, 1488, 14, 90]),
  r([710, 1570, 90, 180], [730, 1580, 90, 180], [812, 1600, 90, 180]),
  r([250, 1570, 180, -90], [240, 1580, 180, -90], [170, 1600, 180, -90]),
  r([250, 1036, -90, 0], [240, 1038, -90, 0], [170, 1050, -90, 0]),
]

/** The tee's cast shadow on the jeans just below the hem (denim shadow tone, clipped to the legs, so it overshoots the side seam on purpose). */
const HEM_SHADOW: Row[] = [
  r([500, 1400], [500, 1400], [500, 1400]),
  r([300, 1400, 180, 90], [262, 1400, 180, 90], [200, 1400, 180, 90]),
  r([304, 1486, 90, 0, null, 60], [262, 1496, 90, 0, null, 60], [196, 1508, 90, 4, null, 70]),
  r([500, 1492], [500, 1503], [500, 1516]),
]

// ---------------------------------------------------------------------------------------------
// Arms. Stations [y, centre x, outer half-width, inner half-width] per BMI. Slimmer than belly-forward
// at BMI 40 and hung from the narrower shoulder. The elbow carries the arm out and the forearm angles
// back in over the hip, so the gap to the body stays small (no stiff A-frame) and the hand still clears
// the broad hip with the thumb free. The BMI 17 / 25 wrist and hand sit further out than belly-forward's
// so the thumb never lands on the broader hip's seam (structure.test.ts: clearance >= 0 at BMI 14-30).
// ---------------------------------------------------------------------------------------------
type Station = readonly [y: number, cx: number, wo: number, wi: number]
type Stations = readonly [Station, Station, Station]
const ARM_STATIONS: readonly Stations[] = [
  // cap (hidden under the sleeve)
  [[954, 314, 10, 14], [934, 278, 18, 22], [934, 278, 26, 31]],
  // deltoid / upper arm (under the sleeve)
  [[1012, 306, 22, 27], [1005, 270, 36, 40], [1010, 252, 60, 62]],
  // biceps (just below the cuff)
  [[1145, 300, 29, 28], [1140, 260, 44, 41], [1140, 234, 63, 61]],
  // elbow
  [[1275, 297, 25, 24], [1272, 248, 35, 34], [1275, 196, 48, 45]],
  // forearm
  [[1410, 290, 26, 25], [1410, 235, 35, 34], [1414, 154, 43, 40]],
  // wrist (the hand covers it)
  [[1578, 283, 20, 20], [1578, 226, 26, 26], [1585, 112, 31, 31]],
]
const WRIST = at(ARM_STATIONS, ARM_STATIONS.length - 1, 'ARM_STATIONS')
const WRIST_BOTTOM: Triple = [1622, 1626, 1636]

function armRows(): Row[] {
  const rows: Row[] = []
  const last = ARM_STATIONS.length - 1
  rows.push(
    rowOf((k) => {
      const [y, cx] = at(at(ARM_STATIONS, 0), k)
      return [cx, y - 18, 180]
    }),
  )
  // The wrist station runs straight down so the hand's wrist nodes continue it without a kink.
  ARM_STATIONS.forEach((st, i) =>
    rows.push(
      rowOf((k) => {
        const [y, cx, wo] = at(st, k)
        return [cx - wo, y, i === last ? 90 : null]
      }),
    ),
  )
  rows.push(rowOf((k) => [at(WRIST, k)[1], at(WRIST_BOTTOM, k), 0]))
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
// Hand (skin): rounded mitten with a separated thumb, palm towards the thigh. [x, y, scale] per BMI.
// ---------------------------------------------------------------------------------------------
type HandAt = readonly [x: number, y: number, s: number]
const HAND_AT: readonly [HandAt, HandAt, HandAt] = [
  [283, 1596, 1.0],
  [226, 1600, 1.1],
  [112, 1610, 1.2],
]
function handRows(): Row[] {
  const nd = (dx: number, dy: number, a?: number | null, b?: number | null, li?: number | null, lo?: number | null): Row =>
    rowOf((k) => {
      const [wx, wy, s] = at(HAND_AT, k)
      const sc = (v: number | null | undefined) => (v == null ? v : v * s)
      return [wx + dx * s, wy + dy * s, a, b, sc(li), sc(lo)]
    })
  // The wrist nodes sit exactly on the arm's edge at the wrist station: one silhouette line.
  const wrist = (side: -1 | 1, a: number): Row =>
    rowOf((k) => {
      const [y, cx, wo, wi] = at(WRIST, k)
      return [cx + side * (side < 0 ? wo : wi), y, a]
    })
  return [
    nd(0, -34, 180),
    wrist(-1, 92),
    nd(-28, 62, 90),
    nd(-17, 121),
    nd(-1, 132, 0),
    nd(13, 112, -76),
    nd(15, 72, -82, 40, 8, 8),
    nd(33, 92, -12, null, 11, 13),
    nd(45, 50, -98),
    wrist(1, -92),
  ]
}

// ---------------------------------------------------------------------------------------------
// Sleeve (teal), viewer-left: follows the tee's shoulder / armpit; the cuff sits just outside the arm.
// ---------------------------------------------------------------------------------------------
const SLEEVE_L: Row[] = [
  r([330, 880, -82, 150, 30, 26], [296, 858, -82, 164, 30, 32], [290, 850, -84, 166, 32, 38]), // shoulder point
  r([293, 930, 118], [244, 916, 120], [208, 928, 122]), // deltoid cap
  r([268, 1096, 96, 4, null, 30], [210, 1092, 97, 4, null, 32], [152, 1104, 100, 5, null, 38]), // cuff outer
  r([340, 1088, 4, -92, 30], [310, 1084, 4, -94, 32], [290, 1096, 6, -98, 38]), // cuff inner
  r([338, 1040, -92], [306, 1036, -93], [284, 1046, -94]), // armpit
  r([328, 956, -96], [296, 946, -96], [284, 950, -92]), // armhole seam
]

// ---------------------------------------------------------------------------------------------
// Jeans leg, viewer-left. The hip, bottom and thigh are the widest part at BMI 40 (hip x 186 vs the
// 216 of belly-forward); the thighs meet from the crotch to y ~1850 and the stance is wider (ankle
// centre 404 | 398 | 369). The knee still pinches and the calf swells a little. The BMI 40 hip top
// stays well inside the tee (232): a frowning, slumped torso drops up to 14 units and must not expose it.
// ---------------------------------------------------------------------------------------------
const LEG_L: Row[] = [
  r([500, 1410, -90, 180], [500, 1410, -90, 180], [500, 1420, -90, 180]), // fly top (under the tee)
  r([350, 1420, 180, 98], [314, 1425, 180, 98], [232, 1440, 180, 102]), // hip top (under the tee)
  r([330, 1560], [282, 1560], [186, 1600]), // hip
  r([342, 1820], [305, 1820], [198, 1830]), // thigh
  r([366, 2090], [344, 2090], [270, 2095]), // knee
  r([355, 2290], [332, 2290], [266, 2295]), // calf
  r([363, 2584, 89, 2], [343, 2584, 88, 2], [280, 2584, 87, 1]), // hem outer
  r([445, 2588, 2, -88], [453, 2588, 2, -88], [458, 2588, 1, -87]), // hem inner
  r([456, 2290], [465, 2290], [482, 2295]), // calf inner
  r([444, 2090], [454, 2090], [470, 2095]), // knee inner
  r([468, 1820, -85], [482, 1820, -85], [500.5, 1850, -90]), // inner thigh (meets the other leg at 40)
  r([500, 1600, -62, -90, null, 30], [500, 1606, -60, -90, null, 30], [500.5, 1660, -90, -90, null, 44]), // crotch
]

/** Rolled denim cuff (denim shadow tone), clipped to the legs: a band just above the hem. */
const CUFF_L: Row[] = [
  r([330, 2536, 2], [310, 2536, 2], [244, 2534, 1]),
  r([480, 2542, 2, 90], [488, 2542, 2, 90], [500, 2540, 1, 90]),
  r([480, 2610, 90, 180], [488, 2610, 90, 180], [500, 2610, 90, 180]),
  r([330, 2610, 180, -90], [310, 2610, 180, -90], [244, 2610, 180, -90]),
]

// Sneaker (white), viewer-left, front view. [centre x, half-width] per BMI.
const SHOE_AT: readonly [readonly [number, number], readonly [number, number], readonly [number, number]] = [
  [404, 58],
  [398, 68],
  [369, 90],
]
function shoeRows(): Row[] {
  const nd = (fx: number, y: number, a?: number | null, b?: number | null, li?: number | null, lo?: number | null): Row =>
    rowOf((k) => {
      const [cx, w] = at(SHOE_AT, k)
      return [cx + fx * w, y, a, b, li, lo]
    })
  return [
    nd(0.1, 2562, 180),
    nd(-0.72, 2590, 150),
    nd(-1.22, 2628, 116),
    nd(-1.55, 2668, 90),
    nd(-1.26, 2693, 0, null, 18, null),
    nd(0.8, 2693, 0, null, null, 16),
    nd(0.96, 2650, -90),
    nd(0.74, 2588, -118),
  ]
}

// ---------------------------------------------------------------------------------------------
// Form shadows: a band of the material's one shadow tone along each limb's viewer-left edge (light
// comes from the viewer's right). Each band is a closed path, clipped to its limb at render time.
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
const ARM_L_EDGE: Edge[] = ARM_STATIONS.map((st) =>
  edgeOf((k) => [at(st, k)[1] - at(st, k)[2], at(st, k)[0]]),
)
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
  armShadeL: region(edgeBand(ARM_L_EDGE, [15, 20, 30], 240)),
  armShadeR: region(edgeBand(ARM_R_EDGE, [15, 20, 30], 240)),
  legShadeL: region(edgeBand(LEG_L_EDGE, [20, 25, 36])),
  legShadeR: region(edgeBand(LEG_R_EDGE, [20, 25, 36])),
}

export const HIP_FORWARD: BodyTemplate = {
  id: 'hip-forward',
  regions,
  /** Landmarks for flat decorations (knee folds, shoe sole, pockets), keyed [BMI 17, 25, 40]. */
  marks: {
    kneeX: [405, 399, 371],
    kneeY: [2090, 2090, 2095],
    kneeW: [39, 55, 98],
    shoeCx: [404, 398, 369],
    shoeW: [58, 68, 90],
    pocketX0: [430, 418, 392],
    pocketX1: [338, 292, 178],
    pocketY0: [1476, 1488, 1516],
    pocketY1: [1536, 1550, 1620],
  },
}
