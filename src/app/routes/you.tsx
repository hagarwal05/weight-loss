import { DatabaseBackup, KeyRound, Palette, Ruler, Smile, Target, type LucideIcon } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { MilestoneBadge } from '@/components/MilestoneBadge'
import { DiagnosticsCard } from '@/features/diagnostics/DiagnosticsCard'

const SETTINGS: readonly { label: string; hint: string; icon: LucideIcon; milestone: string }[] = [
  { label: 'Avatar', hint: 'Look, outfit, expression mode', icon: Smile, milestone: 'M3' },
  { label: 'Goal', hint: 'Target weight and pace', icon: Target, milestone: 'M2' },
  { label: 'Body & units', hint: 'Height, units, BMI display', icon: Ruler, milestone: 'M2' },
  { label: 'AI provider & key', hint: 'Gemini, Groq, OpenRouter, custom', icon: KeyRound, milestone: 'M5' },
  { label: 'Backup & restore', hint: 'Save to Files / iCloud Drive', icon: DatabaseBackup, milestone: 'M2' },
  { label: 'Appearance', hint: 'Theme and motion follow your iPhone for now', icon: Palette, milestone: 'M7' },
]

/** You (REPORT §8.1): settings list preview + the M1 Diagnostics card for real-iPhone checks. */
export function YouScreen() {
  return (
    <div>
      <PageHeader title="You" subtitle="Settings and your avatar" />
      <div className="flex flex-col gap-4 px-4">
        <ul className="overflow-hidden rounded-xl border bg-card" aria-label="Settings (coming soon)">
          {SETTINGS.map(({ label, hint, icon: Icon, milestone }, index) => (
            <li key={label} className={`flex min-h-16 min-w-0 items-center gap-[12px] px-[16px] py-3 ${index > 0 ? 'border-t' : ''}`}>
              {/* Decorative icon in px, so large text gives the words the room, not the icon. */}
              <span aria-hidden="true" className="flex size-[40px] shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                <Icon className="size-[20px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="font-semibold">{label}</span>
                  <MilestoneBadge milestone={milestone} />
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>
              </span>
            </li>
          ))}
        </ul>

        <DiagnosticsCard />

        <p className="px-1 pb-2 text-center text-sm text-muted-foreground">
          Mirror is a wellness tool, not medical advice. Your data stays on this device.{' '}
          <a
            href={`${import.meta.env.BASE_URL}licenses.txt`}
            target="_blank"
            rel="noopener"
            className="font-medium text-foreground underline underline-offset-4"
          >
            Open-source licences
          </a>
        </p>
      </div>
    </div>
  )
}
