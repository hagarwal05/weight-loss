import { createMemoryHistory } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { createAppRouter } from './router'

describe('router', () => {
  it('has the four tab routes plus the avatar lab', () => {
    const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))
    const paths = Object.keys(router.routesByPath).sort()
    expect(paths).toEqual(['/', '/calendar', '/lab', '/log', '/you'])
  })

  it('uses hash history by default so GitHub Pages never needs SPA rewrites', async () => {
    window.history.replaceState(null, '', '/weight-loss/')
    const router = createAppRouter()
    expect(router.history.createHref('/log')).toBe('/weight-loss/#/log')

    // Navigating changes only the hash: the server path stays the Pages base path.
    await router.navigate({ to: '/calendar' })
    expect(window.location.pathname).toBe('/weight-loss/')
    expect(window.location.hash).toBe('#/calendar')
    expect(router.state.location.pathname).toBe('/calendar')
    window.history.replaceState(null, '', '/weight-loss/')
  })

  it('reads the current route from the hash, not the path', () => {
    window.history.replaceState(null, '', '/weight-loss/#/you')
    const router = createAppRouter()
    expect(router.history.location.pathname).toBe('/you')
    window.history.replaceState(null, '', '/weight-loss/')
  })

  it('resolves each tab path to a route', async () => {
    for (const path of ['/', '/log', '/calendar', '/you'] as const) {
      const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }))
      await router.load()
      const leaf = router.state.matches.at(-1)
      expect(leaf?.fullPath).toBe(path)
    }
  })
})
