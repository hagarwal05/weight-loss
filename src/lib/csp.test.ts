import { describe, expect, it } from 'vitest'
import html from '../../index.html?raw'
import { AI_ORIGINS, aiOriginsPattern, connectSrcValue } from './aiOrigins'

function cspDirectives(): Map<string, string[]> {
  const match = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)
  expect(match, 'CSP meta tag present').toBeTruthy()
  return new Map(
    match![1]!
      .split(';')
      .map((part: string) => part.trim().split(/\s+/))
      .filter((tokens: string[]) => tokens.length > 0 && tokens[0])
      .map(([name, ...values]) => [name!, values]),
  )
}

describe('CSP + AI origins', () => {
  // The origin list is code, not data: index.html's CSP can't change at runtime on a static host, so
  // a new AI host needs BOTH an edit to src/lib/aiOrigins.ts and to connect-src. This fails until they agree.
  it('index.html connect-src is exactly self + AI_ORIGINS, in order', () => {
    expect(cspDirectives().get('connect-src')).toEqual(connectSrcValue().split(' '))
  })

  it('AI_ORIGINS are bare https origins (no path, wildcard, port or duplicates)', () => {
    for (const origin of AI_ORIGINS) {
      expect(origin).toMatch(/^https:\/\/[a-z0-9.-]+$/)
      expect(new URL(origin).origin).toBe(origin)
    }
    expect(new Set(AI_ORIGINS).size).toBe(AI_ORIGINS.length)
  })

  it('includes the Qwen/DashScope hosts used by the custom OpenAI-compatible provider', () => {
    expect(AI_ORIGINS).toContain('https://dashscope-intl.aliyuncs.com')
    expect(AI_ORIGINS).toContain('https://dashscope.aliyuncs.com')
  })

  it('keeps scripts strict', () => {
    const csp = cspDirectives()
    expect(csp.get('script-src')).toEqual(["'self'"])
    expect(csp.get('default-src')).toEqual(["'self'"])
    for (const directive of ['worker-src', 'manifest-src', 'font-src']) expect(csp.get(directive)).toEqual(["'self'"])
    expect(csp.get('img-src')).toEqual(["'self'", 'data:', 'blob:'])
  })

  it('has no inline scripts in index.html', () => {
    const inline = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>/g)]
    expect(inline).toHaveLength(0)
  })

  it('NetworkOnly pattern matches every AI origin and nothing look-alike', () => {
    const pattern = aiOriginsPattern()
    for (const origin of AI_ORIGINS) expect(pattern.test(`${origin}/v1/x`)).toBe(true)
    expect(pattern.test('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions')).toBe(true)
    expect(pattern.test('https://dashscope.aliyuncs.com.evil.example/')).toBe(false)
    expect(pattern.test('https://generativelanguage.googleapis.com/v1beta/models')).toBe(true)
    expect(pattern.test('https://api.groq.com/openai/v1/chat/completions')).toBe(true)
    expect(pattern.test('https://openrouter.ai/api/v1/chat/completions')).toBe(true)
    expect(pattern.test('https://openrouter.ai.evil.example/')).toBe(false)
    expect(pattern.test('https://example.com/?u=https://api.groq.com/')).toBe(false)
  })
})
