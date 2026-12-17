import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router'
import { AppShell } from './layout/AppShell'
import { NotFound } from './layout/NotFound'
import { HomeScreen } from '@/features/home/HomeScreen'
import { LogScreen } from '@/features/diary/LogScreen'
import { CalendarScreen } from '@/features/calendar/CalendarScreen'
import { YouScreen } from '@/features/settings/YouScreen'
import { AvatarLabScreen } from '@/features/home/AvatarLabScreen'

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
/** The avatar "puppet" page (REPORT §11 M3): sliders for BMI/mood to judge the morph on a real phone. */
const labRoute = createRoute({ getParentRoute: () => rootRoute, path: '/lab', component: AvatarLabScreen })

export const routeTree = rootRoute.addChildren([homeRoute, logRoute, calendarRoute, youRoute, labRoute])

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
