export * from './types'
export { DB_NAME, CURRENT_DB_VERSION, SECRET_TABLES, MirrorDB, createDb, getDb, setDb, peekDb, tableNames } from './schema'
export { MIGRATIONS, applyMigrations, type Migration } from './migrations'
export {
  DbError,
  NotFoundError,
  DB_ERROR_MESSAGES,
  classifyDbError,
  toDbError,
  guard,
  type DbErrorKind,
} from './errors'
export { dbStatusStore, openDb, retryOpenDb, reportDbError, useDbStatus, withDb, type DbStatus, type DbStatusState } from './status'
// Calendar maths (toDayKey, addDaysKey, ...) lives in '@/domain'; only the repo guards are re-exported here.
export { assertDayKey, localTimeZone } from './dayKey'
export { profileRepo, defaultProfile, type ProfileInput } from './profileRepo'
export { weightRepo, MAX_KG, type WeightInput } from './weightRepo'
export { goalRepo, type GoalInput } from './goalRepo'
export { foodRepo, matchRank, type FoodInput, type FoodPatch } from './foodRepo'
export { savedMealRepo, type SavedMealInput } from './savedMealRepo'
export { mealRepo, compareMeals, type MealInput, type MealPatch } from './mealRepo'
export { daySummaries, EMPTY_DAY_SUMMARIES, type DaySummary } from './daySummaries'
export { avatarRepo, type AvatarPatch } from './avatarRepo'
export { SETTING_KEYS, getSetting, setSetting, deleteSetting, settingsRepo, type SettingKey } from './settingsRepo'
export { createSecretsStore, secretsStore } from './secretsStore'
export { wipeAllData } from './wipe'
export {
  BACKUP_MAX_AGE_DAYS,
  BACKUP_MAX_NEW_ENTRIES,
  MIN_ENTRIES_FOR_FIRST_BACKUP,
  bumpEntryCounter,
  evaluateNudge,
} from './backupState'
export { prepareBackup, type PreparedBackup } from './backupPrep'
export {
  BACKUP_MIME,
  backupFilename,
  backupNudge,
  exportBackup,
  importBackup,
  markBackedUp,
  noteEntryAdded,
  purgeStaleRestoreDbs,
  shareOrDownload,
  type BackupNudge,
  type BackupNudgeReason,
  type ImportErrorCode,
  type ImportResult,
  type ShareDeps,
  type ShareResult,
} from './backup'
export {
  useActiveGoal,
  useAvatarConfig,
  useBackupNudge,
  useDaySummaries,
  useFavoriteFoods,
  useLiveState,
  useMealsForDay,
  useProfile,
  useProfileState,
  useRecentFoods,
  useSavedMeals,
  useSetting,
  useWeightOn,
  useWeights,
  type LiveState,
} from './hooks'
