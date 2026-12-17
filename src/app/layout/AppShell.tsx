import { Outlet } from '@tanstack/react-router'
import { TabBar } from './TabBar'
import { SheetHost } from './SheetHost'
import { AppGate } from './AppGate'

export function AppShell() {
  return (
    <AppGate>
      <div className="relative mx-auto flex min-h-dvh w-full max-w-lg flex-col">
        <main
          id="main"
          className="flex-1 pr-(--safe-right) pb-[calc(var(--tabbar-height)+var(--safe-bottom)+1.5rem)] pl-(--safe-left)"
        >
          <Outlet />
        </main>
        <TabBar />
      </div>
      <SheetHost />
    </AppGate>
  )
}
