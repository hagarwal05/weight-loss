/**
 * What finishing onboarding writes, kept out of the component so the order and the data are testable.
 * Profile first (height is the only required field), then the first weigh-in, then the goal, then the
 * "done" flag last: if anything fails part-way the flag is unset, so the user simply sees onboarding
 * again with their earlier answers already stored (every write is an upsert and safe to repeat).
 */
import { goalRepo, profileRepo, setSetting, SETTING_KEYS, weightRepo, type ProfileInput } from '@/db'
import type { DayKey } from '@/db/types'
import { ensurePersistentStorage } from '@/lib/storage'

export interface OnboardingResult {
  profile: Required<Pick<ProfileInput, 'heightCm' | 'unitsPref' | 'sex' | 'birthYear' | 'pal' | 'adultConfirmed'>>
  displayName: string | null
  today: DayKey
  currentKg: number
  /** Null when the user skipped the goal. */
  goal: { targetKg: number; targetDate: DayKey | null } | null
}

export async function finishOnboarding(result: OnboardingResult, options: { standalone: boolean }): Promise<void> {
  await profileRepo.save({ ...result.profile, displayName: result.displayName })
  await weightRepo.upsert({ date: result.today, kg: result.currentKg })
  if (result.goal) {
    await goalRepo.setActiveGoal({
      targetKg: result.goal.targetKg,
      targetDate: result.goal.targetDate,
      startKg: result.currentKg,
      startDate: result.today,
    })
  }
  await setSetting(SETTING_KEYS.onboardingDone, true)
  // Best effort and silent: on iOS a Home Screen app is granted persistence without a prompt, and a
  // denial must never block the user from starting. The helper also records the answer for Diagnostics.
  if (options.standalone) await ensurePersistentStorage({ standalone: true }).catch(() => undefined)
}
