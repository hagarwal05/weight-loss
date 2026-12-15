/**
 * Pure helpers for the iOS-hardened service-worker update flow (REPORT §17.4 #5, D4).
 *
 * Loop guard (vite-plugin-pwa #282): iOS Safari can re-install an identical worker over and over,
 * or keep the old worker in control after SKIP_WAITING (#524). Each "apply update" attempt is
 * recorded against the build that was running when it was made. If we come back up on the SAME
 * build too many times within a short window, we stop reloading and ask for a manual relaunch.
 */

export const MAX_APPLY_ATTEMPTS = 2
export const ATTEMPT_WINDOW_MS = 10 * 60 * 1000
export const APPLY_ATTEMPT_KEY = 'mirror:sw-apply-attempt:v1'

export interface ApplyAttempt {
  /** `__BUILD_TIME__` of the build that was running when the attempt was made. */
  fromBuild: string
  /** Attempts made from that build within the current window. */
  count: number
  /** Epoch ms of the latest attempt. */
  lastAt: number
}

export interface DeployedBuild {
  version: string
  buildId: string
  builtAt: string
}

export function parseApplyAttempt(raw: string | null): ApplyAttempt | null {
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (
      value &&
      typeof value === 'object' &&
      typeof (value as ApplyAttempt).fromBuild === 'string' &&
      typeof (value as ApplyAttempt).count === 'number' &&
      typeof (value as ApplyAttempt).lastAt === 'number'
    ) {
      return value as ApplyAttempt
    }
  } catch {
    // ignore corrupt values
  }
  return null
}

/** Decide whether another apply attempt is allowed, and the record to store if it is. */
export function nextApplyAttempt(
  previous: ApplyAttempt | null,
  currentBuild: string,
  now: number,
): { allowed: true; record: ApplyAttempt } | { allowed: false; record: ApplyAttempt } {
  const sameWindow =
    previous !== null && previous.fromBuild === currentBuild && now - previous.lastAt < ATTEMPT_WINDOW_MS
  const count = sameWindow ? previous.count : 0
  if (sameWindow && count >= MAX_APPLY_ATTEMPTS) {
    return { allowed: false, record: previous }
  }
  return { allowed: true, record: { fromBuild: currentBuild, count: count + 1, lastAt: now } }
}

/**
 * At boot: did a previous attempt succeed (we now run a different build), is one still pending
 * (same build, inside the window), or is there nothing to report?
 */
export function bootOutcome(
  previous: ApplyAttempt | null,
  currentBuild: string,
  now: number,
): 'updated' | 'pending' | 'none' {
  if (!previous) return 'none'
  if (previous.fromBuild !== currentBuild) return 'updated'
  return now - previous.lastAt < ATTEMPT_WINDOW_MS ? 'pending' : 'none'
}

/**
 * A waiting worker while the deployed build equals the running build is the iOS
 * "same worker re-installed" false positive: don't prompt and don't auto-apply.
 * Returns null when the deployed build is unknown (offline / probe failed).
 */
export function isSpuriousWaiting(deployed: DeployedBuild | null, runningBuiltAt: string): boolean | null {
  if (!deployed) return null
  return deployed.builtAt === runningBuiltAt
}

export function parseDeployedBuild(value: unknown): DeployedBuild | null {
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as DeployedBuild).version === 'string' &&
    typeof (value as DeployedBuild).buildId === 'string' &&
    typeof (value as DeployedBuild).builtAt === 'string'
  ) {
    const { version, buildId, builtAt } = value as DeployedBuild
    return { version, buildId, builtAt }
  }
  return null
}
