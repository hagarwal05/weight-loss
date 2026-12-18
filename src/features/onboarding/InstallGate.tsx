import { Info, Share, SquarePlus, Smartphone, ToggleRight } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

const STEPS: readonly { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Share, title: 'Tap Share', body: 'In Safari, tap the Share button (the square with an arrow). On a newer iPhone it may be under the three dots.' },
  { icon: SquarePlus, title: 'Choose Add to Home Screen', body: 'Scroll the list a little if you don’t see it.' },
  { icon: ToggleRight, title: 'Keep “Open as Web App” on', body: 'It is on by default. Then tap Add.' },
  { icon: Smartphone, title: 'Open Mirror from its icon', body: 'Use the new icon on your Home Screen, not Safari. That is where your data lives.' },
]

/**
 * Shown before onboarding when Mirror runs in a browser tab (REPORT §17.4 D3). A Safari tab and the
 * Home Screen app keep separate storage, so anything entered here would not carry over; better to say
 * so than to lose the first week of weigh-ins.
 */
export function InstallGate({ onContinue }: { onContinue(): void }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-[20px] pt-[calc(var(--safe-top)+1.5rem)]">
      <h1 className="font-display text-[2rem] leading-tight font-extrabold tracking-tight">Add Mirror to your Home Screen</h1>
      <p className="mt-2 text-lg text-muted-foreground">Mirror works best as an app. It opens full screen and keeps your data safe on this phone.</p>

      <ol className="mt-6 flex flex-col gap-3" aria-label="Steps">
        {STEPS.map(({ icon: Icon, title, body }, index) => (
          <li key={title} className="flex items-start gap-3.5 rounded-2xl border bg-card p-3.5">
            <span aria-hidden="true" className="flex size-[44px] shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
              <Icon className="size-[22px]" />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-bold">
                <span className="metric mr-1.5 text-muted-foreground">{index + 1}.</span>
                {title}
              </span>
              <span className="block text-base text-muted-foreground">{body}</span>
            </span>
          </li>
        ))}
      </ol>

      <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        You can skip all this on a computer. Mirror works in a browser too.
      </p>

      <div className="flex-1" />
      <div className="sticky bottom-0 -mx-[20px] mt-6 flex flex-col items-center gap-2 border-t bg-background px-[20px] pt-3 pb-[calc(var(--safe-bottom)+0.75rem)]">
        <Button variant="ghost" size="lg" onClick={onContinue} className="w-full text-base">
          Continue in the browser anyway
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          If you do, what you enter here won&apos;t carry over to the app on your Home Screen. You would start fresh there, or restore a backup on the first setup screen.
        </p>
      </div>
    </div>
  )
}
