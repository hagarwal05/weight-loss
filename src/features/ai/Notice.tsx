import type { ReactNode, Ref } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** A calm callout with an icon (never colour alone). `alert` announces it; default is a polite status. */
export function Notice({
  icon: Icon,
  children,
  tone = 'soft',
  alert = false,
  className,
  ref,
}: {
  icon: LucideIcon
  children: ReactNode
  tone?: 'soft' | 'warm'
  alert?: boolean
  className?: string
  /** Lets a caller move focus here (a follow-up result), so a screen reader lands on what just changed. */
  ref?: Ref<HTMLDivElement>
}) {
  return (
    <div
      ref={ref}
      {...(ref ? { tabIndex: -1 } : {})}
      role={alert ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-2xl px-[16px] py-[12px] text-base outline-none', tone === 'warm' ? 'bg-coral-soft' : 'bg-brand-soft', className)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-[20px] shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}
