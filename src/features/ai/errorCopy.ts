/**
 * What to tell the user for each kind of AI failure (REPORT §5, §8.8: warm, plain, never scolding,
 * never red). Pure: the panel component only renders what this returns. Nothing here can contain a
 * key (AiError messages are redacted at the source).
 */
import type { AiError, ConnectionResult, QuotaBucket, QuotaInfo } from '@/ai'
import { formatWait, shortProviderName } from './format'

export type ErrorTone = 'setup' | 'limit' | 'connection' | 'answer' | 'key' | 'other'

export interface AiErrorView {
  tone: ErrorTone
  title: string
  body: string
  /** Extra plain-language next steps. */
  tips: string[]
  /** Show "Try again" (same photo/text kept). */
  retry: boolean
  /** Show the link to AI settings. */
  settings: boolean
  /** Gemini free-tier verification page, shown as a button. */
  verifyUrl?: string
}

export interface ErrorContext {
  online: boolean
  /** How many providers are ready to use right now (enabled, free, with a key). */
  readyCount: number
  /** Providers that were limited or down before this error, for "Also tried Groq". */
  triedLabels?: readonly string[]
  /** For label lookup of a custom endpoint. */
  customLabel?: string
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)

/**
 * The AI layer's messages end with "...in Settings". The app has no such screen: in a sheet the
 * button next to the message is called "AI settings", and on the card itself there is nowhere else
 * to go, so the pointer is dropped there.
 */
export function localizeSettingsPointer(message: string, where: 'sheet' | 'card'): string {
  return where === 'sheet' ? message.replace(/\bin Settings\b/g, 'in AI settings') : message.replace(/\s+in Settings\b/g, '')
}

const forSheet = (message: string) => sentence(localizeSettingsPointer(message, 'sheet'))
const forCard = (message: string) => sentence(localizeSettingsPointer(message, 'card'))

function rateLimit(error: AiError, who: string, ctx: ErrorContext): AiErrorView {
  const scope = error.quota?.scope
  const wait = error.retryAfterMs !== undefined ? formatWait(error.retryAfterMs) : undefined
  let title: string
  let body: string
  if (scope === 'day') {
    title = "Today's free limit is used up"
    body = `${who} has no free requests left for now. ${wait ? `It should come back in about ${wait}.` : 'It resets daily.'}`
  } else if (scope === 'minute') {
    title = 'That was a little fast'
    body = `${who} only allows a few free requests a minute. Try again in ${wait ?? 'a minute'}.`
  } else {
    title = 'The free limit is reached'
    body = `${who} is limiting free requests right now. ${wait ? `Try again in about ${wait}.` : 'Try again in a bit.'}`
  }
  const tips: string[] = []
  if (ctx.triedLabels && ctx.triedLabels.length > 0) tips.push(`Also tried ${ctx.triedLabels.join(' and ')}: same story.`)
  if (ctx.readyCount <= 1) tips.push('Add a second free provider in AI settings, so there is a backup when one runs out.')
  tips.push('You can enter this meal yourself. Your photo and text are kept, even if you leave this sheet.')
  return { tone: 'limit', title, body, tips, retry: scope !== 'day', settings: ctx.readyCount <= 1 }
}

/** Whether "Try again" is worth offering: it is not for a wall that waiting a minute won't lift (daily limit, rejected key, bad model). */
export const errorAllowsRetry = (error: AiError): boolean => describeAiError(error, { online: true, readyCount: 1 }).retry

export function describeAiError(error: AiError, ctx: ErrorContext): AiErrorView {
  const who = shortProviderName(error.providerId, ctx.customLabel)
  switch (error.kind) {
    case 'no-key':
      return {
        tone: 'setup',
        title: 'AI needs a free key first',
        body: forSheet(error.message),
        tips: ['It takes about two minutes and costs nothing.'],
        retry: false,
        settings: true,
      }
    case 'auth': {
      if (error.code === 'free-tier-verification') {
        const view: AiErrorView = {
          tone: 'key',
          title: 'Google wants a quick verification',
          body: forSheet(error.message),
          tips: ['Open the page on this phone, scan the code it shows, then come back and try again.'],
          retry: true,
          settings: false,
        }
        if (error.verifyUrl) view.verifyUrl = error.verifyUrl
        return view
      }
      if (error.code === 'key-leaked') {
        return { tone: 'key', title: 'Google blocked this key', body: forSheet(error.message), tips: [], retry: false, settings: true }
      }
      if (error.code === 'region') {
        return { tone: 'key', title: "Gemini isn't available here", body: forSheet(error.message), tips: ['Try Groq instead, or turn off any VPN.'], retry: true, settings: true }
      }
      return {
        tone: 'key',
        title: `${who} didn't accept the key`,
        body: `${who} says this key isn't valid. It may have been copied with a piece missing, or turned off.`,
        tips: ['Tap AI settings, paste the key again, and press Test connection.'],
        retry: false,
        settings: true,
      }
    }
    case 'rate-limit':
      return rateLimit(error, who, ctx)
    case 'network':
      if (!ctx.online) {
        return {
          tone: 'connection',
          title: 'You look offline',
          body: 'Connect to Wi-Fi or mobile data and try again. Your photo and text are still here.',
          tips: [],
          retry: true,
          settings: false,
        }
      }
      return {
        tone: 'connection',
        title: `Couldn't reach ${who}`,
        body: `${who} didn't answer. Check your connection and try again.`,
        tips: ['A VPN, content filter or weak signal can block it. Your photo and text are still here.'],
        retry: true,
        settings: false,
      }
    case 'cors-suspected':
      return {
        tone: 'connection',
        title: `${who} didn't answer from the browser`,
        body: `${who} hasn't been confirmed to work from a web page, so the browser may have blocked the request, or you may be offline.`,
        tips: ['In AI settings, use Test connection to check, or switch to Gemini or Groq.'],
        retry: true,
        settings: true,
      }
    case 'server':
      return {
        tone: 'connection',
        title: `${who} is having trouble`,
        body: `That one is on their side. Try again in a minute.`,
        tips: [],
        retry: true,
        settings: false,
      }
    case 'schema':
      return {
        tone: 'answer',
        title: "The answer didn't make sense",
        body: 'The AI sent back something the app could not read. Trying again often works, or you can enter the meal yourself.',
        tips: ['A one-line hint (for example "chicken curry with rice") helps.'],
        retry: true,
        settings: false,
      }
    case 'blocked':
      return {
        tone: 'answer',
        title: 'The AI declined this one',
        body: forSheet(error.message),
        tips: [],
        retry: false,
        settings: false,
      }
    case 'aborted':
      return { tone: 'other', title: 'Cancelled', body: 'Nothing was added.', tips: [], retry: true, settings: false }
    case 'request':
    default: {
      const modelProblem = error.code === 'model-not-found' || error.code === 'bad-model' || error.code === 'paid-model-refused'
      return {
        tone: 'other',
        title: modelProblem ? "That model name didn't work" : "The request didn't go through",
        body: forSheet(error.message),
        tips: modelProblem ? ['Check the model name in AI settings, or reset it to the default.'] : [],
        retry: !modelProblem,
        settings: modelProblem,
      }
    }
  }
}

// ---------- connection test ----------

export interface ConnectionView {
  ok: boolean
  title: string
  body: string
  /** True when the host answered (a status code came back), so the network path itself works. */
  hostAnswered: boolean
  tips: string[]
  verifyUrl?: string
  /** Technical line (host and HTTP status), shown behind "Details". */
  details?: string
}

export interface ConnectionContext {
  label: string
  host: string
  /** Provider whose browser access is unverified: a silent failure is probably CORS. */
  experimental: boolean
  online: boolean
}

/** Advisory quota lines from a response, e.g. "Requests left today: 42 of 100". Never enforced anywhere. */
export function quotaLines(quota: QuotaInfo | undefined): string[] {
  if (!quota) return []
  const lines: string[] = []
  const bucket = (name: string, b: QuotaBucket | undefined) => {
    if (!b) return
    if (b.remaining !== undefined && b.limit !== undefined) lines.push(`${name} left: ${b.remaining} of ${b.limit}`)
    else if (b.remaining !== undefined) lines.push(`${name} left: ${b.remaining}`)
    else if (b.limit !== undefined) lines.push(`${name} limit: ${b.limit}`)
    if (b.resetAfterMs !== undefined && b.remaining !== undefined && b.remaining <= 0) lines.push(`${name} reset in about ${formatWait(b.resetAfterMs)}`)
  }
  bucket('Requests', quota.requests)
  bucket('Tokens', quota.tokens)
  return lines
}

/** Plain-language result of "Test connection": what worked, what did not, and what to do. */
export function describeConnection(result: ConnectionResult, ctx: ConnectionContext): ConnectionView {
  const where = ctx.host || ctx.label
  if (result.ok) {
    const seconds = Math.max(0.1, Math.round(result.latencyMs / 100) / 10)
    return {
      ok: true,
      title: 'Connected',
      body: `Your ${ctx.label} key works. It answered in ${seconds} s using ${result.model}.`,
      hostAnswered: true,
      tips: quotaLines(result.quota),
    }
  }
  const answered = result.httpStatus !== undefined
  const status = answered ? ` (HTTP ${result.httpStatus})` : ''
  switch (result.kind) {
    case 'network':
    case 'cors-suspected': {
      if (!ctx.online) {
        return { ok: false, title: 'You look offline', body: 'Connect to Wi-Fi or mobile data, then test again.', hostAnswered: false, tips: [] }
      }
      return {
        ok: false,
        title: `Couldn't reach ${where}`,
        body: `The browser got no answer from ${where}, so this isn't about the key yet. It can mean a weak signal, a VPN or content blocker, or ${
          ctx.experimental || result.kind === 'cors-suspected'
            ? "that this service doesn't allow web pages to call it (a browser rule called CORS)."
            : 'a service that is down.'
        }`,
        hostAnswered: false,
        tips: [ctx.experimental ? 'If it keeps failing, use Gemini or Groq, which are known to work from a web page.' : 'Try again in a moment.'],
      }
    }
    case 'auth': {
      const verification = result.error.code === 'free-tier-verification'
      const view: ConnectionView = {
        ok: false,
        title: verification ? 'Google wants a quick verification' : `${ctx.label} didn't accept the key`,
        body: verification ? forCard(result.message) : `The connection works, but ${ctx.label} says this key isn't valid.`,
        details: `${ctx.host ? `${ctx.host} answered` : 'The service answered'}${status}. ${forCard(result.message)}`,
        hostAnswered: true,
        tips: result.error.code === 'free-tier-verification' ? ['Open the page on this phone, scan the code, then test again.'] : ['Paste the key again, copying the whole thing from the provider page.'],
      }
      if (result.error.verifyUrl) view.verifyUrl = result.error.verifyUrl
      return view
    }
    case 'rate-limit': {
      const wait = result.error.retryAfterMs !== undefined ? formatWait(result.error.retryAfterMs) : undefined
      const scope = result.error.quota?.scope
      return {
        ok: false,
        title: 'Connected, but at the free limit',
        body: `${
          scope === 'day' ? "Today's free requests are used up" : scope === 'minute' ? 'Too many requests this minute' : 'Free requests are limited right now'
        }${wait ? `; try again in about ${wait}` : ''}. The connection itself works.`,
        details: `${ctx.host || ctx.label} answered${status}.`,
        hostAnswered: true,
        tips: quotaLines(result.error.quota),
      }
    }
    case 'server':
      return { ok: false, title: `${ctx.label} is having trouble`, body: 'It answered with a server error. Try again in a minute.', details: `${where} answered${status}.`, hostAnswered: true, tips: [] }
    case 'no-key':
      return { ok: false, title: 'Add a key first', body: forCard(result.message), hostAnswered: false, tips: [] }
    case 'aborted':
      return { ok: false, title: 'Cancelled', body: 'The test was stopped.', hostAnswered: false, tips: [] }
    case 'request':
    default:
      return {
        ok: false,
        title: "The service didn't like the request",
        body: answered ? `The connection works. ${forCard(result.message)}` : forCard(result.message),
        ...(answered ? { details: `${where} answered${status}.` } : {}),
        hostAnswered: answered,
        tips: result.error.code === 'model-not-found' || result.error.code === 'bad-model' ? ['Check the model name below, or reset it to the default.'] : [],
      }
  }
}
