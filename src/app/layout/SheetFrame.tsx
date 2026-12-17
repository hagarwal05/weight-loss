import type { ReactNode } from 'react'
import { DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'

/**
 * Standard body for a sheet rendered by SheetHost: title, optional description, scrollable content,
 * safe-area bottom padding. SHARED: feature sheets render one of these as their root.
 */
export function SheetFrame({ title, description, children, footer }: { title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col">
      <DrawerHeader className="shrink-0 px-[20px] pt-2 text-left group-data-[swipe-axis=y]/drawer-popup:text-left">
        <DrawerTitle className="font-display text-2xl font-extrabold">{title}</DrawerTitle>
        {description ? <DrawerDescription className="text-base text-balance">{description}</DrawerDescription> : null}
      </DrawerHeader>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[20px] pb-4">{children}</div>
      {footer ? <div className="shrink-0 border-t bg-background px-[20px] pt-3 pb-[calc(var(--safe-bottom)+0.75rem)]">{footer}</div> : <div className="pb-[var(--safe-bottom)]" />}
    </div>
  )
}
