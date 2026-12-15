import { describe, expect, it } from 'vitest'
import {
  ATTEMPT_WINDOW_MS,
  bootOutcome,
  isSpuriousWaiting,
  MAX_APPLY_ATTEMPTS,
  nextApplyAttempt,
  parseApplyAttempt,
  parseDeployedBuild,
} from './updateGuard'

const BUILD_A = '2026-12-15T09:00:00.000Z'
const BUILD_B = '2026-12-15T10:00:00.000Z'

describe('update loop guard (vite-plugin-pwa #282 / #524)', () => {
  it('allows the first attempts, then refuses on the same build within the window', () => {
    let record = null
    for (let attempt = 1; attempt <= MAX_APPLY_ATTEMPTS; attempt += 1) {
      const decision = nextApplyAttempt(record, BUILD_A, 1000 * attempt)
      expect(decision.allowed).toBe(true)
      record = decision.record
      expect(record.count).toBe(attempt)
    }
    expect(nextApplyAttempt(record, BUILD_A, 5000).allowed).toBe(false)
  })

  it('resets after the window or once a different build is running', () => {
    const stale = { fromBuild: BUILD_A, count: MAX_APPLY_ATTEMPTS, lastAt: 0 }
    expect(nextApplyAttempt(stale, BUILD_A, ATTEMPT_WINDOW_MS + 1)).toEqual({
      allowed: true,
      record: { fromBuild: BUILD_A, count: 1, lastAt: ATTEMPT_WINDOW_MS + 1 },
    })
    expect(nextApplyAttempt(stale, BUILD_B, 10).allowed).toBe(true)
  })

  it('classifies the boot after an attempt', () => {
    const attempt = { fromBuild: BUILD_A, count: 1, lastAt: 1000 }
    expect(bootOutcome(null, BUILD_A, 2000)).toBe('none')
    expect(bootOutcome(attempt, BUILD_B, 2000)).toBe('updated')
    expect(bootOutcome(attempt, BUILD_A, 2000)).toBe('pending')
    expect(bootOutcome(attempt, BUILD_A, 1000 + ATTEMPT_WINDOW_MS)).toBe('none')
  })

  it('flags a waiting worker for the already-running build as spurious', () => {
    const deployed = { version: '0.1.0', buildId: 'abc1234', builtAt: BUILD_A }
    expect(isSpuriousWaiting(deployed, BUILD_A)).toBe(true)
    expect(isSpuriousWaiting(deployed, BUILD_B)).toBe(false)
    expect(isSpuriousWaiting(null, BUILD_A)).toBeNull()
  })

  it('parses stored/deployed records defensively', () => {
    expect(parseApplyAttempt(null)).toBeNull()
    expect(parseApplyAttempt('nope')).toBeNull()
    expect(parseApplyAttempt('{"fromBuild":"x","count":"1","lastAt":1}')).toBeNull()
    expect(parseApplyAttempt('{"fromBuild":"x","count":1,"lastAt":1}')).toEqual({ fromBuild: 'x', count: 1, lastAt: 1 })
    expect(parseDeployedBuild({ version: '1', buildId: 'b', builtAt: 't', extra: true })).toEqual({
      version: '1',
      buildId: 'b',
      builtAt: 't',
    })
    expect(parseDeployedBuild({ version: 1 })).toBeNull()
  })
})
