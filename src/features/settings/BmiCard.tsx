import { useState } from 'react'
import { Gauge } from 'lucide-react'
import type { AppState } from '@/app/state/useAppState'
import { Button } from '@/components/ui/button'
import { BODY_BMI_LIMITS_NOTE, bmiRangeLabel } from '@/domain'
import { SettingsCard } from './SettingsCard'

/**
 * BMI detail (REPORT §8.4): value, people-first range wording and the limitations. The range wording
 * lives ONLY here, away from the avatar. Adults only, and only while "Show BMI" is on.
 */
export function BmiCard({ app }: { app: AppState }) {
  const { params, profile } = app
  const [explain, setExplain] = useState(false)
  const cutoffs = profile?.ethnicityCutoffs ? 'Asian cut-offs (23 and 27.5)' : 'standard cut-offs (25 and 30)'

  return (
    <SettingsCard id="bmi" icon={Gauge} title="BMI">
      {params.bmi !== null ? (
        <div>
          <p className="metric font-display text-[2.25rem] leading-none font-extrabold" data-testid="bmi-value">
            {params.bmi.toFixed(1)}
          </p>
          <p className="mt-1.5 text-lg font-semibold">{bmiRangeLabel(params.band)}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">Worked out from your trend weight, using the {cutoffs}.</p>
        </div>
      ) : (
        <p className="text-base text-muted-foreground">Add a weigh-in and your BMI shows here.</p>
      )}

      <p className="text-base">{BODY_BMI_LIMITS_NOTE}</p>

      <div>
        <Button variant="ghost" aria-expanded={explain} aria-controls="bmi-explainer" onClick={() => setExplain(!explain)} className="-ml-5">
          Why does my avatar look like this?
        </Button>
        {explain ? (
          <div id="bmi-explainer" className="mt-1 flex flex-col gap-2 rounded-2xl bg-muted/50 p-3.5 text-base">
            <p>
              Your avatar&apos;s <span className="font-semibold">body</span> follows the trend of your weight, not any single day on the scale. Trend weight smooths out water and
              food, so one big dinner won&apos;t change it.
            </p>
            <p>
              Its <span className="font-semibold">mood</span> depends on whether your trend is moving toward your goal. Logging always earns a happy moment.
            </p>
            <p className="text-muted-foreground">It&apos;s a cartoon of a number, not a judgement of you. You can turn body changes off above.</p>
          </div>
        ) : null}
      </div>
    </SettingsCard>
  )
}
