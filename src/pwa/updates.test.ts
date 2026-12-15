import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { RegisterSWOptions } from 'vite-plugin-pwa/types'
import type { PwaNotifier } from './notifier'
import { APPLY_ATTEMPT_KEY, MAX_APPLY_ATTEMPTS } from './updateGuard'

/**
 * Unit tests for the update orchestration (src/pwa/updates.ts): registerSW is mocked and a fake
 * ServiceWorkerRegistration stands in for the browser. The module keeps per-launch state, so each
 * test re-imports a fresh copy (vi.resetModules) to simulate an app launch.
 */

const RUNNING = __BUILD_TIME__ // the build the test "app" is running (vite `define`)
const NEWER = '2999-01-01T00:00:00.000Z'

const register = vi.hoisted(() => ({ options: null as RegisterSWOptions | null, updateSW: vi.fn(async () => {}) }))
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: RegisterSWOptions) => {
    register.options = options
    return register.updateSW
  },
}))
const reload = vi.hoisted(() => ({ reloadPage: vi.fn() }))
vi.mock('./reload', () => reload)

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installed'
  scriptURL = 'http://localhost/weight-loss/sw.js'
  postMessage = vi.fn()
}

class FakeRegistration extends EventTarget {
  scope = 'http://localhost/weight-loss/'
  waiting: FakeWorker | null = null
  installing: FakeWorker | null = null
  active: FakeWorker | null = new FakeWorker()
  update = vi.fn(async () => {})
}

function fakeNotifier(): PwaNotifier & { [K in keyof PwaNotifier]: Mock } {
  return { updateAvailable: vi.fn(), updateStuck: vi.fn(), updated: vi.fn(), persistResult: vi.fn() }
}

let deployedBuiltAt = RUNNING
let fetchDelayMs = 0
const serviceWorkerContainer = Object.assign(new EventTarget(), { controller: {} as ServiceWorker | null })

async function launch(reg: FakeRegistration) {
  vi.resetModules()
  const mod = await import('./updates')
  const notifier = fakeNotifier()
  mod.initPwa(notifier)
  register.options!.onRegisteredSW!('/weight-loss/sw.js', reg as unknown as ServiceWorkerRegistration)
  await flush()
  return { mod, notifier }
}

/** Let pending promise chains (probe → apply → launch check) settle. */
async function flush(ms = 0) {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
  if (ms) await vi.advanceTimersByTimeAsync(ms)
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

function versionFetches(): number {
  return (globalThis.fetch as Mock).mock.calls.filter(([url]) => String(url).includes('version.json')).length
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.setSystemTime(new Date('2026-12-15T12:00:00.000Z'))
  localStorage.clear()
  deployedBuiltAt = RUNNING
  fetchDelayMs = 0
  vi.stubEnv('DEV', false) // initPwa() skips registration in dev; vitest runs with DEV=true
  register.options = null
  register.updateSW.mockClear()
  reload.reloadPage.mockClear()
  serviceWorkerContainer.controller = {} as ServiceWorker
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorkerContainer })
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (fetchDelayMs) await new Promise((resolve) => setTimeout(resolve, fetchDelayMs))
      return new Response(JSON.stringify({ version: '0.1.0', buildId: 'b', builtAt: deployedBuiltAt }), { status: 200 })
    }),
  )
  vi.spyOn(console, 'info').mockImplementation(() => {})
  return () => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

describe('cold start', () => {
  it('auto-applies a worker that was already waiting at launch', async () => {
    deployedBuiltAt = NEWER
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker()
    const { notifier } = await launch(reg)

    expect(register.updateSW).toHaveBeenCalledTimes(1)
    expect(reg.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(notifier.updateAvailable).not.toHaveBeenCalled()
    await flush(3000)
    expect(reload.reloadPage).toHaveBeenCalledTimes(1) // fallback reload
  })

  it('leaves a spurious "same build" waiting worker alone (iOS #282)', async () => {
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker()
    const { mod, notifier } = await launch(reg)

    expect(register.updateSW).not.toHaveBeenCalled()
    expect(notifier.updateAvailable).not.toHaveBeenCalled()
    expect(mod.pwaStore.get().spuriousWaitingIgnored).toBe(1)
  })

  it('prompts instead of auto-applying once the user has interacted', async () => {
    deployedBuiltAt = NEWER
    fetchDelayMs = 300
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker()
    vi.resetModules()
    const mod = await import('./updates')
    const notifier = fakeNotifier()
    mod.initPwa(notifier)
    register.options!.onRegisteredSW!('/weight-loss/sw.js', reg as unknown as ServiceWorkerRegistration)
    window.dispatchEvent(new Event('pointerdown')) // tap during the version probe
    await flush(400)

    expect(register.updateSW).not.toHaveBeenCalled()
    expect(notifier.updateAvailable).toHaveBeenCalledTimes(1)
  })

  it('prompts instead of auto-applying when the version probe is slow', async () => {
    deployedBuiltAt = NEWER
    fetchDelayMs = 1500
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker()
    const { notifier } = await launch(reg)
    await flush(1600)

    expect(register.updateSW).not.toHaveBeenCalled()
    expect(notifier.updateAvailable).toHaveBeenCalledTimes(1)
  })

  it('never auto-reloads when the attempt cannot be recorded (no reload loop without storage)', async () => {
    deployedBuiltAt = NEWER
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker()
    const { notifier } = await launch(reg)
    await flush(5000)

    expect(register.updateSW).not.toHaveBeenCalled()
    expect(reload.reloadPage).not.toHaveBeenCalled()
    expect(notifier.updateAvailable).toHaveBeenCalledTimes(1)

    // A user tap may still try once.
    notifier.updateAvailable.mock.calls[0]![0]()
    await flush(3000)
    expect(register.updateSW).toHaveBeenCalledTimes(1)
    expect(reload.reloadPage).toHaveBeenCalledTimes(1)
  })
})

describe('loop guard', () => {
  function trippedGuard() {
    localStorage.setItem(
      APPLY_ATTEMPT_KEY,
      JSON.stringify({ fromBuild: RUNNING, count: MAX_APPLY_ATTEMPTS, lastAt: Date.now() - 1000 }),
    )
  }

  it('shows the relaunch notice once and never re-prompts for the stuck worker', async () => {
    deployedBuiltAt = NEWER
    trippedGuard()
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker()
    const { mod, notifier } = await launch(reg)

    expect(mod.pwaStore.get().stuck).toBe(true)
    expect(notifier.updateStuck).toHaveBeenCalledTimes(1)
    expect(notifier.updateAvailable).not.toHaveBeenCalled()
    expect(register.updateSW).not.toHaveBeenCalled()

    // Coming back to the foreground later must not bring "Update available" back.
    vi.advanceTimersByTime(2 * 60 * 1000)
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    register.options!.onNeedRefresh!()
    await flush()
    expect(notifier.updateAvailable).not.toHaveBeenCalled()
    expect(notifier.updateStuck).toHaveBeenCalledTimes(1)
    expect(reload.reloadPage).not.toHaveBeenCalled()
  })

  it('refuses a user apply when the guard has tripped', async () => {
    const reg = new FakeRegistration()
    const { mod, notifier } = await launch(reg)
    trippedGuard()
    reg.waiting = new FakeWorker()

    expect(await mod.applyUpdate('user')).toBe(false)
    expect(notifier.updateStuck).toHaveBeenCalledTimes(1)
    expect(register.updateSW).not.toHaveBeenCalled()
  })

  it('reports a successful update on the next launch and clears the attempt', async () => {
    localStorage.setItem(APPLY_ATTEMPT_KEY, JSON.stringify({ fromBuild: 'older-build', count: 1, lastAt: Date.now() }))
    const { notifier } = await launch(new FakeRegistration())
    expect(notifier.updated).toHaveBeenCalledWith(__BUILD_ID__)
    expect(localStorage.getItem(APPLY_ATTEMPT_KEY)).toBeNull()
  })
})

describe('update checks', () => {
  it('checks once at launch (probe-gated: no update() when the running build is deployed)', async () => {
    const reg = new FakeRegistration()
    const { mod } = await launch(reg)

    expect(versionFetches()).toBe(1)
    expect(reg.update).not.toHaveBeenCalled()
    expect(mod.pwaStore.get().lastCheckResult).toBe('up-to-date')
    expect(mod.pwaStore.get().deployed?.builtAt).toBe(RUNNING)
  })

  it('calls update() and prompts when a newer build is deployed', async () => {
    const reg = new FakeRegistration()
    const { mod, notifier } = await launch(reg)
    deployedBuiltAt = NEWER
    const next = new FakeWorker()
    reg.update.mockImplementation(async () => {
      reg.waiting = next // the same new worker stays waiting across checks
    })

    expect(await mod.checkForUpdate({ force: true })).toBe('update-ready')
    await flush()
    expect(notifier.updateAvailable).toHaveBeenCalledTimes(1)

    // The same worker is not prompted twice.
    await mod.checkForUpdate({ force: true })
    await flush()
    expect(notifier.updateAvailable).toHaveBeenCalledTimes(1)
  })

  it('throttles foreground checks but not the forced (Diagnostics) check', async () => {
    const { mod } = await launch(new FakeRegistration())
    expect(await mod.checkForUpdate({ source: 'foreground' })).toBe('up-to-date')
    expect(await mod.checkForUpdate({ source: 'foreground' })).toBe('throttled')
    expect(await mod.checkForUpdate({ force: true })).toBe('up-to-date')
    vi.advanceTimersByTime(mod.MIN_CHECK_GAP_MS + 1)
    expect(await mod.checkForUpdate({ source: 'foreground' })).toBe('up-to-date')
  })
})
