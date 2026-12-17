import { describe, expect, it } from 'vitest'
import { classifyDbError, DB_ERROR_MESSAGES, DbError, guard, NotFoundError, toDbError, type DbErrorKind } from './errors'

const named = (name: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(`${name} happened`), { name, ...extra })

describe('classifyDbError', () => {
  it.each<[string, DbErrorKind]>([
    ['QuotaExceededError', 'quota'],
    ['MissingAPIError', 'unsupported'],
    ['VersionError', 'newer-version'],
    ['SecurityError', 'private-mode'],
    ['OpenFailedError', 'private-mode'],
    ['DatabaseClosedError', 'closed'],
  ])('%s -> %s', (name, kind) => {
    expect(classifyDbError(named(name))?.kind).toBe(kind)
  })

  it('finds the root cause through Dexie inner errors (closed -> open failed -> quota)', () => {
    const nested = named('DatabaseClosedError', { inner: named('OpenFailedError', { inner: named('QuotaExceededError') }) })
    expect(classifyDbError(nested)?.kind).toBe('quota')
  })

  it('finds quota inside bulk-write failures', () => {
    const bulk = named('BulkError', { failures: [named('ConstraintError'), named('QuotaExceededError')] })
    expect(classifyDbError(bulk)?.kind).toBe('quota')
  })

  it('treats generic DOMException names as private-mode only while OPENING', () => {
    for (const name of ['InvalidStateError', 'UnknownError', 'NotFoundError', 'AbortError']) {
      expect(classifyDbError(named(name), 'open')?.kind, name).toBe('private-mode')
      expect(classifyDbError(named(name), 'use'), name).toBeNull()
    }
  })

  it('returns null for ordinary programming and validation errors', () => {
    expect(classifyDbError(new RangeError('kg must be positive'))).toBeNull()
    expect(classifyDbError(new TypeError('nope'))).toBeNull()
    expect(classifyDbError(new NotFoundError('meals', 4))).toBeNull()
    expect(classifyDbError('a string')).toBeNull()
    expect(classifyDbError(null)).toBeNull()
    expect(classifyDbError(undefined)).toBeNull()
  })

  it('survives cyclic inner chains', () => {
    const a: Error & { inner?: unknown } = named('DatabaseClosedError')
    const b = named('Whatever', { inner: a })
    a.inner = b
    expect(classifyDbError(a)?.kind).toBe('closed')
  })

  it('returns an existing DbError unchanged', () => {
    const err = new DbError('blocked')
    expect(classifyDbError(err)).toBe(err)
  })

  it('keeps the original error as the cause', () => {
    const cause = named('QuotaExceededError')
    expect(classifyDbError(cause)?.cause).toBe(cause)
  })
})

describe('DbError', () => {
  it('has a friendly default message per kind and a stable name', () => {
    const kinds = Object.keys(DB_ERROR_MESSAGES) as DbErrorKind[]
    expect(kinds.sort()).toEqual(['blocked', 'closed', 'newer-version', 'private-mode', 'quota', 'unknown', 'unsupported'])
    for (const kind of kinds) {
      const err = new DbError(kind)
      expect(err.name).toBe('DbError')
      expect(err.message).toBe(DB_ERROR_MESSAGES[kind])
      expect(err.message).not.toMatch(/DOMException|IDB|Error:/)
    }
    expect(DB_ERROR_MESSAGES.quota).toMatch(/storage/i)
    expect(DB_ERROR_MESSAGES.blocked).toMatch(/another tab/i)
    expect(DB_ERROR_MESSAGES['private-mode']).toMatch(/private/i)
  })

  it('is an Error instance usable with instanceof', () => {
    expect(new DbError('quota')).toBeInstanceOf(Error)
    expect(new DbError('quota')).toBeInstanceOf(DbError)
  })
})

describe('toDbError', () => {
  it('maps a known failure to its kind', () => {
    expect(toDbError(named('QuotaExceededError')).kind).toBe('quota')
  })

  it('maps anything else to kind unknown, keeping a readable message', () => {
    const err = toDbError(new Error('weird failure'))
    expect(err.kind).toBe('unknown')
    expect(err.message).toBe('weird failure')
    expect(toDbError('x').message).toBe(DB_ERROR_MESSAGES.unknown)
    expect(toDbError(new Error('')).message).toBe(DB_ERROR_MESSAGES.unknown)
  })
})

describe('guard', () => {
  it('passes through results and sync return values', async () => {
    expect(await guard(() => 5)).toBe(5)
    expect(await guard(async () => 'ok')).toBe('ok')
  })

  it('wraps recognised storage failures and rethrows everything else untouched', async () => {
    await expect(guard(() => Promise.reject(named('QuotaExceededError')))).rejects.toMatchObject({ name: 'DbError', kind: 'quota' })
    const mine = new RangeError('bad input')
    await expect(guard(() => Promise.reject(mine))).rejects.toBe(mine)
    await expect(
      guard(() => {
        throw mine
      }),
    ).rejects.toBe(mine)
  })
})

describe('NotFoundError', () => {
  it('names the table and id, and is not mistaken for a storage failure', () => {
    const err = new NotFoundError('meals', 12)
    expect(err.table).toBe('meals')
    expect(err.message).toContain('meals')
    expect(err.message).toContain('12')
    // Dexie rewraps errors named like a DOMException (e.g. 'NotFoundError') inside transactions.
    expect(err.name).not.toBe('NotFoundError')
  })
})
