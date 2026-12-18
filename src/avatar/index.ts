export { AvatarView, type AvatarViewProps } from './AvatarView'
export { AvatarLab } from './AvatarLab'
export type { AvatarReaction } from './useAvatarMotion'
export {
  ACCESSORIES,
  BACKGROUNDS,
  CLOTHING_COLORS,
  DEFAULT_IDS,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  SKIN_TONES,
  resolveLook,
  sanitizeLook,
  type BackgroundOption,
  type ChoiceOption,
  type ColorOption,
  type ResolvedLook,
} from './palettes'
export { faceCues, healthFilterValues, vitality, type FaceCues, type HealthFilterValues, type Vitality } from './vitality'
export { appliedFrame, calibratedShapeBmi, describeAvatar, shapeBmiFor, tweakGate } from './render'
export { DEFAULT_PROPORTIONS, figureHeight, makeWarp, warpPath, type Proportions, type Warp } from './body/proportions'
export * from './config'
