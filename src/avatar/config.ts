/**
 * Avatar look + behaviour settings. SHARED CONTRACT between the avatar (rendering), the db layer
 * (stored as the `avatar` row, REPORT §10.3) and the UI (editor, settings).
 *
 * Palette ids are plain strings; src/avatar owns the palettes and `normalizeAvatarConfig` maps any
 * unknown id (e.g. from an old backup) back to a default, so stored rows never crash rendering.
 * You may ADD optional fields; do not rename or remove existing ones.
 */
import { z } from 'zod'

export const BODY_CHANGES = ['on', 'subtle', 'off'] as const
export const EXPRESSION_MODES = ['gentle', 'honest'] as const
export const HEALTH_STYLES = ['vitality', 'literal'] as const
export const BODY_BASES = ['neutral', 'belly-forward', 'hip-forward'] as const
export const CHEST_SHAPES = ['flat', 'bust'] as const

export type BodyChanges = (typeof BODY_CHANGES)[number]
export type ExpressionMode = (typeof EXPRESSION_MODES)[number]
export type HealthStyle = (typeof HEALTH_STYLES)[number]
export type BodyBase = (typeof BODY_BASES)[number]
export type ChestShape = (typeof CHEST_SHAPES)[number]

/** Slider ranges (the editor, the clamp below and the tests all read these). */
export const PROPORTION_LIMIT = 1
export const BUILD_LIMIT = 5
export const BUILD_STEP = 0.5

/**
 * A finite number clamped into [-limit, limit]; anything that is not a number (NaN, a string from a
 * hand-edited backup) is the default. Clamped rather than reset, so a stored 7 on a [-5, 5] slider is just 5.
 */
const clampTo = (v: unknown, limit: number, step?: number): number => {
  if (typeof v !== 'number' || Number.isNaN(v)) return 0
  const c = Math.min(limit, Math.max(-limit, v))
  const snapped = step ? Math.round(c / step) * step : c
  return snapped === 0 ? 0 : snapped
}
export const clampProportion = (v: unknown): number => clampTo(v, PROPORTION_LIMIT)
export const clampBuild = (v: unknown): number => clampTo(v, BUILD_LIMIT, BUILD_STEP)
const clampedField = (limit: number, step?: number) =>
  z
    .unknown()
    .optional()
    .transform((v) => clampTo(v, limit, step))

/** What the figure looks like (REPORT §4.3). */
export const avatarLookSchema = z.object({
  skinTone: z.string().catch('brown'),
  hairStyle: z.string().catch('short'),
  hairColor: z.string().catch('darkBrown'),
  facialHair: z.string().catch('none'),
  accessory: z.string().catch('none'),
  hat: z.string().catch('none'),
  clothingColor: z.string().catch('teal'),
  bodyBase: z.enum(BODY_BASES).catch('belly-forward'),
  background: z.string().catch('default'),
  /** Proportions: how the body is built, independent of weight. 0 = the default figure. */
  height: clampedField(PROPORTION_LIMIT), // shorter (-1) .. taller (+1)
  shoulders: clampedField(PROPORTION_LIMIT), // narrower .. broader
  hips: clampedField(PROPORTION_LIMIT), // narrower .. wider
  /** BMI-equivalent units: "slimmer .. fuller than your BMI suggests". Shape only; safety rules in render.ts. */
  build: clampedField(BUILD_LIMIT, BUILD_STEP),
  chest: z.enum(CHEST_SHAPES).catch('flat'),
})
export type AvatarLook = z.infer<typeof avatarLookSchema>

/** Behaviour toggles (DECISIONS D1, D2; REPORT §4.2 safety rules and §4.4). */
export const avatarSettingsSchema = z.object({
  /** How strongly the body follows the trend. 'off' pins the body at the BMI-25 keyframe. */
  bodyChanges: z.enum(BODY_CHANGES).catch('on'),
  /** D2: 'honest' (default) frowns fully when the trend moves away from goal; 'gentle' floors at neutral. */
  expressionMode: z.enum(EXPRESSION_MODES).catch('honest'),
  /** D1: 'vitality' (default) = flush/sweat/desaturate; 'literal' = opt-in sepia tint at BMI >= 25. */
  healthStyle: z.enum(HEALTH_STYLES).catch('vitality'),
  showBmi: z.boolean().catch(true),
})
export type AvatarSettings = z.infer<typeof avatarSettingsSchema>

export const avatarConfigSchema = z.object({
  look: avatarLookSchema,
  settings: avatarSettingsSchema,
})
export type AvatarConfig = z.infer<typeof avatarConfigSchema>

export const DEFAULT_AVATAR_LOOK: AvatarLook = avatarLookSchema.parse({})
export const DEFAULT_AVATAR_SETTINGS: AvatarSettings = avatarSettingsSchema.parse({})
export const DEFAULT_AVATAR_CONFIG: AvatarConfig = { look: DEFAULT_AVATAR_LOOK, settings: DEFAULT_AVATAR_SETTINGS }

/** Parse anything (unknown ids, missing fields, null) into a valid config. Never throws. */
export function normalizeAvatarConfig(input: unknown): AvatarConfig {
  const raw = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
  return {
    look: avatarLookSchema.parse(raw.look ?? {}),
    settings: avatarSettingsSchema.parse(raw.settings ?? {}),
  }
}
