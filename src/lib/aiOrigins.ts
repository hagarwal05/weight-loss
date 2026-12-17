/**
 * Origins the browser may call directly for AI estimates (user-pasted free-tier keys, no backend).
 *
 * Single source of truth for:
 *  - the Workbox `NetworkOnly` runtime route (vite.config.ts), so AI requests and keys never
 *    enter the Cache API;
 *  - the CSP `connect-src` in index.html (kept in sync by src/lib/csp.test.ts);
 *  - validateCustomBaseUrl() in src/ai/config.ts: a custom OpenAI-compatible endpoint is only
 *    accepted when its origin is on this list.
 *
 * Adding a host is a CODE change on purpose: add it here AND to connect-src in index.html (the
 * test fails until both agree). A static host (GitHub Pages) can't edit its CSP at runtime, and a
 * user-typed URL must never widen what the page is allowed to talk to.
 */
export const AI_ORIGIN_GROUPS = {
  gemini: ['https://generativelanguage.googleapis.com'], // Gemini (native REST)
  groq: ['https://api.groq.com'], // Groq (OpenAI-compatible)
  openrouter: ['https://openrouter.ai'], // OpenRouter (:free models)
  // Qwen via Alibaba Cloud Model Studio (DashScope), OpenAI-compatible mode. These are the legacy
  // hosts (international/Singapore, then China/Beijing); Alibaba's docs (checked 2026-12-16) say
  // "the existing domains remain usable" but now show /compatible-mode/v1 only on the new
  // per-workspace hosts ({id}.<region>.maas.aliyuncs.com). Supporting those needs a wildcard
  // connect-src, which widens the CSP, so it is deliberately NOT added here (owner decision).
  // DashScope states no free quota, so a custom endpoint stays `paid` until the user confirms it is free.
  qwen: ['https://dashscope-intl.aliyuncs.com', 'https://dashscope.aliyuncs.com'],
} as const

export const AI_ORIGINS = [
  ...AI_ORIGIN_GROUPS.gemini,
  ...AI_ORIGIN_GROUPS.groq,
  ...AI_ORIGIN_GROUPS.openrouter,
  ...AI_ORIGIN_GROUPS.qwen,
] as const

/** The exact CSP `connect-src` value index.html must carry. */
export function connectSrcValue(): string {
  return ["'self'", ...AI_ORIGINS].join(' ')
}

/** RegExp matching any request URL on one of the AI origins (used by Workbox, must be serialisable). */
export function aiOriginsPattern(): RegExp {
  const alternation = AI_ORIGINS.map((origin) =>
    origin.replace(/^https:\/\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  ).join('|')
  return new RegExp(`^https:\\/\\/(?:${alternation})(?:\\/|$)`)
}

export function isAllowedAiOrigin(origin: string): boolean {
  return (AI_ORIGINS as readonly string[]).includes(origin)
}
