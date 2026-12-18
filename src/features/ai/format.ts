/** Small display helpers for the AI screens. Pure, no React. */
import type { Confidence } from '@/db/types'

/** "gemini-3.5-flash-lite" -> "Gemini 3.5 Flash-Lite"; other ids are shown as they are (they are the user's own words). */
export function prettyModel(model: string): string {
  const id = model.trim().replace(/^models\//, '')
  const match = /^gemini-(\d+(?:\.\d+)?)((?:-[a-z0-9]+)*)$/i.exec(id)
  if (!match) return id
  const words = (match[2] ?? '')
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
  return ['Gemini', match[1], words.join('-')].filter(Boolean).join(' ')
}

/** Short names for sentences ("Gemini was busy"). Custom keeps whatever the user named it. */
export function shortProviderName(id: string | undefined, label?: string): string {
  switch (id) {
    case 'gemini':
      return 'Gemini'
    case 'groq':
      return 'Groq'
    case 'openrouter':
      return 'OpenRouter'
    case 'custom':
      return label && label !== 'Custom (OpenAI-compatible)' ? label : 'Your custom service'
    default:
      return label ?? 'The AI service'
  }
}

/** 45 s / 5 min / 3 h: a rough wait, never false precision. */
export function formatWait(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 90) return `${seconds} s`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 90) return `${minutes} min`
  return `${Math.round(minutes / 60)} h`
}

/** 1287 -> "1,287", the same grouping the Log and Home use. */
export const formatKcal = (n: number): string => Math.round(n).toLocaleString('en-US')

/** "430–690" with an en dash and thousands separators; a single number when the range has no width. */
export function formatRange(low: number, high: number): string {
  const a = Math.round(low)
  const b = Math.round(high)
  return a === b ? formatKcal(a) : `${formatKcal(a)}–${formatKcal(b)}`
}

/** "33 g": a no-break space keeps a number and its unit on one line. */
export const fmtGrams = (n: number): string => `${Math.round(n)}\u00A0g`

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
}

export const CONFIDENCE_DOTS: Record<Confidence, number> = { low: 1, medium: 2, high: 3 }

/** A reasonable grams step: fine for sauces, coarser for a plate of rice. */
export function gramsStep(grams: number): number {
  if (grams < 40) return 5
  if (grams < 150) return 10
  return 25
}

/** Slider top end: generous around the first estimate, never below the current value. */
export function sliderMax(baseGrams: number, currentGrams: number): number {
  const ceil5 = (n: number) => Math.ceil(n / 5) * 5
  return Math.max(50, ceil5(baseGrams * 2.5), ceil5(currentGrams))
}

/** A sensible default name for "Save as a meal": the first couple of items. */
export function suggestMealName(names: readonly string[]): string {
  const picked = names.map((name) => name.trim()).filter(Boolean).slice(0, 2)
  const text = picked.join(' and ')
  const capped = text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text
  return capped ? capped.charAt(0).toUpperCase() + capped.slice(1) : 'My meal'
}

/** The first sentence of a paragraph, for a short lead above "More". */
export function firstSentence(text: string): string {
  const match = /^.*?[.!?](?=\s|$)/s.exec(text.trim())
  return match ? match[0] : text.trim()
}
