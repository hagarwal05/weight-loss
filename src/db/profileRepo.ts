import { assertFiniteAtLeast } from './validate'
import { withDb } from './status'
import { LOCAL_USER, type Profile, type UserId } from './types'

export type ProfileInput = Partial<Omit<Profile, 'userId' | 'createdAt' | 'updatedAt'>>

/** Defaults from REPORT §9.3 / types.ts: PAL 1.55, metric, 03:00 day cutoff, adult not yet confirmed. */
export function defaultProfile(heightCm: number, userId: UserId = LOCAL_USER, now: number = Date.now()): Profile {
  return {
    userId,
    displayName: null,
    heightCm,
    sex: null,
    birthYear: null,
    pal: 1.55,
    unitsPref: 'metric',
    ethnicityCutoffs: false,
    dayCutoffHour: 3,
    adultConfirmed: false,
    createdAt: now,
    updatedAt: now,
  }
}

function validate(profile: Profile): void {
  assertFiniteAtLeast(profile.heightCm, 50, 'heightCm')
  if (profile.heightCm > 272) throw new RangeError('heightCm must be at most 272')
  assertFiniteAtLeast(profile.pal, 1, 'pal')
  if (profile.pal > 3) throw new RangeError('pal must be at most 3')
  if (!Number.isInteger(profile.dayCutoffHour) || profile.dayCutoffHour < 0 || profile.dayCutoffHour > 12) {
    throw new RangeError('dayCutoffHour must be an integer from 0 to 12')
  }
  if (profile.birthYear !== null && (!Number.isInteger(profile.birthYear) || profile.birthYear < 1900 || profile.birthYear > 2100)) {
    throw new RangeError('birthYear must be a plausible year or null')
  }
}

/** Drop keys whose value is undefined so a partial patch can't erase stored fields. */
function defined<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<T>
}

export const profileRepo = {
  get(userId: UserId = LOCAL_USER): Promise<Profile | undefined> {
    return withDb((db) => db.profiles.get(userId))
  },

  /**
   * Create or patch the profile. The first save must include `heightCm`; later saves merge the given
   * fields over the stored row (createdAt is kept, updatedAt is bumped).
   */
  save(input: ProfileInput, userId: UserId = LOCAL_USER): Promise<Profile> {
    return withDb((db) =>
      db.transaction('rw', db.profiles, async () => {
        const existing = await db.profiles.get(userId)
        const now = Date.now()
        const patch = defined(input)
        let base: Profile
        if (existing) {
          base = existing
        } else {
          if (typeof patch.heightCm !== 'number') throw new RangeError('heightCm is required when creating the profile')
          base = defaultProfile(patch.heightCm, userId, now)
        }
        const next: Profile = { ...base, ...patch, userId, createdAt: base.createdAt, updatedAt: now }
        validate(next)
        await db.profiles.put(next)
        return next
      }),
    )
  },
}
