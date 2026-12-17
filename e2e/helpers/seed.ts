import type { Page } from '@playwright/test'

/**
 * Seed the app's IndexedDB through the page itself: load once so Dexie creates the real schema,
 * write rows with raw IndexedDB (object stores share Dexie's keyPaths), then reload. Independent of
 * the onboarding UI, so shell/screen specs start on the tabs. SHARED by every e2e spec.
 */
export interface SeedRows {
  profile?: Record<string, unknown>
  /** Extra rows per object store, e.g. { weights: [...], meals: [...] }. */
  rows?: Record<string, readonly Record<string, unknown>[]>
  /** Settings by key (stored as { userId: 'local', key, value }). */
  settings?: Record<string, unknown>
}

export async function seedApp(page: Page, seed: SeedRows = {}, path = './'): Promise<void> {
  await page.goto(path)
  await page.waitForFunction(async () => (await indexedDB.databases()).some((db) => db.name === 'mirror'))
  const now = Date.now()
  const profile = {
    userId: 'local', displayName: null, heightCm: 175, sex: null, birthYear: 1990, pal: 1.55,
    unitsPref: 'metric', ethnicityCutoffs: false, dayCutoffHour: 3, adultConfirmed: true,
    createdAt: now, updatedAt: now, ...seed.profile,
  }
  const settings = { onboardingDone: true, ...seed.settings }
  await page.evaluate(
    async ({ profile, settings, rows, now }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('mirror')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const stores = ['profiles', 'settings', ...Object.keys(rows)]
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite')
        tx.objectStore('profiles').put(profile)
        for (const [key, value] of Object.entries(settings)) tx.objectStore('settings').put({ userId: 'local', key, value, updatedAt: now })
        for (const [store, list] of Object.entries(rows)) for (const row of list) tx.objectStore(store).put(row)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { profile, settings, rows: seed.rows ?? {}, now },
  )
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).waitFor()
}
