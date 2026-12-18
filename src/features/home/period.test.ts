import { describe, expect, it } from 'vitest'
import { heroPeriod } from './period'

describe('heroPeriod', () => {
  it.each([
    [0, 'night'], [4, 'night'], [5, 'dawn'], [9, 'dawn'], [10, 'day'], [16, 'day'],
    [17, 'dusk'], [19, 'dusk'], [20, 'night'], [23, 'night'],
  ] as const)('hour %i is %s', (hour, expected) => {
    expect(heroPeriod(hour)).toBe(expected)
  })
  it('wraps and tolerates bad input', () => {
    expect(heroPeriod(25)).toBe('night')
    expect(heroPeriod(Number.NaN)).toBe('day')
  })
})
