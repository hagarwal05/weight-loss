import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blobBytes, blobText, freshDb, installJsdomBlobPolyfill, makeThumb } from '@/test/db'
import { avatarRepo } from './avatarRepo'
import { backupFilename, exportBackup, importBackup, purgeStaleRestoreDbs, SCRATCH_DB_PREFIX, shareOrDownload, type ImportResult } from './backup'
import { foodRepo } from './foodRepo'
import { goalRepo } from './goalRepo'
import { mealRepo } from './mealRepo'
import { profileRepo } from './profileRepo'
import { savedMealRepo } from './savedMealRepo'
import { setDb, type MirrorDB } from './schema'
import { createSecretsStore } from './secretsStore'
import { getSetting, setSetting } from './settingsRepo'
import { weightRepo } from './weightRepo'

installJsdomBlobPolyfill()

const item = (name: string, kcal: number) => ({ name, grams: 100, kcal, protein: 1, carbs: 2, fat: 3 })
const mk = (text: string) => new Blob([text], { type: 'application/json' })

let source: MirrorDB
let target: MirrorDB
beforeEach(() => {
  source = freshDb()
  target = freshDb()
  setDb(source)
})
afterEach(() => {
  setDb(null)
  source.close()
  target.close()
})

/** Rows written through the repos against whichever database is the app singleton right now. */
async function populate(): Promise<void> {
  await profileRepo.save({ heightCm: 171.5, sex: 'female', birthYear: 1990, displayName: 'Ana' })
  for (const [date, kg] of [
    ['2025-12-30', 83.2],
    ['2025-12-31', 83],
    ['2026-01-01', 82.6],
    ['2026-02-28', 81.1],
  ] as const) {
    await weightRepo.upsert({ date, kg, tz: 'America/New_York', note: date === '2026-01-01' ? 'new year' : null })
  }
  await goalRepo.setActiveGoal({ targetKg: 70, startKg: 83.2, startDate: '2025-12-30', targetDate: '2026-09-01' })
  await goalRepo.setActiveGoal({ targetKg: 72, startKg: 83.2, startDate: '2025-12-30' })
  const rice = await foodRepo.create({ name: 'Rice', per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 }, favorite: true, barcode: '42' })
  await foodRepo.touchUsed(rice.id!, undefined, 1234)
  await savedMealRepo.create({ name: 'Usual', items: [item('Oats', 150), item('Milk', 90)] })
  await mealRepo.add({ date: '2026-01-01', slot: 'breakfast', items: [item('Oats', 150)] })
  await mealRepo.add({
    date: '2026-01-01',
    slot: 'dinner',
    items: [{ ...item('Pasta', 420), estimate: { provider: 'gemini', model: 'm', confidence: 'low', kcalLow: 300, kcalHigh: 500, gramsLow: 200, gramsHigh: 300 } }],
    thumb: makeThumb([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 0xff, 0xd9]),
  })
  await avatarRepo.save({ look: { skinTone: 'tan', hairStyle: 'long' }, settings: { expressionMode: 'gentle', showBmi: false } })
  await setSetting('theme', 'dark')
  await setSetting('aiConfig', { provider: 'groq', model: 'qwen/qwen3.8-27b' })
}

async function snapshot(db: MirrorDB, skip: string[] = ['secrets']): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {}
  for (const table of db.tables) {
    if (skip.includes(table.name)) continue
    const rows = await table.toArray()
    out[table.name] = await Promise.all(rows.map(async (row) => ((row as { thumb?: Blob }).thumb ? { ...row, thumb: await blobBytes((row as { thumb: Blob }).thumb) } : row)))
  }
  return out
}

const failureCode = (result: ImportResult) => (result.ok ? 'ok' : result.code)

describe('backupFilename', () => {
  it('is mirror-backup-YYYY-MM-DD.json in the local calendar', () => {
    expect(backupFilename(new Date(2026, 2, 5, 12, 0))).toBe('mirror-backup-2026-03-05.json')
    expect(backupFilename(new Date(2026, 11, 31, 23, 59))).toBe('mirror-backup-2026-12-31.json')
    expect(backupFilename(new Date(2026, 0, 1, 0, 1))).toBe('mirror-backup-2026-01-01.json')
  })

  it('defaults to today', () => {
    expect(backupFilename()).toMatch(/^mirror-backup-\d{4}-\d{2}-\d{2}\.json$/)
  })
})

describe('exportBackup', () => {
  it('is a dexie-format JSON file for database "mirror" at the current schema version', async () => {
    await populate()
    const blob = await exportBackup()
    expect(blob.type).toBe('application/json')
    const file = JSON.parse(await blobText(blob))
    expect(file).toMatchObject({ formatName: 'dexie', data: { databaseName: 'mirror', databaseVersion: 1 } })
    const names = file.data.tables.map((t: { name: string }) => t.name)
    expect(names).toEqual(['profiles', 'weights', 'goals', 'foods', 'savedMeals', 'meals', 'avatar', 'settings'])
    const counts = Object.fromEntries(file.data.tables.map((t: { name: string; rowCount: number }) => [t.name, t.rowCount]))
    expect(counts).toMatchObject({ profiles: 1, weights: 4, goals: 2, foods: 1, savedMeals: 1, meals: 2, avatar: 1 })
  })

  it('EXCLUDES the secrets table: no table entry, no data and no secret value in the file', async () => {
    await populate()
    const secrets = createSecretsStore(source)
    await secrets.set('ai-key-wrap', { iv: new Uint8Array([1, 2, 3]), wrapped: new Uint8Array([4, 5, 6]).buffer })
    await secrets.set('ai-key-cipher:gemini', 'SUPER-SECRET-API-KEY-VALUE')
    const text = await blobText(await exportBackup())
    expect(text).not.toContain('SUPER-SECRET-API-KEY-VALUE')
    expect(text).not.toContain('ai-key-wrap')
    expect(text).not.toContain('ai-key-cipher')
    expect(text).not.toContain('"secrets"')
    expect(JSON.parse(text).data.data.map((t: { tableName: string }) => t.tableName)).not.toContain('secrets')
  })

  it('exports an empty database as a valid file', async () => {
    const blob = await exportBackup()
    const file = JSON.parse(await blobText(blob))
    expect(file.data.tables.every((t: { rowCount: number }) => t.rowCount === 0)).toBe(true)
  })

  it('inlines meal thumbnails so they can come back as Blobs', async () => {
    await populate()
    const file = JSON.parse(await blobText(await exportBackup()))
    const meals = file.data.data.find((t: { tableName: string }) => t.tableName === 'meals').rows
    // dexie-export-import encodes a Blob as { type, data: base64 } so it can be rebuilt on import.
    const thumbs = meals.map((m: { thumb: unknown }) => m.thumb).filter((t: unknown) => t !== null)
    expect(thumbs).toContainEqual({ type: 'image/jpeg', data: expect.stringMatching(/^[A-Za-z0-9+/]+=*$/) })
  })
})

describe('importBackup: round trip', () => {
  it('restores every table exactly, ids and Blob thumbnails included', async () => {
    await populate()
    const before = await snapshot(source)
    const blob = await exportBackup()

    setDb(target)
    const result = await importBackup(blob, target)
    expect(result).toMatchObject({ ok: true, fileVersion: 1 })
    if (!result.ok) throw new Error('unreachable')
    expect(result.counts).toMatchObject({ profiles: 1, weights: 4, goals: 2, foods: 1, savedMeals: 1, meals: 2, avatar: 1 })
    expect(result.total).toBe(Object.values(result.counts).reduce((a, b) => a + b, 0))
    expect(Object.keys(result.counts)).not.toContain('secrets')

    const after = await snapshot(target)
    // Import stamps lastBackupAt / resets the counter, so compare settings separately.
    const { settings: beforeSettings, ...beforeRest } = before
    const { settings: afterSettings, ...afterRest } = after
    expect(afterRest).toEqual(beforeRest)
    const userSettings = (rows: unknown[]) => (rows as { key: string; value: unknown }[]).filter((r) => !['lastBackupAt', 'entriesSinceBackup'].includes(r.key))
    expect(userSettings(afterSettings!)).toEqual(userSettings(beforeSettings!))
  })

  it('keeps the meal thumbnail a real Blob with identical bytes and type', async () => {
    await populate()
    const blob = await exportBackup()
    setDb(target)
    await importBackup(blob, target)
    const [dinner] = (await mealRepo.forDay('2026-01-01')).filter((m) => m.slot === 'dinner')
    expect(dinner?.thumb).toBeInstanceOf(Blob)
    expect(dinner?.thumb?.type).toBe('image/jpeg')
    expect(await blobBytes(dinner!.thumb!)).toEqual([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 0xff, 0xd9])
    const [breakfast] = (await mealRepo.forDay('2026-01-01')).filter((m) => m.slot === 'breakfast')
    expect(breakfast?.thumb).toBeNull()
  })

  it('restores weights, meals, avatar and settings through the normal repos', async () => {
    await populate()
    const blob = await exportBackup()
    setDb(target)
    await importBackup(blob, target)
    expect((await weightRepo.listAll()).map((w) => [w.date, w.kg])).toEqual([
      ['2025-12-30', 83.2],
      ['2025-12-31', 83],
      ['2026-01-01', 82.6],
      ['2026-02-28', 81.1],
    ])
    expect((await weightRepo.range('2025-12-31', '2026-01-01')).map((w) => w.date)).toEqual(['2025-12-31', '2026-01-01'])
    expect((await goalRepo.getActiveGoal())?.targetKg).toBe(72)
    expect((await goalRepo.history()).map((g) => g.active)).toEqual([true, false])
    expect((await foodRepo.search('ric'))[0]?.name).toBe('Rice')
    expect((await foodRepo.findByBarcode('42'))?.name).toBe('Rice')
    expect((await foodRepo.recents()).map((f) => f.name)).toEqual(['Rice'])
    expect((await avatarRepo.get()).look.skinTone).toBe('tan')
    expect((await avatarRepo.get()).settings).toMatchObject({ expressionMode: 'gentle', showBmi: false })
    expect(await getSetting('theme', '')).toBe('dark')
    expect(await getSetting('aiConfig', {})).toEqual({ provider: 'groq', model: 'qwen/qwen3.8-27b' })
    expect((await profileRepo.get())?.displayName).toBe('Ana')
  })

  it('auto-increment keeps counting above the restored ids (no id reuse)', async () => {
    await populate()
    const blob = await exportBackup()
    setDb(target)
    await importBackup(blob, target)
    const maxId = Math.max(...(await target.meals.toArray()).map((m) => m.id!))
    const next = await mealRepo.add({ date: '2026-03-01', slot: 'snack', items: [item('Nut', 1)] })
    expect(next.id).toBeGreaterThan(maxId)
  })

  it('accepts a File (what a file input hands over)', async () => {
    await populate()
    const blob = await exportBackup()
    const file = new File([blob], 'mirror-backup-2026-03-01.json', { type: 'application/json' })
    setDb(target)
    expect((await importBackup(file, target)).ok).toBe(true)
    expect(await weightRepo.count()).toBe(4)
  })

  it('round-trips a large diary across the importer chunk boundary', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({
      userId: 'local',
      date: `2024-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
      slot: 'lunch' as const,
      items: [item(`Food number ${i} with a reasonably long descriptive name`, i)],
      thumb: null,
      createdAt: i,
      updatedAt: i,
    }))
    await source.meals.bulkAdd(rows)
    const blob = await exportBackup()
    expect(blob.size).toBeGreaterThan(300_000)
    setDb(target)
    const result = await importBackup(blob, target)
    expect(result).toMatchObject({ ok: true })
    expect(await target.meals.count()).toBe(1500)
    expect((await target.meals.get(1500))?.items[0]?.kcal).toBe(1499)
  })

  it('leaves no scratch database behind', async () => {
    await populate()
    const blob = await exportBackup()
    setDb(target)
    await importBackup(blob, target)
    const factory = target._options.indexedDB as IDBFactory
    const names = (await factory.databases()).map((d) => d.name)
    expect(names).toEqual(['mirror'])
  })

  it('purgeStaleRestoreDbs is safe when nothing is left over', async () => {
    await expect(purgeStaleRestoreDbs()).resolves.toBeTypeOf('number')
    expect(SCRATCH_DB_PREFIX.startsWith('mirror')).toBe(true)
  })
})

describe('importBackup: REPLACE semantics (no merge)', () => {
  it('discards what was on the device instead of merging, so unrelated meals are never overwritten', async () => {
    await populate()
    const blob = await exportBackup()

    setDb(target)
    // Different data under colliding auto-increment ids (meal id 1 exists in both databases).
    const mine = await mealRepo.add({ date: '2026-05-05', slot: 'lunch', items: [item('Only on this device', 777)] })
    expect(mine.id).toBe(1)
    await weightRepo.upsert({ date: '2026-05-05', kg: 99 })
    await goalRepo.setActiveGoal({ targetKg: 50, startKg: 99, startDate: '2026-05-05' })
    await profileRepo.save({ heightCm: 150, displayName: 'Local only' })

    expect(await importBackup(blob, target)).toMatchObject({ ok: true })
    expect(await mealRepo.forDay('2026-05-05')).toEqual([])
    expect((await mealRepo.forDay('2026-01-01')).map((m) => m.items[0]?.name)).toEqual(['Oats', 'Pasta'])
    expect(await mealRepo.count()).toBe(2)
    expect(await weightRepo.getByDay('2026-05-05')).toBeUndefined()
    expect((await goalRepo.history()).map((g) => g.targetKg).sort()).toEqual([70, 72])
    expect((await profileRepo.get())?.displayName).toBe('Ana')
  })

  it('restoring an empty backup empties the data tables', async () => {
    const empty = await exportBackup()
    setDb(target)
    await populate()
    expect(await importBackup(empty, target)).toMatchObject({ ok: true, total: 0 })
    expect(await weightRepo.count()).toBe(0)
    expect(await mealRepo.count()).toBe(0)
    expect(await profileRepo.get()).toBeUndefined()
  })

  it("replaces every user's rows, not just the local user's", async () => {
    await weightRepo.upsert({ date: '2026-03-01', kg: 60 }, 'u2')
    const blob = await exportBackup()
    setDb(target)
    await weightRepo.upsert({ date: '2026-03-02', kg: 70 }, 'u3')
    await importBackup(blob, target)
    expect(await weightRepo.count('u2')).toBe(1)
    expect(await weightRepo.count('u3')).toBe(0)
  })

  it('restarts the backup nudge: lastBackupAt is now and the new-entries counter is zero', async () => {
    await populate()
    const blob = await exportBackup()
    setDb(target)
    const before = Date.now()
    await importBackup(blob, target)
    expect(await getSetting('lastBackupAt', 0)).toBeGreaterThanOrEqual(before)
    expect(await getSetting('entriesSinceBackup', -1)).toBe(0)
  })
})

describe('importBackup: secrets are never read from the file and survive a restore', () => {
  it('keeps the AI key that is on the device and ignores any secrets table smuggled into the file', async () => {
    await populate()
    const text = await blobText(await exportBackup())
    // A hostile or hand-edited file that carries a secrets table with a different key.
    const file = JSON.parse(text)
    file.data.tables.push({ name: 'secrets', schema: 'id', rowCount: 1 })
    file.data.data.push({ tableName: 'secrets', inbound: true, rows: [{ id: 'ai-key-wrap', userId: 'local', value: 'ATTACKER', updatedAt: 1 }] })

    setDb(target)
    const secrets = createSecretsStore(target)
    await secrets.set('ai-key-wrap', 'DEVICE-WRAPPED-KEY')
    await secrets.set('ai-key-cipher:gemini', new Uint8Array([7, 7, 7]).buffer)

    const result = await importBackup(mk(JSON.stringify(file)), target)
    expect(result.ok).toBe(true)
    expect(await secrets.get('ai-key-wrap')).toBe('DEVICE-WRAPPED-KEY')
    expect([...new Uint8Array((await secrets.get('ai-key-cipher:gemini')) as ArrayBuffer)]).toEqual([7, 7, 7])
    expect(await target.secrets.count()).toBe(2)
    expect(result.ok && 'secrets' in result.counts).toBe(false)
  })

  it('keeps the device secrets after a normal round trip and never adds the source device ones', async () => {
    await populate()
    await createSecretsStore(source).set('ai-key-wrap', 'SOURCE-KEY')
    const blob = await exportBackup()
    setDb(target)
    const secrets = createSecretsStore(target)
    await secrets.set('ai-key-wrap', 'TARGET-KEY')
    await importBackup(blob, target)
    expect(await secrets.get('ai-key-wrap')).toBe('TARGET-KEY')
    expect(await target.secrets.count()).toBe(1)
  })

  it('restoring onto a device with no key leaves the secrets table empty', async () => {
    await populate()
    await createSecretsStore(source).set('ai-key-wrap', 'SOURCE-KEY')
    const blob = await exportBackup()
    setDb(target)
    await importBackup(blob, target)
    expect(await target.secrets.count()).toBe(0)
  })
})

describe('importBackup: bad files fail cleanly and never touch existing data', () => {
  let goodText: string
  let before: Record<string, unknown[]>
  let secretsBefore: unknown

  beforeEach(async () => {
    await populate()
    goodText = await blobText(await exportBackup())
    setDb(target)
    await weightRepo.upsert({ date: '2026-06-01', kg: 77 })
    await mealRepo.add({ date: '2026-06-01', slot: 'lunch', items: [item('Keep me', 500)], thumb: makeThumb() })
    await setSetting('theme', 'light')
    await createSecretsStore(target).set('ai-key-wrap', 'KEEP-THIS-KEY')
    before = await snapshot(target)
    secretsBefore = await target.secrets.toArray()
  })

  async function expectRejected(file: Blob, code: string, message?: RegExp) {
    const result = await importBackup(file, target)
    expect(result.ok).toBe(false)
    expect(failureCode(result)).toBe(code)
    if (!result.ok) {
      expect(result.message.length).toBeGreaterThan(10)
      expect(result.message).not.toMatch(/undefined|\[object|SyntaxError|at \w+ \(/)
      if (message) expect(result.message).toMatch(message)
    }
    expect(await snapshot(target)).toEqual(before)
    expect(await target.secrets.toArray()).toEqual(secretsBefore)
    expect(await (target._options.indexedDB as IDBFactory).databases().then((all) => all.map((d) => d.name))).toEqual(['mirror'])
  }

  it('empty file', () => expectRejected(mk(''), 'empty', /empty/i))
  it('plain text', () => expectRejected(mk('hello, this is not json'), 'not-a-backup', /isn't a Mirror backup/))
  it('binary garbage', () => expectRejected(new Blob([new Uint8Array([0xff, 0xfe, 0x00, 0x80, 0x81, 0xc3, 0x28])]), 'not-a-backup'))
  it('JSON that is not an object', async () => {
    await expectRejected(mk('[]'), 'not-a-backup')
    await expectRejected(mk('null'), 'not-a-backup')
    await expectRejected(mk('42'), 'not-a-backup')
    await expectRejected(mk('"mirror"'), 'not-a-backup')
  })
  it('JSON from some other app', () => expectRejected(mk('{"weights":[{"kg":80}]}'), 'not-a-backup'))
  it('a dexie file with the wrong format name', () => expectRejected(mk(goodText.replace('"formatName":"dexie"', '"formatName":"other"')), 'not-a-backup'))

  it('a backup from a DIFFERENT database name', () =>
    expectRejected(mk(goodText.replace('"databaseName":"mirror"', '"databaseName":"some-other-app"')), 'wrong-database', /different app/))

  it('a backup written by a NEWER schema version', async () => {
    await expectRejected(mk(goodText.replace('"databaseVersion":1', '"databaseVersion":2')), 'newer-version', /newer version/)
    await expectRejected(mk(goodText.replace('"databaseVersion":1', '"databaseVersion":99')), 'newer-version')
  })

  it('a nonsense schema version', async () => {
    await expectRejected(mk(goodText.replace('"databaseVersion":1', '"databaseVersion":0')), 'not-a-backup')
    await expectRejected(mk(goodText.replace('"databaseVersion":1', '"databaseVersion":"1"')), 'not-a-backup')
    await expectRejected(mk(goodText.replace('"databaseVersion":1', '"databaseVersion":1.5')), 'newer-version')
  })

  it('truncated at several points: inside the header, inside the rows, and just before the closing brackets', async () => {
    // A cut before databaseName/databaseVersion are complete can't be told apart from "some other JSON
    // file", so it is reported as not-a-backup; either way nothing is imported.
    await expectRejected(mk(goodText.slice(0, 60)), 'not-a-backup')
    for (const cut of [300, Math.floor(goodText.length / 3), Math.floor(goodText.length * 0.8), goodText.length - 3, goodText.length - 1]) {
      await expectRejected(mk(goodText.slice(0, cut)), 'truncated', /incomplete|cut off/i)
    }
  })

  it('a file whose header promises more rows than the data holds', () =>
    expectRejected(mk(goodText.replace(/("name":"weights","schema":"[^"]+","rowCount":)4/, '$19')), 'truncated'))

  it('a table that is not in this schema', async () => {
    const file = JSON.parse(goodText)
    file.data.tables.push({ name: 'mystery', schema: 'id', rowCount: 0 })
    file.data.data.push({ tableName: 'mystery', inbound: true, rows: [] })
    await expectRejected(mk(JSON.stringify(file)), 'corrupt')
  })

  it('a same-version file that is missing a table (restoring it would silently empty that table)', async () => {
    const file = JSON.parse(goodText)
    file.data.tables = file.data.tables.filter((t: { name: string }) => t.name !== 'foods')
    file.data.data = file.data.data.filter((t: { tableName: string }) => t.tableName !== 'foods')
    await expectRejected(mk(JSON.stringify(file)), 'corrupt')
  })

  it('rows without a userId (they would be invisible to every query)', async () => {
    const file = JSON.parse(goodText)
    delete file.data.data.find((t: { tableName: string }) => t.tableName === 'weights').rows[0].userId
    await expectRejected(mk(JSON.stringify(file)), 'corrupt')
  })

  it('a rejected file is rejected again identically (no state left behind)', async () => {
    await expectRejected(mk('{"formatName":"dexie"'), 'not-a-backup')
    await expectRejected(mk('{"formatName":"dexie"'), 'not-a-backup')
  })

  it('the good file still imports afterwards, proving the failures left the database usable', async () => {
    await expectRejected(mk(goodText.slice(0, 500)), 'truncated')
    expect(await importBackup(mk(goodText), target)).toMatchObject({ ok: true })
    expect(await weightRepo.getByDay('2026-06-01')).toBeUndefined()
    expect(await weightRepo.count()).toBe(4)
    expect(await target.secrets.toArray()).toEqual(secretsBefore)
  })

  it('a failure while writing the real tables rolls everything back', async () => {
    const proto = Object.getPrototypeOf(target.meals) as { bulkAdd(this: { name: string }, ...args: unknown[]): Promise<unknown> }
    const real = proto.bulkAdd
    vi.spyOn(proto, 'bulkAdd').mockImplementation(function (this: { name: string }, ...args: unknown[]) {
      return this.name === 'meals' ? Promise.reject(new Error('disk full somewhere')) : real.apply(this, args)
    })
    const result = await importBackup(mk(goodText), target)
    vi.restoreAllMocks()
    expect(result).toMatchObject({ ok: false, code: 'storage' })
    expect(await snapshot(target)).toEqual(before)
    expect(await target.secrets.toArray()).toEqual(secretsBefore)
  })

  it('maps a quota failure while writing to a friendly storage error', async () => {
    const proto = Object.getPrototypeOf(target.weights) as { bulkAdd(this: { name: string }, ...args: unknown[]): Promise<unknown> }
    const real = proto.bulkAdd
    vi.spyOn(proto, 'bulkAdd').mockImplementation(function (this: { name: string }, ...args: unknown[]) {
      return this.name === 'weights' ? Promise.reject(Object.assign(new Error('x'), { name: 'QuotaExceededError' })) : real.apply(this, args)
    })
    const result = await importBackup(mk(goodText), target)
    vi.restoreAllMocks()
    expect(result).toMatchObject({ ok: false, code: 'storage' })
    expect(!result.ok && result.message).toMatch(/storage/i)
    expect(await snapshot(target)).toEqual(before)
  })
})

describe('shareOrDownload', () => {
  const blob = () => new Blob(['{"x":1}'], { type: 'application/json' })

  function fakeDoc() {
    const link = { href: '', download: '', rel: '', style: { display: '' }, click: vi.fn(), remove: vi.fn() }
    return {
      link,
      doc: { createElement: vi.fn(() => link), body: { appendChild: vi.fn() } } as unknown as Document,
    }
  }
  const fakeUrl = () => ({ createObjectURL: vi.fn(() => 'blob:fake'), revokeObjectURL: vi.fn() })

  it('uses the share sheet when the browser can share files, passing a File with the right name and type', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    const canShare = vi.fn().mockReturnValue(true)
    const result = await shareOrDownload(blob(), 'mirror-backup-2026-03-05.json', { nav: { canShare, share } })
    expect(result).toEqual({ path: 'share', completed: true })
    expect(canShare).toHaveBeenCalledWith({ files: [expect.any(File)] })
    const shared = share.mock.calls[0]![0] as { files: File[] }
    expect(shared.files).toHaveLength(1)
    expect(shared.files[0]!.name).toBe('mirror-backup-2026-03-05.json')
    expect(shared.files[0]!.type).toBe('application/json')
    expect(await blobText(shared.files[0]!)).toBe('{"x":1}')
  })

  it('treats the user dismissing the share sheet (AbortError) as a non-error that did not complete', async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error('Share canceled'), { name: 'AbortError' }))
    const { doc, link } = fakeDoc()
    const result = await shareOrDownload(blob(), 'b.json', { nav: { canShare: () => true, share }, doc, url: fakeUrl() })
    expect(result).toEqual({ path: 'share', completed: false })
    expect(link.click).not.toHaveBeenCalled()
  })

  it('falls back to a download when the share sheet is refused for any other reason', async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error('needs a user gesture'), { name: 'NotAllowedError' }))
    const { doc, link } = fakeDoc()
    const result = await shareOrDownload(blob(), 'b.json', { nav: { canShare: () => true, share }, doc, url: fakeUrl() })
    // The file went out, but an iOS home-screen app may drop it where nobody can find it: not a confirmed backup.
    expect(result).toEqual({ path: 'download', completed: false, unconfirmed: true })
    expect(link.click).toHaveBeenCalledOnce()
  })

  it.each([
    ['canShare says no', { canShare: (): boolean => false, share: vi.fn() }],
    ['canShare is missing (desktop Firefox)', { share: vi.fn() }],
    ['share is missing', { canShare: (): boolean => true }],
  ] as const)('downloads when %s', async (_label, nav) => {
    const { doc, link } = fakeDoc()
    const url = fakeUrl()
    const result = await shareOrDownload(blob(), 'mirror-backup-2026-03-05.json', { nav: nav as never, doc, url })
    expect(result).toEqual({ path: 'download', completed: true })
    expect(url.createObjectURL).toHaveBeenCalledOnce()
    expect(link).toMatchObject({ href: 'blob:fake', download: 'mirror-backup-2026-03-05.json' })
    expect(link.click).toHaveBeenCalledOnce()
    expect(link.remove).toHaveBeenCalledOnce()
    if ('share' in nav && typeof nav.share === 'function' && 'canShare' in nav) expect(nav.share).not.toHaveBeenCalled()
  })

  it('downloads when there is no navigator at all, and revokes the object URL later', async () => {
    vi.useFakeTimers()
    const { doc } = fakeDoc()
    const url = fakeUrl()
    const result = await shareOrDownload(blob(), 'b.json', { nav: undefined, doc, url })
    expect(result.path).toBe('download')
    expect(url.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(url.revokeObjectURL).toHaveBeenCalledWith('blob:fake')
    vi.useRealTimers()
  })
})
