/**
 * Service-worker registration + iOS-hardened update flow (REPORT §17.4 #5 and D4).
 *
 * - vite-plugin-pwa `registerType: 'prompt'`: a new worker waits; we show "Update available — Reload".
 * - Update checks: once at launch, on visibilitychange → visible, and hourly. Foreground/hourly
 *   checks are throttled, and every check first probes `version.json` (cache: 'no-store'): only a
 *   different deployed build triggers `registration.update()`. Avoiding needless update() calls
 *   sidesteps Safari's "identical worker re-installed" loop (#282).
 * - On accept: SKIP_WAITING via updateServiceWorker(), reload on `controllerchange`, with a timeout
 *   fallback to location.reload() because controllerchange is unreliable on iOS in prompt mode
 *   (vite-plugin-pwa PR #937 is unmerged, so it lives here).
 * - Cold start: a worker already waiting at launch is applied automatically, but only while it is
 *   safe: the user hasn't touched the app yet, the version probe answered quickly, and the attempt
 *   could be recorded for the loop guard. Otherwise the normal prompt is shown instead.
 * - Loop guard (see ./updateGuard.ts): after repeated failed attempts on the same build we stop
 *   prompting and reloading and ask for a manual relaunch, once.
 *
 * User data never goes in the Cache API: precache = app shell only; AI origins are NetworkOnly.
 */
import { registerSW } from 'virtual:pwa-register'
import { createStore } from '@/lib/createStore'
import { silentNotifier, type PwaNotifier } from './notifier'
import { reloadPage } from './reload'
import {
  APPLY_ATTEMPT_KEY,
  bootOutcome,
  isSpuriousWaiting,
  nextApplyAttempt,
  parseApplyAttempt,
  parseDeployedBuild,
  type ApplyAttempt,
  type DeployedBuild,
} from './updateGuard'

export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000
export const MIN_CHECK_GAP_MS = 60 * 1000
export const RELOAD_FALLBACK_MS = 3000
/** Cold-start auto-apply only if the version probe answered within this budget. */
export const COLD_START_PROBE_BUDGET_MS = 1000
const PROBE_TIMEOUT_MS = 4000
const PROBE_FRESH_MS = 2 * 60 * 1000

export type CheckResult =
  | 'up-to-date'
  | 'update-ready'
  | 'installing'
  | 'newer-deployed'
  | 'stuck'
  | 'offline'
  | 'throttled'
  | 'unavailable'
  | 'error'

export type CheckSource = 'launch' | 'foreground' | 'interval' | 'manual'

export interface PwaState {
  status: 'idle' | 'registering' | 'registered' | 'unsupported' | 'dev' | 'error'
  scope: string | null
  controlled: boolean
  waiting: boolean
  installing: boolean
  applying: boolean
  stuck: boolean
  checking: boolean
  lastCheckAt: string | null
  lastCheckResult: CheckResult | null
  deployed: DeployedBuild | null
  spuriousWaitingIgnored: number
  error: string | null
}

export const pwaStore = createStore<PwaState>({
  status: 'idle',
  scope: null,
  controlled: typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller),
  waiting: false,
  installing: false,
  applying: false,
  stuck: false,
  checking: false,
  lastCheckAt: null,
  lastCheckResult: null,
  deployed: null,
  spuriousWaitingIgnored: 0,
  error: null,
})

type ApplyOutcome = 'applied' | 'nothing-waiting' | 'blocked' | 'unrecorded'

let notifier: PwaNotifier = silentNotifier
let registration: ServiceWorkerRegistration | undefined
let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined
let initialised = false
let reloading = false
let pendingNeedRefresh = false
let coldStartInProgress = false
let userInteracted = false
let stuckAnnounced = false
let lastCheckStartedAt = 0
let lastProbe: { at: number; build: DeployedBuild | null } | null = null
const promptedWorkers = new WeakSet<ServiceWorker>()

/** Read fresh each time (TS would otherwise narrow `navigator.onLine` across awaits). */
function isOffline(): boolean {
  return navigator.onLine === false
}

function log(...args: unknown[]): void {
  console.info('[mirror:pwa]', ...args)
}

// ---------------------------------------------------------------------------------------------
// Attempt record (localStorage: a tiny technical flag, never user data)

function readAttempt(): ApplyAttempt | null {
  try {
    return parseApplyAttempt(localStorage.getItem(APPLY_ATTEMPT_KEY))
  } catch {
    return null
  }
}

/** Returns true only if the record was stored (verified by reading it back). */
function writeAttempt(record: ApplyAttempt | null): boolean {
  try {
    if (record) {
      const raw = JSON.stringify(record)
      localStorage.setItem(APPLY_ATTEMPT_KEY, raw)
      return localStorage.getItem(APPLY_ATTEMPT_KEY) === raw
    }
    localStorage.removeItem(APPLY_ATTEMPT_KEY)
    return localStorage.getItem(APPLY_ATTEMPT_KEY) === null
  } catch {
    return false // quota exceeded / storage disabled
  }
}

/** True while the loop guard would refuse another attempt from the running build. */
function guardBlocks(): boolean {
  return !nextApplyAttempt(readAttempt(), __BUILD_TIME__, Date.now()).allowed
}

/** Enter the "relaunch to finish updating" state; the notice is shown once per launch. */
function markStuck(): void {
  pwaStore.set({ stuck: true, applying: false })
  if (stuckAnnounced) return
  stuckAnnounced = true
  log('update loop guard tripped; asking for a manual relaunch')
  notifier.updateStuck()
}

// ---------------------------------------------------------------------------------------------
// State

function refreshState(): void {
  pwaStore.set({
    controlled: Boolean(navigator.serviceWorker?.controller),
    waiting: Boolean(registration?.waiting),
    installing: Boolean(registration?.installing),
    scope: registration?.scope ?? pwaStore.get().scope,
  })
}

/**
 * Our own watcher, independent of workbox-window (which stops listening for `updatefound` after
 * the first "external" update): whenever a new worker reaches `installed` while the page is
 * controlled, it is waiting, so run the prompt logic (deduplicated per worker).
 */
function watchRegistration(reg: ServiceWorkerRegistration): void {
  const watchWorker = (worker: ServiceWorker | null) => {
    worker?.addEventListener('statechange', () => {
      refreshState()
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        if (pwaStore.get().lastCheckResult === 'installing') pwaStore.set({ lastCheckResult: 'update-ready' })
        void handleWaiting()
      }
    })
  }
  watchWorker(reg.installing)
  reg.addEventListener('updatefound', () => {
    watchWorker(reg.installing)
    refreshState()
  })
  navigator.serviceWorker.addEventListener('controllerchange', refreshState)
}

// ---------------------------------------------------------------------------------------------
// version.json probe

export async function probeDeployedBuild(): Promise<DeployedBuild | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}version.json?probe=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { accept: 'application/json' },
    })
    const build = response.ok ? parseDeployedBuild(await response.json()) : null
    lastProbe = { at: Date.now(), build }
    if (build) pwaStore.set({ deployed: build })
    return build
  } catch {
    lastProbe = { at: Date.now(), build: null }
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

async function freshDeployedBuild(): Promise<DeployedBuild | null> {
  if (lastProbe && lastProbe.build && Date.now() - lastProbe.at < PROBE_FRESH_MS) return lastProbe.build
  return probeDeployedBuild()
}

// ---------------------------------------------------------------------------------------------
// Applying an update

function reloadOnce(): void {
  if (reloading) return
  reloading = true
  reloadPage()
}

async function tryApply(origin: 'user' | 'cold-start'): Promise<ApplyOutcome> {
  const waiting = registration?.waiting
  if (!waiting) {
    refreshState()
    return 'nothing-waiting'
  }
  if (pwaStore.get().applying) return 'applied'

  const decision = nextApplyAttempt(readAttempt(), __BUILD_TIME__, Date.now())
  if (!decision.allowed) {
    markStuck()
    return 'blocked'
  }
  if (!writeAttempt(decision.record)) {
    // Without a stored attempt the loop guard can't count reloads, so an automatic apply could
    // reload forever (e.g. QuotaExceededError + a worker iOS never activates). Only a user tap
    // may trigger a reload then: one tap, at most one reload.
    if (origin === 'cold-start') {
      log('cold start: cannot record the update attempt (storage unavailable); prompting instead')
      return 'unrecorded'
    }
    log('cannot record the update attempt (storage unavailable); applying on user request anyway')
  }

  pwaStore.set({ applying: true, stuck: false })
  log(`applying update (${origin}), attempt ${decision.record.count}`)

  navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true })
  // controllerchange is unreliable on iOS Safari in prompt mode (vite-plugin-pwa PR #937).
  window.setTimeout(reloadOnce, RELOAD_FALLBACK_MS)

  try {
    await updateSW?.()
  } catch (error) {
    log('updateServiceWorker failed', error)
  }
  // Belt and braces: message the waiting worker directly as well (idempotent).
  waiting.postMessage({ type: 'SKIP_WAITING' })
  return 'applied'
}

/**
 * Activate the waiting worker and reload. Returns false if nothing was waiting, the loop guard
 * refused (the user is then asked to relaunch), or the attempt couldn't be recorded at cold start.
 */
export async function applyUpdate(origin: 'user' | 'cold-start'): Promise<boolean> {
  return (await tryApply(origin)) === 'applied'
}

// ---------------------------------------------------------------------------------------------
// Waiting-worker handling

async function handleWaiting(): Promise<void> {
  const reg = registration
  const waiting = reg?.waiting
  refreshState()
  if (!reg || !waiting || reloading || coldStartInProgress || pwaStore.get().applying) return
  // A worker the guard already gave up on must not be offered again: tapping Reload would be
  // refused, which is the iOS endless-prompt symptom the guard exists to stop.
  if (guardBlocks()) {
    markStuck()
    return
  }
  if (pwaStore.get().stuck) pwaStore.set({ stuck: false }) // guard window expired
  if (promptedWorkers.has(waiting)) return

  const spurious = isSpuriousWaiting(await freshDeployedBuild(), __BUILD_TIME__)
  if (spurious === true) {
    log('ignoring a waiting worker for the build that is already running (iOS #282)')
    pwaStore.set({ spuriousWaitingIgnored: pwaStore.get().spuriousWaitingIgnored + 1 })
    return
  }
  if (reg.waiting !== waiting) return // superseded while probing
  promptedWorkers.add(waiting)
  notifier.updateAvailable(() => {
    void applyUpdate('user')
  })
}

/**
 * A worker that is already waiting when the app launches is applied straight away, before the
 * user has started doing anything. Spurious "same build" workers (iOS #282) are left alone. If the
 * user has already touched the app, the probe was slow, or the attempt can't be recorded, the
 * normal prompt is shown instead so a reload never throws away input.
 */
async function handleColdStart(reg: ServiceWorkerRegistration): Promise<void> {
  if (!reg.waiting || !navigator.serviceWorker.controller) return
  coldStartInProgress = true
  let outcome: ApplyOutcome | 'prompt' = 'prompt'
  try {
    const startedAt = Date.now()
    const spurious = isSpuriousWaiting(await freshDeployedBuild(), __BUILD_TIME__)
    if (spurious === true) {
      log('cold start: waiting worker is the running build; leaving it alone (iOS #282)')
      pwaStore.set({ spuriousWaitingIgnored: pwaStore.get().spuriousWaitingIgnored + 1 })
      return
    }
    if (userInteracted) log('cold start: the user is already interacting; prompting instead')
    else if (Date.now() - startedAt > COLD_START_PROBE_BUDGET_MS) log('cold start: version probe was slow; prompting instead')
    else outcome = await tryApply('cold-start')
  } finally {
    coldStartInProgress = false
  }
  if (outcome === 'prompt' || outcome === 'unrecorded') void handleWaiting()
}

// ---------------------------------------------------------------------------------------------
// Update checks

/**
 * Probe version.json (no-store); call `registration.update()` only when a different build is
 * deployed or the probe failed. Needless update() calls are what trigger Safari's identical-worker
 * reinstall loop (#282). `force` (the Diagnostics button) always calls update(); any spurious
 * waiting worker that produces is then ignored by handleWaiting(). Foreground/hourly checks are
 * throttled to one per MIN_CHECK_GAP_MS; the single launch check doesn't count towards that.
 */
export async function checkForUpdate(options: { force?: boolean; source?: CheckSource } = {}): Promise<CheckResult> {
  const finish = (result: CheckResult): CheckResult => {
    pwaStore.set({ checking: false, lastCheckAt: new Date().toISOString(), lastCheckResult: result })
    return result
  }
  const reg = registration
  if (!reg) return finish('unavailable')
  if (reloading || pwaStore.get().applying) return 'throttled'
  const now = Date.now()
  const throttled = !options.force && options.source !== 'launch'
  if (throttled && now - lastCheckStartedAt < MIN_CHECK_GAP_MS) return 'throttled'
  if (options.source !== 'launch') lastCheckStartedAt = now
  if (isOffline()) return finish('offline')
  if (!options.force && reg.waiting && guardBlocks()) {
    markStuck()
    return finish('stuck')
  }

  pwaStore.set({ checking: true })
  try {
    const deployed = await probeDeployedBuild()
    const runningIsDeployed = deployed !== null && deployed.builtAt === __BUILD_TIME__
    if (runningIsDeployed && !options.force) {
      refreshState()
      return finish('up-to-date')
    }
    await reg.update()
    refreshState()
    if (reg.waiting) {
      void handleWaiting()
      if (guardBlocks()) return finish('stuck')
      return finish(runningIsDeployed ? 'up-to-date' : 'update-ready')
    }
    if (reg.installing) return finish('installing')
    return finish(deployed && !runningIsDeployed ? 'newer-deployed' : 'up-to-date')
  } catch (error) {
    log('update check failed', error)
    return finish(isOffline() ? 'offline' : 'error')
  }
}

// ---------------------------------------------------------------------------------------------
// Init

export function initPwa(uiNotifier: PwaNotifier = silentNotifier): void {
  if (initialised) return
  initialised = true
  notifier = uiNotifier

  const outcome = bootOutcome(readAttempt(), __BUILD_TIME__, Date.now())
  if (outcome === 'updated') {
    writeAttempt(null)
    notifier.updated(__BUILD_ID__)
  } else if (outcome === 'none') {
    writeAttempt(null)
  }

  if (import.meta.env.DEV) {
    pwaStore.set({ status: 'dev' })
    return
  }
  if (!('serviceWorker' in navigator)) {
    pwaStore.set({ status: 'unsupported' })
    return
  }

  // Once the user touches the app, a cold-start update must ask instead of reloading under them.
  const markInteracted = () => {
    userInteracted = true
  }
  window.addEventListener('pointerdown', markInteracted, { once: true, capture: true, passive: true })
  window.addEventListener('keydown', markInteracted, { once: true, capture: true })

  pwaStore.set({ status: 'registering' })
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      // Workbox fires this for a worker that was already waiting at launch *before* the
      // registration callback below; defer to it so cold start can auto-apply instead.
      if (!registration) {
        pendingNeedRefresh = true
        return
      }
      void handleWaiting()
    },
    onNeedReload() {
      reloadOnce()
    },
    onRegisteredSW(_swUrl, reg) {
      if (!reg) return
      registration = reg
      pwaStore.set({ status: 'registered', scope: reg.scope })
      watchRegistration(reg)
      refreshState()

      let coldStart: Promise<void> = Promise.resolve()
      if (reg.waiting && navigator.serviceWorker.controller) {
        pendingNeedRefresh = false
        coldStart = handleColdStart(reg)
      } else if (pendingNeedRefresh) {
        pendingNeedRefresh = false
        void handleWaiting()
      }
      // Our own launch check: the browser's navigation-time update check is unreliable for
      // iOS Home Screen apps (§17.4 #5). Probe-gated, so it can't trigger #282.
      void coldStart.then(() => checkForUpdate({ source: 'launch' }))

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void checkForUpdate({ source: 'foreground' })
      })
      window.setInterval(() => {
        if (document.visibilityState === 'visible') void checkForUpdate({ source: 'interval' })
      }, UPDATE_CHECK_INTERVAL_MS)
    },
    onRegisterError(error: unknown) {
      pwaStore.set({ status: 'error', error: error instanceof Error ? error.message : String(error) })
    },
  })
}
