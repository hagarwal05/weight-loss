import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scrollToGoalCard } from './goalLink'

let frames: FrameRequestCallback[] = []
beforeEach(() => {
  frames = []
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = []
  })
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})
const tick = () => {
  const run = frames
  frames = []
  for (const cb of run) cb(0)
}

describe('scrollToGoalCard', () => {
  it('waits for the Goal heading to be drawn, then scrolls it to the top', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    scrollToGoalCard()
    tick() // You has not drawn its cards yet
    expect(scroll).not.toHaveBeenCalled()
    document.body.insertAdjacentHTML('beforeend', '<h2 id="goal-title">Goal</h2>')
    tick()
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
    tick()
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('does not animate under reduced motion', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    document.body.insertAdjacentHTML('beforeend', '<h2 id="goal-title">Goal</h2>')
    scrollToGoalCard({ reducedMotion: true })
    tick()
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
  })

  it('gives up quietly when the card never appears', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    scrollToGoalCard({ timeoutMs: -1 })
    tick()
    expect(scroll).not.toHaveBeenCalled()
    expect(frames).toHaveLength(0)
  })
})
