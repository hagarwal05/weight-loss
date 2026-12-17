import { describe, expect, it } from 'vitest'
import * as domain from './index'

describe('domain barrel', () => {
  it('exports the public API and keeps the contract exports', () => {
    for (const name of [
      'bmiOf', 'bmiBand', 'fatness', 'health', 'F_ANCHORS', 'H_ANCHORS', 'computeTrend', 'toDayKey', 'mifflinBmr',
      'dailyTarget', 'observedTdee', 'validateGoal', 'projectGoal', 'computeAvatarParams', 'stepBodyState', 'stepBand',
      'healthChip', 'adultGate', 'kgToLb', 'lbToKg',
    ]) {
      expect(domain).toHaveProperty(name)
    }
  })

  it('does not export test builders', () => {
    expect(domain).not.toHaveProperty('linearSeries')
    expect(domain).not.toHaveProperty('mulberry32')
  })
})
