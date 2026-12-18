/**
 * Editor palettes (REPORT §4.3): ids + labels + colours for every look option, and the resolver that
 * turns a stored `AvatarLook` into concrete render values. Unknown ids (an old backup, a typo, a
 * future option) always resolve to the default, never throw.
 *
 * Ids are what the db stores (AvatarLook is all strings), so NEVER rename an id; add new ones.
 * Defaults must match DEFAULT_AVATAR_LOOK in ./config.ts (palettes.test.ts enforces it).
 */
import { BODY_BASES, CHEST_SHAPES, clampBuild, clampProportion, type AvatarLook, type BodyBase, type ChestShape } from './config'
import type { Accessory, ColorPair, FacialHair, Hat, HairStyle } from './head/BeanHead'

export interface ColorOption extends ColorPair {
  id: string
  label: string
}

export interface ChoiceOption<V extends string = string> {
  id: string
  label: string
  /** The head component's value for this option. */
  value: V
}

export interface BackgroundOption {
  id: string
  label: string
  /** Top / bottom gradient stops; null = no backdrop (the host's own time-of-day gradient shows through). */
  stops: readonly [top: string, bottom: string] | null
}

// ---------------------------------------------------------------------------------------------
// Skin: the six upstream Bean Heads pairs plus four more (base / shadow), ordered light -> dark by
// luminance (Sand is paler than Light, so it comes before it; ids never change, only their order).
// ---------------------------------------------------------------------------------------------
export const SKIN_TONES: readonly ColorOption[] = [
  { id: 'fair', label: 'Fair', base: '#FFE2D0', shadow: '#F6C2AA' },
  { id: 'yellow', label: 'Sand', base: '#FBE8B3', shadow: '#EDD494' },
  { id: 'light', label: 'Light', base: '#fdd2b2', shadow: '#f3ab98' },
  { id: 'rose', label: 'Rose', base: '#EDB19A', shadow: '#DB957F' },
  { id: 'tan', label: 'Tan', base: '#E6B07A', shadow: '#D39A62' },
  { id: 'brown', label: 'Honey', base: '#D8985D', shadow: '#C6854E' },
  { id: 'red', label: 'Terracotta', base: '#CC734C', shadow: '#B56241' },
  { id: 'dark', label: 'Caramel', base: '#A56941', shadow: '#8D5638' },
  { id: 'bronze', label: 'Bronze', base: '#8F5A3E', shadow: '#7B4A31' },
  { id: 'black', label: 'Espresso', base: '#754437', shadow: '#6B3D34' },
]

export const HAIR_COLORS: readonly ColorOption[] = [
  { id: 'black', label: 'Black', base: '#592d3d', shadow: '#592d3d' },
  { id: 'darkBrown', label: 'Dark brown', base: '#6E4530', shadow: '#5A3725' },
  { id: 'brown', label: 'Brown', base: '#A56941', shadow: '#8D5638' },
  { id: 'blonde', label: 'Blonde', base: '#FEDC58', shadow: '#EDBF2E' },
  { id: 'orange', label: 'Ginger', base: '#D96E27', shadow: '#C65C22' },
  { id: 'grey', label: 'Grey', base: '#A3A3AB', shadow: '#8B8B94' },
  { id: 'white', label: 'Silver', base: '#ffffff', shadow: '#E2E2E2' },
  { id: 'blue', label: 'Blue', base: '#85c5e5', shadow: '#67B7D6' },
  { id: 'pink', label: 'Pink', base: '#D69AC7', shadow: '#C683B4' },
]

export const HAIR_STYLES: readonly ChoiceOption<HairStyle>[] = [
  { id: 'short', label: 'Short', value: 'short' },
  { id: 'bob', label: 'Bob', value: 'bob' },
  { id: 'long', label: 'Long', value: 'long' },
  { id: 'pixie', label: 'Pixie', value: 'pixie' },
  { id: 'buzz', label: 'Buzz cut', value: 'buzz' },
  { id: 'afro', label: 'Afro', value: 'afro' },
  { id: 'bun', label: 'Bun', value: 'bun' },
  { id: 'balding', label: 'Balding', value: 'balding' },
  { id: 'none', label: 'Bald', value: 'none' },
]

export const FACIAL_HAIR: readonly ChoiceOption<FacialHair>[] = [
  { id: 'none', label: 'None', value: 'none' },
  { id: 'stubble', label: 'Stubble', value: 'stubble' },
  { id: 'beard', label: 'Beard', value: 'mediumBeard' },
]

export const ACCESSORIES: readonly ChoiceOption<Accessory>[] = [
  { id: 'none', label: 'None', value: 'none' },
  { id: 'round', label: 'Round glasses', value: 'roundGlasses' },
  { id: 'tiny', label: 'Small glasses', value: 'tinyGlasses' },
  { id: 'shades', label: 'Sunglasses', value: 'shades' },
]

export const HATS: readonly ChoiceOption<Hat>[] = [
  { id: 'none', label: 'None', value: 'none' },
  { id: 'beanie', label: 'Beanie', value: 'beanie' },
  { id: 'turban', label: 'Turban', value: 'turban' },
]

/** Tee colour (base) and its one shadow tone. Hats reuse it so the outfit matches. */
export const CLOTHING_COLORS: readonly ColorOption[] = [
  { id: 'teal', label: 'Teal', base: '#32b699', shadow: '#159881' },
  { id: 'coral', label: 'Coral', base: '#f37e61', shadow: '#d9644a' },
  { id: 'navy', label: 'Navy', base: '#4565a8', shadow: '#334f8a' },
  { id: 'mustard', label: 'Mustard', base: '#e9b73b', shadow: '#c99a25' },
  { id: 'plum', label: 'Plum', base: '#8e5ca8', shadow: '#744889' },
  { id: 'sage', label: 'Sage', base: '#8db38b', shadow: '#739a72' },
  { id: 'rose', label: 'Rose', base: '#e58aa8', shadow: '#cb6f8e' },
  { id: 'slate', label: 'Slate', base: '#6d7c8f', shadow: '#566475' },
]

/**
 * Backdrops. 'default' draws nothing: the home screen's own full-bleed gradient shifts with the time
 * of day (REPORT §8.3), and the avatar must sit on it unchanged.
 */
export const BACKGROUNDS: readonly BackgroundOption[] = [
  { id: 'default', label: 'Time of day', stops: null },
  { id: 'peach', label: 'Peach', stops: ['#FFE8D6', '#FBD3C0'] },
  { id: 'mint', label: 'Mint', stops: ['#DDF3EA', '#BDE3D6'] },
  { id: 'sky', label: 'Sky', stops: ['#DCEBFA', '#BFD8F2'] },
  { id: 'lavender', label: 'Lavender', stops: ['#E9E1F7', '#D3C6EE'] },
]

// ---------------------------------------------------------------------------------------------
// Defaults + lookups (unknown id -> default)
// ---------------------------------------------------------------------------------------------

export const DEFAULT_IDS = {
  skinTone: 'brown',
  hairStyle: 'short',
  hairColor: 'darkBrown',
  facialHair: 'none',
  accessory: 'none',
  hat: 'none',
  clothingColor: 'teal',
  background: 'default',
} as const

function pick<T extends { id: string }>(options: readonly T[], id: unknown, fallbackId: string): T {
  const hit = options.find((o) => o.id === id) ?? options.find((o) => o.id === fallbackId) ?? options[0]
  if (!hit) throw new Error('palette is empty')
  return hit
}

export const skinById = (id: unknown): ColorOption => pick(SKIN_TONES, id, DEFAULT_IDS.skinTone)
export const hairColorById = (id: unknown): ColorOption => pick(HAIR_COLORS, id, DEFAULT_IDS.hairColor)
export const hairStyleById = (id: unknown): ChoiceOption<HairStyle> => pick(HAIR_STYLES, id, DEFAULT_IDS.hairStyle)
export const facialHairById = (id: unknown): ChoiceOption<FacialHair> => pick(FACIAL_HAIR, id, DEFAULT_IDS.facialHair)
export const accessoryById = (id: unknown): ChoiceOption<Accessory> => pick(ACCESSORIES, id, DEFAULT_IDS.accessory)
export const hatById = (id: unknown): ChoiceOption<Hat> => pick(HATS, id, DEFAULT_IDS.hat)
export const clothingById = (id: unknown): ColorOption => pick(CLOTHING_COLORS, id, DEFAULT_IDS.clothingColor)
export const backgroundById = (id: unknown): BackgroundOption => pick(BACKGROUNDS, id, DEFAULT_IDS.background)

/** A stored look resolved to concrete render values. */
export interface ResolvedLook {
  skin: ColorOption
  hairStyle: HairStyle
  hairColor: ColorOption
  facialHair: FacialHair
  accessory: Accessory
  hat: Hat
  clothing: ColorOption
  background: BackgroundOption
  bodyBase: BodyBase
  /** Proportions in [-1, 1] (clamped). */
  height: number
  shoulders: number
  hips: number
  /** BMI-equivalent shape nudge in [-5, 5] (clamped; the safety rules live in render.ts). */
  build: number
  chest: ChestShape
}

export function resolveLook(look: Partial<AvatarLook> | null | undefined): ResolvedLook {
  return {
    skin: skinById(look?.skinTone),
    hairStyle: hairStyleById(look?.hairStyle).value,
    hairColor: hairColorById(look?.hairColor),
    facialHair: facialHairById(look?.facialHair).value,
    accessory: accessoryById(look?.accessory).value,
    hat: hatById(look?.hat).value,
    clothing: clothingById(look?.clothingColor),
    background: backgroundById(look?.background),
    bodyBase: BODY_BASES.find((b) => b === look?.bodyBase) ?? 'belly-forward',
    height: clampProportion(look?.height),
    shoulders: clampProportion(look?.shoulders),
    hips: clampProportion(look?.hips),
    build: clampBuild(look?.build),
    chest: CHEST_SHAPES.find((c) => c === look?.chest) ?? 'flat',
  }
}

/** The look with every palette id replaced by a known one (what normalizeAvatarConfig stores). */
export function sanitizeLook(look: AvatarLook): AvatarLook {
  return {
    ...look,
    skinTone: skinById(look.skinTone).id,
    hairStyle: hairStyleById(look.hairStyle).id,
    hairColor: hairColorById(look.hairColor).id,
    facialHair: facialHairById(look.facialHair).id,
    accessory: accessoryById(look.accessory).id,
    hat: hatById(look.hat).id,
    clothingColor: clothingById(look.clothingColor).id,
    background: backgroundById(look.background).id,
    height: clampProportion(look.height),
    shoulders: clampProportion(look.shoulders),
    hips: clampProportion(look.hips),
    build: clampBuild(look.build),
    chest: CHEST_SHAPES.find((c) => c === look.chest) ?? 'flat',
  }
}
