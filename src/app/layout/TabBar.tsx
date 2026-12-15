import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { TABS, type TabDef } from '../tabs'
import { FabSheet } from './FabSheet'

function TabLink({ tab }: { tab: TabDef }) {
  const Icon = tab.icon
  return (
    <Link
      to={tab.to}
      activeOptions={{ exact: tab.to === '/' }}
      className="group flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-[4px] rounded-[28px] text-muted-foreground outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 data-[status=active]:text-foreground"
    >
      {({ isActive }) => (
        <>
          {/* Active = filled pill + heavier icon + bold label, not colour alone (WCAG 1.4.1). */}
          <span
            aria-hidden="true"
            className={cn(
              'flex h-[32px] w-[56px] max-w-full items-center justify-center rounded-full transition-colors duration-200',
              isActive ? 'bg-brand-soft text-brand-ink' : 'group-active:bg-muted',
            )}
          >
            <Icon className="size-[24px]" strokeWidth={isActive ? 2.4 : 1.9} />
          </span>
          <span
            className={cn(
              'max-w-full truncate px-[2px] text-[13px] leading-[16px] whitespace-nowrap',
              isActive ? 'font-bold' : 'font-medium',
            )}
          >
            {tab.label}
          </span>
        </>
      )}
    </Link>
  )
}

/**
 * Bottom tab bar (REPORT §8.1). Sized in px on purpose: like native iOS tab bars it doesn't grow
 * with Larger Text, so five columns still fit at 200% text (the page content does scale).
 */
export function TabBar() {
  const [home, log, calendar, you] = TABS as [TabDef, TabDef, TabDef, TabDef]
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-tabbar pr-(--safe-right) pb-(--safe-bottom) pl-(--safe-left) shadow-[0_-6px_20px_-14px_oklch(30%_0.04_60/0.35)] dark:shadow-none"
    >
      <div className="mx-auto grid h-(--tabbar-height) max-w-lg grid-cols-5 items-center px-[4px]">
        <TabLink tab={home} />
        <TabLink tab={log} />
        <div className="flex justify-center">
          <FabSheet />
        </div>
        <TabLink tab={calendar} />
        <TabLink tab={you} />
      </div>
    </nav>
  )
}
