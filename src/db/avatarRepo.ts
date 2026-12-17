import { normalizeAvatarConfig, type AvatarConfig } from '@/avatar/config'
import { withDb } from './status'
import { LOCAL_USER, type UserId } from './types'

export type AvatarPatch = { [K in keyof AvatarConfig]?: Partial<AvatarConfig[K]> }

export const avatarRepo = {
  /** Always a valid config: unknown palette ids or a missing row fall back to defaults, never throw. */
  get(userId: UserId = LOCAL_USER): Promise<AvatarConfig> {
    return withDb(async (db) => normalizeAvatarConfig((await db.avatar.get(userId))?.config))
  },

  /** Store a config (normalised first, so only valid values reach disk). */
  save(config: unknown, userId: UserId = LOCAL_USER): Promise<AvatarConfig> {
    const normalized = normalizeAvatarConfig(config)
    return withDb(async (db) => {
      await db.avatar.put({ userId, config: normalized, updatedAt: Date.now() })
      return normalized
    })
  },

  /** Merge a partial look/settings change over the stored config in one transaction. */
  patch(patch: AvatarPatch, userId: UserId = LOCAL_USER): Promise<AvatarConfig> {
    return withDb((db) =>
      db.transaction('rw', db.avatar, async () => {
        const current = normalizeAvatarConfig((await db.avatar.get(userId))?.config)
        const next = normalizeAvatarConfig({
          look: { ...current.look, ...patch.look },
          settings: { ...current.settings, ...patch.settings },
        })
        await db.avatar.put({ userId, config: next, updatedAt: Date.now() })
        return next
      }),
    )
  },
}
