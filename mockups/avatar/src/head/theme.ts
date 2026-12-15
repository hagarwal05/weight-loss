// Forked from Bean Heads (MIT) (c) Robert Broersma — modified for Mirror
// Upstream: https://github.com/RobertBroersma/beanheads/blob/599d162baf0df31b2736ca2e7b9e2ff7baf5c37d/core/src/theme.ts
// Licence: see ./LICENSE-beanheads.txt (MIT).
// Modifications for Mirror: palettes exported as plain constants (no ThemeContext); added the
// `darkBrown` hair colour used by the default identity; dropped lip and background colours.

export interface ColorPair {
  base: string
  shadow: string
}

/** Upstream skin pairs (base / shadow). The editor will extend these to 8–10 later. */
export const SKIN_TONES = {
  light: { base: '#fdd2b2', shadow: '#f3ab98' },
  yellow: { base: '#FBE8B3', shadow: '#EDD494' },
  brown: { base: '#D8985D', shadow: '#C6854E' },
  dark: { base: '#A56941', shadow: '#8D5638' },
  red: { base: '#CC734C', shadow: '#B56241' },
  black: { base: '#754437', shadow: '#6B3D34' },
} satisfies Record<string, ColorPair>

export const HAIR_COLORS = {
  blonde: { base: '#FEDC58', shadow: '#EDBF2E' },
  orange: { base: '#D96E27', shadow: '#C65C22' },
  black: { base: '#592d3d', shadow: '#592d3d' },
  white: { base: '#ffffff', shadow: '#E2E2E2' },
  brown: { base: '#A56941', shadow: '#8D5638' },
  /** Mirror addition: default identity colour. */
  darkBrown: { base: '#6E4530', shadow: '#5A3725' },
  blue: { base: '#85c5e5', shadow: '#67B7D6' },
  pink: { base: '#D69AC7', shadow: '#C683B4' },
} satisfies Record<string, ColorPair>

/** Upstream clothing colours, reused for hats. */
export const CLOTHING_COLORS = {
  white: { base: '#FFFFFF', shadow: '#E2E2E2' },
  blue: { base: '#85c5e5', shadow: '#67B7D6' },
  black: { base: '#633749', shadow: '#5E3244' },
  green: { base: '#89D86F', shadow: '#7DC462' },
  red: { base: '#D67070', shadow: '#C46565' },
} satisfies Record<string, ColorPair>

/** Upstream outline colour (aubergine). Default for outlines and facial-feature ink. */
export const OUTLINE = '#592d3d'
export const WHITE = '#ffffff'
export const TONGUE = '#f28195'
