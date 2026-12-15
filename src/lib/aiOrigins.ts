/**
 * Origins the browser may call directly for AI estimates (user-pasted free-tier keys, no backend).
 *
 * Single source of truth for:
 *  - the Workbox `NetworkOnly` runtime route (vite.config.ts), so AI requests and keys never
 *    enter the Cache API;
 *  - the CSP `connect-src` in index.html (kept in sync by src/lib/csp.test.ts).
 *
 * M5 adds a "custom OpenAI-compatible URL" provider; its origin is user-defined, so CSP
 * `connect-src` (and this list) must be revisited then.
 */
export const AI_ORIGINS = [
  'https://generativelanguage.googleapis.com', // Gemini (native REST)
  'https://api.groq.com', // Groq (OpenAI-compatible)
  'https://openrouter.ai', // OpenRouter (:free models)
] as const

/** RegExp matching any request URL on one of the AI origins (used by Workbox, must be serialisable). */
export function aiOriginsPattern(): RegExp {
  const alternation = AI_ORIGINS.map((origin) =>
    origin.replace(/^https:\/\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  ).join('|')
  return new RegExp(`^https:\\/\\/(?:${alternation})(?:\\/|$)`)
}
