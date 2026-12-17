/**
 * Units (REPORT §9.1). Storage is always kg and cm at full precision; these convert at the UI edge
 * and round only for display, never round-tripping through a display unit.
 */
import type { UnitsPref } from '@/db/types'

/** Exact by definition (NIST SP 811). */
export const KG_PER_LB = 0.45359237
export const CM_PER_IN = 2.54
export const LB_PER_STONE = 14
export const KJ_PER_KCAL = 4.184

export const kgToLb = (kg: number): number => kg / KG_PER_LB
export const lbToKg = (lb: number): number => lb * KG_PER_LB
export const cmToIn = (cm: number): number => cm / CM_PER_IN
export const inToCm = (inches: number): number => inches * CM_PER_IN
export const kcalToKj = (kcal: number): number => kcal * KJ_PER_KCAL
export const kjToKcal = (kj: number): number => kj / KJ_PER_KCAL

/** Round half away from zero, and never return -0 (it prints as "-0"). */
export function roundTo(value: number, digits = 1): number {
  const factor = 10 ** digits
  const rounded = Math.sign(value) * Math.round(Math.abs(value) * factor) / factor
  return rounded === 0 ? 0 : rounded
}

export const ftInToCm = (ft: number, inches: number): number => inToCm(ft * 12 + inches)

/** Feet + inches (1 decimal); 71.97 in is 6 ft 0 in, not 5 ft 12 in. */
export function cmToFtIn(cm: number): { ft: number; inches: number } {
  const total = cmToIn(cm)
  let ft = Math.floor(total / 12)
  let inches = roundTo(total - ft * 12, 1)
  if (inches >= 12) {
    ft += 1
    inches = 0
  }
  return { ft, inches }
}

/** Stone + pounds (1 decimal) with the same carry rule. */
export function kgToStLb(kg: number): { st: number; lb: number } {
  const totalLb = kgToLb(kg)
  let st = Math.floor(totalLb / LB_PER_STONE)
  let lb = roundTo(totalLb - st * LB_PER_STONE, 1)
  if (lb >= LB_PER_STONE) {
    st += 1
    lb = 0
  }
  return { st, lb }
}

export const toDisplayWeight = (kg: number, units: UnitsPref): number => (units === 'imperial' ? kgToLb(kg) : kg)
export const fromDisplayWeight = (value: number, units: UnitsPref): number => (units === 'imperial' ? lbToKg(value) : value)

const weightUnit = (units: UnitsPref): string => (units === 'imperial' ? 'lb' : 'kg')

export function formatWeight(kg: number, units: UnitsPref, digits = 1): string {
  if (!Number.isFinite(kg)) return '-'
  return `${roundTo(toDisplayWeight(kg, units), digits).toFixed(digits)} ${weightUnit(units)}`
}

/** "+0.4 kg" / "-1.2 lb" / "0.0 kg": a delta that rounds to zero carries no sign. */
export function formatWeightDelta(deltaKg: number, units: UnitsPref, digits = 1): string {
  if (!Number.isFinite(deltaKg)) return '-'
  const value = roundTo(toDisplayWeight(deltaKg, units), digits)
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(digits)} ${weightUnit(units)}`
}

export function formatHeight(cm: number, units: UnitsPref): string {
  if (!Number.isFinite(cm)) return '-'
  if (units === 'metric') return `${Math.round(cm)} cm`
  const { ft, inches } = cmToFtIn(cm)
  return `${ft} ft ${inches % 1 === 0 ? inches : inches.toFixed(1)} in`
}
