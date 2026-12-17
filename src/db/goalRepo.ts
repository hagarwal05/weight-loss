import { assertDayKey } from './dayKey'
import { withDb } from './status'
import { assertFiniteAtLeast } from './validate'
import { LOCAL_USER, type DayKey, type Goal, type UserId } from './types'

export interface GoalInput {
  targetKg: number
  startKg: number
  startDate: DayKey
  targetDate?: DayKey | null
}

export const goalRepo = {
  /**
   * Make this the user's only active goal. The previous one is deactivated (kept as history) in the
   * same transaction, so a failure leaves the old goal active rather than none or two.
   */
  async setActiveGoal(input: GoalInput, userId: UserId = LOCAL_USER): Promise<Goal> {
    assertFiniteAtLeast(input.targetKg, 1, 'targetKg')
    assertFiniteAtLeast(input.startKg, 1, 'startKg')
    assertDayKey(input.startDate, 'startDate')
    if (input.targetDate != null) assertDayKey(input.targetDate, 'targetDate')
    return withDb((db) =>
      db.transaction('rw', db.goals, async () => {
        const now = Date.now()
        const previous = await db.goals.where('userId').equals(userId).filter((goal) => goal.active).primaryKeys()
        if (previous.length > 0) await db.goals.bulkUpdate(previous.map((key) => ({ key, changes: { active: false, updatedAt: now } })))
        const goal: Goal = {
          userId,
          targetKg: input.targetKg,
          targetDate: input.targetDate ?? null,
          startKg: input.startKg,
          startDate: input.startDate,
          active: true,
          createdAt: now,
          updatedAt: now,
        }
        const id = await db.goals.add(goal)
        return { ...goal, id }
      }),
    )
  },

  /** The active goal; if data ever holds several (bad import), the newest wins. */
  async getActiveGoal(userId: UserId = LOCAL_USER): Promise<Goal | undefined> {
    const goals = await withDb((db) => db.goals.where('userId').equals(userId).filter((goal) => goal.active).toArray())
    return goals.sort((a, b) => b.createdAt - a.createdAt || (b.id ?? 0) - (a.id ?? 0))[0]
  },

  /** Every goal ever set, newest first. */
  async history(userId: UserId = LOCAL_USER): Promise<Goal[]> {
    const goals = await withDb((db) => db.goals.where('userId').equals(userId).toArray())
    return goals.sort((a, b) => b.createdAt - a.createdAt || (b.id ?? 0) - (a.id ?? 0))
  },

  /** Drop the active goal without setting a new one. Returns how many were deactivated. */
  deactivate(userId: UserId = LOCAL_USER): Promise<number> {
    return withDb((db) =>
      db.goals
        .where('userId')
        .equals(userId)
        .filter((goal) => goal.active)
        .modify({ active: false, updatedAt: Date.now() }),
    )
  },
}
