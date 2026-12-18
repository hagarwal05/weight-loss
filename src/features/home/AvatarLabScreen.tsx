import { Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { AvatarLab } from '@/avatar'
import { PageHeader } from '@/components/PageHeader'

/**
 * #/lab: the avatar puppet page (REPORT §8.2: a dev tool). A preview only: nothing here is saved or
 * logged. The developer readouts (raw band name, f/m/h, FPS) sit next to the figure, which §4.4 and
 * §8.8 forbid for anyone but the developer, so release builds hide them and keep the slider-driven
 * figure plus its plain-words description.
 */
export function AvatarLabScreen() {
  return (
    <div>
      <div className="px-4 pt-[calc(var(--safe-top)+0.5rem)]">
        <Link
          to="/you"
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 font-semibold text-brand-ink outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
        >
          <ChevronLeft aria-hidden="true" className="size-5" strokeWidth={2.4} />
          Back to You
        </Link>
      </div>
      <PageHeader
        title="Avatar lab"
        subtitle="Drag the sliders to preview every body and mood"
        className="pt-1"
      />
      <p className="mx-4 mb-2 rounded-2xl bg-brand-soft px-4 py-2.5 text-sm text-brand-ink">
        This is a preview tool. It never changes your real avatar, weight or data.
      </p>
      <div className={import.meta.env.DEV ? 'px-4' : 'px-4 [&_dl]:hidden'}>
        <AvatarLab />
      </div>
    </div>
  )
}
