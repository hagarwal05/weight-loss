import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router'
import { AppShell } from './layout/AppShell'
import { NotFound } from './layout/NotFound'
import { HomeScreen } from './routes/home'
import { LogScreen } from './routes/log'
import { CalendarScreen } from './routes/calendar'
import { YouScreen } from './routes/you'

/**
 * Code-based routes + hash history. GitHub Pages has no SPA rewrites, so every route lives
 * after the `#` (e.g. /weight-loss/#/log) and the server only ever serves index.html.
 */
const rootRoute = createRootRoute({
  component: AppShell,
  notFoundComponent: NotFound,
})

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomeScreen })
const logRoute = createRoute({ getParentRoute: () => rootRoute, path: '/log', component: LogScreen })
const calendarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/calendar',
  component: CalendarScreen,
})
const youRoute = createRoute({ getParentRoute: () => rootRoute, path: '/you', component: YouScreen })

export const routeTree = rootRoute.addChildren([homeRoute, logRoute, calendarRoute, youRoute])

export function createAppRouter(history: RouterHistory = createHashHistory()) {
  return createRouter({
    routeTree,
    history,
    scrollRestoration: true,
    defaultPreload: false,
  })
}

export type AppRouter = ReturnType<typeof createAppRouter>

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter
  }
}
