/**
 * Row types for the local Dexie database (REPORT §10.3). SHARED CONTRACT between src/db (storage),
 * src/domain (pure logic), src/ai, src/avatar and the UI.
 *
 * Rules (DECISIONS D8, §17.7):
 *  - Every row carries `userId` (default LOCAL_USER = 'local') so auth/sync is additive later.
 *  - Weights are stored in kg and heights in cm at full precision; round only for display.
 *  - Calendar days are local `YYYY-MM-DD` strings (DayKey) plus the device's IANA zone; a day rolls
 *    at local midnight, and late-night entries before `Profile.dayCutoffHour` (default 3) belong
 *    to the previous day.
 *  - Timestamps are epoch milliseconds (numbers), so rows are JSON/backup friendly.
 * You may ADD optional fields; do not rename or remove existing ones.
 */
import type { AvatarConfig } from '@/avatar/config'

export const LOCAL_USER = 'local'
export type UserId = string

/** Local calendar date, 'YYYY-MM-DD'. */
export type DayKey = string

export type Sex = 'female' | 'male'
export type UnitsPref = 'metric' | 'imperial'
export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export type FoodSource = 'user' | 'bundled' | 'off' | 'fdc' | 'ai'
export type Confidence = 'low' | 'medium' | 'high'

export interface Profile {
  /** PK */
  userId: UserId
  displayName: string | null
  heightCm: number
  /** Needed only for the energy estimate; null = unspecified (uses the higher kcal floor). */
  sex: Sex | null
  birthYear: number | null
  /** Physical-activity level multiplier (FAO/WHO ladder, REPORT §9.3). Default 1.55. */
  pal: number
  unitsPref: UnitsPref
  /** Use the 23 / 27.5 BMI cut-offs (WHO 2004 Asian consultation). Default false. */
  ethnicityCutoffs: boolean
  /** Meals/weigh-ins logged before this local hour count as the previous day. Default 3. */
  dayCutoffHour: number
  /** The owner confirmed they are 18+ and not pregnant/breastfeeding (REPORT §9.2 gating). */
  adultConfirmed: boolean
  createdAt: number
  updatedAt: number
}

export interface WeightEntry {
  /** PK: [userId+date]. One row per day; re-weighing the same day overwrites. */
  userId: UserId
  date: DayKey
  kg: number
  /** IANA zone the entry was made in, e.g. 'America/New_York'. */
  tz: string
  source: 'manual' | 'import'
  note: string | null
  createdAt: number
  updatedAt: number
}

export interface Goal {
  /** PK, auto-increment. */
  id?: number
  userId: UserId
  targetKg: number
  /** Optional target date; null = no deadline. */
  targetDate: DayKey | null
  /** Trend weight when the goal was set. */
  startKg: number
  startDate: DayKey
  /** At most one active goal per user. */
  active: boolean
  createdAt: number
  /** Bumped on every write (activate/deactivate included). Optional so older rows/backups still load. */
  updatedAt?: number
}

export interface Nutrients {
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
}

export interface Portion {
  label: string
  grams: number
}

export interface Food {
  /** PK, auto-increment. */
  id?: number
  userId: UserId
  name: string
  brand?: string | null
  /** Per 100 g. */
  per100g: Nutrients
  portions: Portion[]
  source: FoodSource
  barcode?: string | null
  attributionUrl?: string | null
  favorite: boolean
  lastUsedAt: number | null
  createdAt: number
  /** Bumped on every write. Optional so older rows/backups still load. */
  updatedAt?: number
}

/** Present on a meal item that came from an AI estimate (REPORT §5.3, §5.4). */
export interface AiEstimateMeta {
  provider: string
  model: string
  confidence: Confidence
  kcalLow: number
  kcalHigh: number
  gramsLow: number
  gramsHigh: number
}

export interface MealItem {
  foodId?: number | null
  name: string
  grams: number
  kcal: number
  protein: number
  carbs: number
  fat: number
  estimate?: AiEstimateMeta
}

export interface Meal {
  /** PK, auto-increment. Index: [userId+date]. */
  id?: number
  userId: UserId
  date: DayKey
  slot: MealSlot
  items: MealItem[]
  /** Optional <= 50 KB JPEG thumbnail of an AI photo; the full photo is never stored. */
  thumb?: Blob | null
  createdAt: number
  updatedAt: number
}

export interface SavedMeal {
  /** PK, auto-increment. */
  id?: number
  userId: UserId
  name: string
  items: MealItem[]
  kcal: number
  lastUsedAt: number | null
  createdAt: number
  /** Bumped on every write. Optional so older rows/backups still load. */
  updatedAt?: number
}

export interface AvatarRow {
  /** PK */
  userId: UserId
  config: AvatarConfig
  updatedAt: number
}

/** Misc settings. PK: [userId+key]. Included in backups, so never store secrets here. */
export interface SettingRow {
  userId: UserId
  key: string
  value: unknown
  updatedAt: number
}

/**
 * Secrets: the wrapped AI key and its non-extractable CryptoKey (REPORT §7.4, §17.4 D1).
 * NEVER included in backup exports (a wrapped key is useless on another device and leaking it
 * would defeat the wrapping). PK: id (e.g. 'ai-key-wrap', 'ai-key-cipher:gemini').
 */
export interface SecretRow {
  id: string
  userId: UserId
  value: unknown
  updatedAt: number
}
