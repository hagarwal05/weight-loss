import { setSetting, SETTING_KEYS, profileRepo } from '@/db'

/** Placeholder: replaced by the onboarding build. Creates a minimal profile so the shell works. */
export function Onboarding() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-display text-3xl font-extrabold">Welcome to Mirror</h1>
      <button
        type="button"
        className="h-12 rounded-full bg-primary px-6 font-semibold text-primary-foreground"
        onClick={async () => {
          await profileRepo.save({ heightCm: 170 })
          await setSetting(SETTING_KEYS.onboardingDone, true)
        }}
      >
        Get started
      </button>
    </div>
  )
}
