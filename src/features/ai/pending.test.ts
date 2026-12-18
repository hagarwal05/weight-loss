import { afterEach, describe, expect, it } from 'vitest'
import { fakeJpegBlob } from '@/ai/testUtils'
import { PENDING_TTL_MS, clearPending, loadPending, resetPending, savePending } from './pending'

afterEach(resetPending)

const photo = () => ({ resized: { blob: fakeJpegBlob(), width: 1, height: 1 } })

describe('pending work', () => {
  it('returns what was saved, per sheet, and nothing for the other sheet', () => {
    savePending('photo', { photo: photo(), hint: 'Thai' })
    expect(loadPending('photo')?.hint).toBe('Thai')
    expect(loadPending('describe')).toBeNull()
  })

  it('an empty sheet (no photo, no text, no estimate) is not worth keeping and removes the old entry', () => {
    savePending('describe', { text: 'two eggs' })
    expect(loadPending('describe')?.text).toBe('two eggs')
    savePending('describe', { text: '   ', slot: 'lunch' })
    expect(loadPending('describe')).toBeNull()
  })

  it('goes stale after a few hours, so yesterday\'s lunch never greets you', () => {
    savePending('photo', { photo: photo() }, 1_000)
    expect(loadPending('photo', 1_000 + PENDING_TTL_MS - 1)).not.toBeNull()
    expect(loadPending('photo', 1_000 + PENDING_TTL_MS + 1)).toBeNull()
    expect(loadPending('photo')).toBeNull()
  })

  it('a final clear (the meal was added) cannot be undone by the closing sheet saving one last time', () => {
    savePending('photo', { photo: photo() })
    clearPending('photo', { final: true })
    savePending('photo', { photo: photo() }) // the unmounting sheet's last effect
    expect(loadPending('photo')).toBeNull()
    // Opening the sheet again starts normal saving again.
    savePending('photo', { photo: photo() })
    expect(loadPending('photo')).not.toBeNull()
  })
})
