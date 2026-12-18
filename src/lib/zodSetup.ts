import { z } from 'zod'

/**
 * Zod 4 probes `new Function('')` to decide whether it may compile fast-path parsers. Under our
 * `script-src 'self'` CSP that probe is blocked and reported as a violation on every launch, so
 * switch the JIT off. Zod reads this when each schema is built, so this module must be the first
 * import in src/main.tsx. Parsing a few small objects at a time doesn't need the fast path.
 */
z.config({ jitless: true })
