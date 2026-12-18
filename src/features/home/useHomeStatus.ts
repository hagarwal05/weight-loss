import { useEffect, useState } from 'react'
import type { AppState } from '@/app/state/useAppState'
import { avatarRepo, goalRepo, retryOpenDb, useLiveState, weightRepo } from '@/db'

export type HomeStatus = 'loading' | 'ready' | 'error'

/** A cold iPhone can open IndexedDB slowly; past this the screen shows what it has instead of a blank hero. */
export const SLOW_LOAD_MS = 1500

/**
 * First paint must not flash the new-user state ("Welcome!", "Calibrating 0/7", a BMI-22 figure) at
 * someone with data. useAppState's live queries resolve independently and silently fall back to empty,
 * so a probe query reads the same tables once and Home counts as loaded when the two agree (and the
 * logged-days read has landed). Three exits so the hero can never stay blank:
 *  - agreement latches `ready` for good (a later log must not blank the hero while the probe catches up);
 *  - a probe that itself fails is an `error` (storage unreachable), shown calmly with a retry;
 *  - after SLOW_LOAD_MS it shows what it has (e.g. a stored row the probe counts but listAll skips).
 */
export function useHomeStatus(app: AppState, loggedDaysReady: boolean): { status: HomeStatus; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  // The querier swallows failures into its fallback (null), so "settled with null" means it failed.
  const probe = useLiveState(
    async () => ({
      weights: await weightRepo.count(),
      goalId: (await goalRepo.getActiveGoal())?.id ?? null,
      look: JSON.stringify((await avatarRepo.get()).look),
    }),
    [attempt],
    null,
  )
  const agrees =
    app.ready &&
    loggedDaysReady &&
    probe.data !== null &&
    probe.data.weights === app.weights.length &&
    probe.data.goalId === (app.goal?.id ?? null) &&
    probe.data.look === JSON.stringify(app.avatar.look)
  const [latched, setLatched] = useState(false)
  if (agrees && !latched) setLatched(true)

  // Keyed by attempt, so a retry starts its own grace period instead of inheriting an expired one.
  const [slowFor, setSlowFor] = useState(-1)
  useEffect(() => {
    if (latched) return
    const timer = setTimeout(() => setSlowFor(attempt), SLOW_LOAD_MS)
    return () => clearTimeout(timer)
  }, [latched, attempt])
  const slow = slowFor === attempt

  const retry = () => {
    // Reopen the connection (it may have been closed under us), then run the probe again.
    void retryOpenDb().catch(() => undefined).finally(() => setAttempt((count) => count + 1))
  }

  const failed = !probe.loading && probe.data === null
  const status: HomeStatus = latched ? 'ready' : failed ? 'error' : slow ? 'ready' : 'loading'
  return { status, retry }
}
