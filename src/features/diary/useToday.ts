import { useProfile } from '@/db'
import type { DayKey } from '@/db/types'
import { toDayKey } from '@/domain'
import { useNow } from '@/lib/useNow'

/** Today's DayKey, honouring the profile's late-night cutoff (a light alternative to useAppState for sheets). */
export function useToday(): DayKey {
  const now = useNow()
  const profile = useProfile()
  return toDayKey(now, { cutoffHour: profile?.dayCutoffHour })
}
