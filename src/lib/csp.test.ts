import { describe, expect, it } from 'vitest'
import html from '../../index.html?raw'
import { AI_ORIGINS, aiOriginsPattern } from './aiOrigins'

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
  it('connect-src is exactly self + the AI origins', () => {
    expect(cspDirectives().get('connect-src')).toEqual(["'self'", ...AI_ORIGINS])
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

  it('NetworkOnly pattern matches the AI origins only', () => {
    const pattern = aiOriginsPattern()
    expect(pattern.test('https://generativelanguage.googleapis.com/v1beta/models')).toBe(true)
    expect(pattern.test('https://api.groq.com/openai/v1/chat/completions')).toBe(true)
    expect(pattern.test('https://openrouter.ai/api/v1/chat/completions')).toBe(true)
    expect(pattern.test('https://openrouter.ai.evil.example/')).toBe(false)
    expect(pattern.test('https://example.com/?u=https://api.groq.com/')).toBe(false)
  })
})
