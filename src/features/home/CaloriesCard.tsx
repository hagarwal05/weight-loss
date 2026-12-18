import { Utensils } from 'lucide-react'
import { Ring } from '@/components/Ring'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { DailyTarget } from '@/domain'
import { GoalLink } from './goalLink'

export interface CaloriesCardProps {
  todayKcal: number
  target: DailyTarget | null
  hasMeals: boolean
  /** A usable goal exists. Picks the empty copy: no goal yet vs no target for another reason. */
  hasGoal: boolean
}

/** Calories ring (REPORT §8.3). Over budget is a neutral second lap and "+120", never red. */
export function CaloriesCard({ todayKcal, target, hasMeals, hasGoal }: CaloriesCardProps) {
  const kcal = target?.kcal ?? null
  return (
    <Card size="sm" aria-labelledby="home-calories-title">
      <CardHeader>
        <CardTitle>
          <h2 id="home-calories-title" className="flex min-w-0 items-center gap-1.5 break-words">
            <Utensils aria-hidden="true" className="size-4 shrink-0 text-brand-ink" strokeWidth={2.4} />
            Calories
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col items-center gap-2">
        <Ring value={todayKcal} target={kcal} size={92} stroke={9} />
        {kcal !== null ? (
          <p className="metric text-center text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{Math.round(todayKcal).toLocaleString('en-US')}</span> of {Math.round(kcal).toLocaleString('en-US')} kcal
          </p>
        ) : (
          <>
            <p className="text-center text-sm text-muted-foreground">
              {hasGoal && !hasMeals ? 'Log a meal to fill your ring.' : 'No target yet.'}
            </p>
            {!hasGoal ? <GoalLink className="text-sm">Set a goal</GoalLink> : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
