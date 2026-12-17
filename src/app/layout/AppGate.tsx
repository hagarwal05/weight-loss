import type { ReactNode } from 'react'
import { useSetting, SETTING_KEYS, useProfileState } from '@/db'
import { Onboarding } from '@/features/onboarding/Onboarding'

/**
 * Onboarding first, then the app (REPORT §8.1, §17.4 D3). Waits for the first live query so a
 * returning user never sees a flash of onboarding. The install gate lives inside Onboarding.
 */
export function AppGate({ children }: { children: ReactNode }) {
  const profile = useProfileState()
  const [done] = useSetting<boolean>(SETTING_KEYS.onboardingDone, false)
  if (profile.loading) return <div className="min-h-dvh" aria-busy="true" />
  if (!profile.data || !done) return <Onboarding />
  return <>{children}</>
}
