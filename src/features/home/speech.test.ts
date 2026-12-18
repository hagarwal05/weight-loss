import { describe, expect, it } from 'vitest'
import { LOGGED_REACTION_LINE } from '@/domain'
import { HOLD_STEADY_LINE, QUICK_WEEK_LINE, STALE_LINE, WELCOME_BACK_LINE, WELCOME_LINE, bubbleLine, type BubbleInput } from './speech'

const base: BubbleInput = {
  justLogged: false, underweight: false, hasWeights: true, calibrating: false, readings: 12, loggedToday: false,
  daysSinceLog: 1, daysSinceWeighIn: 1, nearGoal: false, weekDeltaKg: -0.3, towardGoal: true, units: 'metric',
}
const line = (over: Partial<BubbleInput>) => bubbleLine({ ...base, ...over })

describe('bubbleLine', () => {
  it('celebrates the log itself first, even over everything else', () => {
    expect(line({ justLogged: true, underweight: true })).toBe(LOGGED_REACTION_LINE)
    expect(line({ justLogged: true, weekDeltaKg: 0.5, towardGoal: false })).toBe(LOGGED_REACTION_LINE)
  })

  it('welcomes a brand-new user and a returning one', () => {
    expect(line({ hasWeights: false, daysSinceLog: null })).toBe(WELCOME_LINE)
    expect(line({ daysSinceLog: 5 })).toBe(WELCOME_BACK_LINE)
    expect(line({ daysSinceLog: 2 })).not.toBe(WELCOME_BACK_LINE)
    expect(line({ daysSinceLog: null })).toBe(WELCOME_BACK_LINE)
    // Meal-only user (no weigh-ins) coming back after a few days.
    expect(line({ hasWeights: false, daysSinceLog: 4 })).toBe(WELCOME_BACK_LINE)
    expect(line({ hasWeights: false, daysSinceLog: 1 })).toBe(WELCOME_LINE)
    expect(line({ hasWeights: false, loggedToday: true })).toMatch(/Nice start/)
    expect(line({ daysSinceLog: 5, loggedToday: true })).not.toBe(WELCOME_BACK_LINE)
  })

  it('shows the calibration hint while calibrating', () => {
    expect(line({ calibrating: true, readings: 3 })).toBe("4 more weigh-ins and I'll start reacting.")
    expect(line({ calibrating: true, readings: 6 })).toBe("1 more weigh-in and I'll start reacting.")
  })

  it('praises a trend moving toward the goal, with the amount in the display unit', () => {
    expect(line({ weekDeltaKg: -0.3, towardGoal: true })).toBe("Nice! Trend's down 0.3 kg this week.")
    expect(line({ weekDeltaKg: -0.5 * 0.45359237, towardGoal: true, units: 'imperial' })).toBe("Nice! Trend's down 0.5 lb this week.")
    expect(line({ weekDeltaKg: 0.4, towardGoal: true })).toBe("Nice! Trend's up 0.4 kg this week.")
  })

  it('never puts a number on a week moving away from the goal', () => {
    for (const weekDeltaKg of [0.3, -0.6, 1.4]) {
      const text = line({ weekDeltaKg, towardGoal: false })
      expect(text).toBe(`Trend's ${weekDeltaKg > 0 ? 'up' : 'down'} a bit. Totally normal.`)
      expect(text).not.toMatch(/\d/)
    }
  })

  it('without a goal: neutral about a drop, soft about a rise', () => {
    expect(line({ weekDeltaKg: -0.3, towardGoal: null })).toBe("Trend's down 0.3 kg this week.")
    expect(line({ weekDeltaKg: 0.3, towardGoal: null })).toBe("Trend's up a bit. Totally normal.")
  })

  it('calls a change that rounds to zero steady', () => {
    expect(line({ weekDeltaKg: 0.03 })).toMatch(/Holding steady/)
  })

  it("calls a drift inside the avatar's mood dead-band steady too, so the face and the bubble agree", () => {
    // 0.08 kg shows as "0.1" but the mood treats |rate| < 0.1 kg/week as no direction at all.
    expect(line({ weekDeltaKg: -0.08, towardGoal: true })).toMatch(/Holding steady/)
    expect(line({ weekDeltaKg: 0.09, towardGoal: false })).toMatch(/Holding steady/)
    expect(line({ weekDeltaKg: -0.1, towardGoal: true })).toMatch(/Nice!/)
  })

  it("never praises or quotes a week faster than the app's own 1 kg/week ceiling", () => {
    for (const weekDeltaKg of [-1.5, -1.01, -3]) {
      expect(line({ weekDeltaKg, towardGoal: true })).toBe(QUICK_WEEK_LINE)
      expect(line({ weekDeltaKg, towardGoal: null })).toBe(QUICK_WEEK_LINE)
    }
    expect(line({ weekDeltaKg: -1, towardGoal: true })).toBe("Nice! Trend's down 1.0 kg this week.")
    // A fast gain away from the goal keeps the plain "totally normal" line (no number, no scolding).
    expect(line({ weekDeltaKg: 1.5, towardGoal: false })).toBe("Trend's up a bit. Totally normal.")
  })

  it('does not say "this week" about a weigh-in that is days old', () => {
    expect(line({ daysSinceWeighIn: 10, loggedToday: true, weekDeltaKg: -1.4, towardGoal: true })).toBe(STALE_LINE)
    expect(line({ daysSinceWeighIn: 3, weekDeltaKg: -0.3, towardGoal: true })).toMatch(/Nice!/)
    expect(line({ daysSinceWeighIn: 4, weekDeltaKg: -0.3, towardGoal: true, loggedToday: true })).toBe(STALE_LINE)
  })

  it('celebrates being at the goal, but tells a fast overshoot to hold steady instead', () => {
    expect(line({ nearGoal: true })).toBe('Right around your goal. Lovely work.')
    expect(line({ nearGoal: true, weekDeltaKg: -0.2 })).toBe('Right around your goal. Lovely work.')
    expect(line({ nearGoal: true, weekDeltaKg: -1.5 })).toBe(HOLD_STEADY_LINE)
  })

  it('counts the calibration hint from the readings it is given (after a restart that is the new segment)', () => {
    expect(line({ calibrating: true, readings: 2 })).toBe("5 more weigh-ins and I'll start reacting.")
    expect(line({ calibrating: true, readings: 0 })).toBe("7 more weigh-ins and I'll start reacting.")
  })

  it('never uses a spaced hyphen as a dash', () => {
    for (const over of [{ weekDeltaKg: -0.3 }, { weekDeltaKg: 0.3, towardGoal: false }, { weekDeltaKg: 0.3, towardGoal: null }]) {
      expect(line(over)).not.toMatch(/ - /)
    }
  })

  it('underweight never praises loss, and says nothing numeric', () => {
    for (const loggedToday of [false, true]) {
      const text = line({ underweight: true, loggedToday, weekDeltaKg: -0.8, towardGoal: true })
      expect(text).not.toMatch(/nice|down|great|lost|\d/i)
      expect(text).toMatch(/kind to yourself/i)
    }
  })

  it('falls back gently when there is no week change yet', () => {
    expect(line({ weekDeltaKg: null, loggedToday: true })).toBe('Nice work showing up today.')
    expect(line({ weekDeltaKg: null })).toMatch(/Good to see you/)
  })
})
