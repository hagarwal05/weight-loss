import { guard } from './errors'
import { openDb } from './status'
import { getDb, type MirrorDB } from './schema'

/**
 * "Delete all my data": empties EVERY table, secrets (the wrapped AI key) included, in one
 * transaction so a failure leaves everything as it was. The schema stays, so the app keeps working
 * and can run onboarding again. Callers also clear localStorage flags they own.
 */
export async function wipeAllData(db: MirrorDB = getDb()): Promise<void> {
  await openDb(db)
  await guard(() =>
    db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) await table.clear()
    }),
  )
}
