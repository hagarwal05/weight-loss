import { Pencil, Ruler, Smile } from 'lucide-react'
import { toast } from 'sonner'
import { openSheet } from '@/app/sheets'
import type { AppState } from '@/app/state/useAppState'
import { AvatarView, type AvatarSettings } from '@/avatar'
import { Button } from '@/components/ui/button'
import { avatarRepo } from '@/db'
import { DISCLAIMERS } from '@/domain'
import { friendlyError } from '@/features/weight/friendlyError'
import { SwitchRow } from './fields'
import { Segmented } from './Segmented'
import { SettingsCard } from './SettingsCard'

const BODY_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'subtle', label: 'Subtle' },
  { value: 'off', label: 'Off' },
] as const
const EXPRESSION_OPTIONS = [
  { value: 'honest', label: 'Honest' },
  { value: 'gentle', label: 'Gentle' },
] as const
const HEALTH_OPTIONS = [
  { value: 'vitality', label: 'Vitality' },
  { value: 'literal', label: 'Literal' },
] as const

const EXPRESSION_HINT: Record<AvatarSettings['expressionMode'], string> = {
  honest: 'Your avatar frowns when your trend moves away from your goal.',
  gentle: 'Your avatar stays neutral at worst, never frowning.',
}
const HEALTH_HINT: Record<AvatarSettings['healthStyle'], string> = {
  vitality: 'Flushed cheeks and heavier breathing show higher weights.',
  literal: 'Adds a warm skin tint at higher weights, plus the same cues.',
}
const BODY_HINT: Record<AvatarSettings['bodyChanges'], string> = {
  on: 'The body follows your trend weight.',
  subtle: 'The body changes less than your trend does.',
  off: 'The body stays the same; only the mood changes.',
}

/** Avatar: look, and the behaviour toggles (DECISIONS D1, D2). Each choice saves immediately. */
export function AvatarCard({ app }: { app: AppState }) {
  const { avatar, params } = app
  const { settings, look } = avatar

  const change = (patch: Partial<AvatarSettings>) => {
    avatarRepo.patch({ settings: patch }).catch((err: unknown) => toast.error(friendlyError(err)))
  }

  return (
    <SettingsCard id="avatar" icon={Smile} title="Avatar">
      {/* Wraps: at large text the rem-sized preview takes the row, and the button must drop below it, not off the card. */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-36 w-24 shrink-0 items-end justify-center rounded-2xl bg-[linear-gradient(to_bottom,var(--hero-from),var(--hero-to))] px-1 pt-2">
          <AvatarView bmi={params.bmi ?? Number.NaN} m={params.m} look={look} settings={settings} lowRange={params.underweight} height="100%" animate={false} />
        </div>
        <div className="flex min-w-[9rem] flex-1 flex-col items-start gap-2">
          <Button variant="outline" onClick={() => openSheet({ kind: 'avatar-editor' })}>
            <Pencil aria-hidden="true" />
            Edit look
          </Button>
          <Button variant="outline" onClick={() => openSheet({ kind: 'avatar-editor', tab: 'body' })}>
            <Ruler aria-hidden="true" />
            Adjust body shape
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="avatar-body-label" className="text-base font-medium">
          Body changes
        </span>
        <Segmented aria-labelledby="avatar-body-label" value={settings.bodyChanges} options={BODY_OPTIONS} onChange={(bodyChanges) => change({ bodyChanges })} />
        <p className="text-sm text-muted-foreground">{BODY_HINT[settings.bodyChanges]}</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="avatar-expression-label" className="text-base font-medium">
          Expression
        </span>
        <Segmented aria-labelledby="avatar-expression-label" value={settings.expressionMode} options={EXPRESSION_OPTIONS} onChange={(expressionMode) => change({ expressionMode })} />
        <p className="text-sm text-muted-foreground">{EXPRESSION_HINT[settings.expressionMode]}</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="avatar-health-label" className="text-base font-medium">
          Look at higher weights
        </span>
        <Segmented aria-labelledby="avatar-health-label" value={settings.healthStyle} options={HEALTH_OPTIONS} onChange={(healthStyle) => change({ healthStyle })} />
        <p className="text-sm text-muted-foreground">{HEALTH_HINT[settings.healthStyle]}</p>
      </div>

      <SwitchRow label="Show BMI" description="Shows your BMI on this tab. Only for adults." checked={settings.showBmi} onChange={(showBmi) => change({ showBmi })} />

      <p className="text-sm text-muted-foreground">{DISCLAIMERS.avatar}</p>
    </SettingsCard>
  )
}
