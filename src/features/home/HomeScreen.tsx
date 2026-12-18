import { useEffect, useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import { openSheet } from '@/app/sheets'
import { useAppState } from '@/app/state/useAppState'
import { usePrefersReducedMotion } from '@/avatar/useReducedMotion'
import { Button } from '@/components/ui/button'
import { useDbStatus } from '@/db'
import { currentSegment, dayKeyToDate, diffDays, readingCount } from '@/domain'
import { DbErrorNotice } from '@/features/diary/bits'
import { clearAvatarReaction, useAvatarReaction } from '@/features/weight/reaction'
import { greetingFor } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { CaloriesCard } from './CaloriesCard'
import { GoalCard } from './GoalCard'
import { HeroAvatar } from './HeroAvatar'
import { HeroBackdrop } from './HeroBackdrop'
import { HomeChips } from './HomeChips'
import { HomeLoadError, HomeSkeleton } from './HomeStates'
import { QuickLog } from './QuickLog'
import { SpeechBubble } from './SpeechBubble'
import { SupportCard } from './SupportCard'
import { WeightCard } from './WeightCard'
import { useLoggedDays } from './loggedDays'
import { heroPeriod } from './period'
import { bubbleLine, type BubbleInput } from './speech'
import { currentStreak, daysSinceLastLog } from './streak'
import { weekDelta } from './trendSummary'
import { useHomeStatus } from './useHomeStatus'

/** How long the "Logged. Nice work showing up." line stays up after a log (the avatar's hop is shorter). */
const LOGGED_LINE_MS = 3500
/** A tap on the avatar answers with a short hello (also the whole response under reduced motion). */
export const HELLO_LINE = 'Hi there!'
const HELLO_LINE_MS = 2200
export const LOAD_ERROR_LINE = "I can't reach your data right now."
/** Neutral BMI for the figure until there is a trend (matches the domain's NEUTRAL_BMI). */
const NEUTRAL_BMI = 22
const NO_DAYS: ReadonlySet<string> = new Set()

/**
 * Home (REPORT §8.3): the avatar hero over a time-of-day backdrop, then Calories + Weight, a
 * quick-log row and the milestone goal bar. Every number comes from useAppState so Home, Calendar and
 * You always agree; the speech line and chips never scold (REPORT §8.8).
 */
export function HomeScreen() {
  const app = useAppState()
  const now = useNow()
  const reducedMotion = usePrefersReducedMotion()
  const { params, profile, avatar, goal, today } = app
  const units = profile?.unitsPref ?? 'metric'

  // Logged days over the last year (dates only): streak chip + "welcome back" after a break.
  const loggedDays = useLoggedDays(today)
  const streak = currentStreak(loggedDays ?? NO_DAYS, today)
  const sinceLog = daysSinceLastLog(loggedDays ?? NO_DAYS, today)
  const { status, retry } = useHomeStatus(app, loggedDays !== null)
  const loaded = status !== 'loading'
  const failed = status === 'error'
  // The shared notice already carries a retry for a classified storage failure; don't offer two.
  const dbBanner = useDbStatus().status === 'error'
  // Motion starts a beat after the first real values land, so the figure never "grows" into place.
  const [motionOn, setMotionOn] = useState(false)
  useEffect(() => {
    if (!loaded) return
    const timer = setTimeout(() => setMotionOn(true), 300)
    return () => clearTimeout(timer)
  }, [loaded])

  // Reactions: a log elsewhere (store, which also swaps the speech line) or a tap here (hearts + hello).
  const logReaction = useAvatarReaction()
  const [tapReaction, setTapReaction] = useState<'happy' | null>(null)
  const reaction = logReaction ?? tapReaction
  const [burst, setBurst] = useState(0)
  const [seenReaction, setSeenReaction] = useState(reaction)
  if (reaction !== seenReaction) {
    setSeenReaction(reaction)
    if (reaction) setBurst((count) => count + 1)
  }
  const [showLogged, setShowLogged] = useState(false)
  const [seenLog, setSeenLog] = useState(logReaction)
  if (logReaction !== seenLog) {
    setSeenLog(logReaction)
    if (logReaction) setShowLogged(true)
  }
  useEffect(() => {
    if (!showLogged) return
    const timer = setTimeout(() => setShowLogged(false), LOGGED_LINE_MS)
    return () => clearTimeout(timer)
  }, [showLogged])
  // A log from the quick-log row happens a scroll away from the hero (and under the toast): bring
  // the avatar back so the reaction D2 promises is actually seen.
  useEffect(() => {
    if (logReaction) window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' })
  }, [logReaction, reducedMotion])
  const [hello, setHello] = useState(false)
  useEffect(() => {
    if (!hello) return
    const timer = setTimeout(() => setHello(false), HELLO_LINE_MS)
    return () => clearTimeout(timer)
  }, [hello])
  const onReactionDone = () => {
    setTapReaction(null)
    clearAvatarReaction()
  }

  // The week's change is the domain's own rate, and toward/away comes from the avatar's mood, so the
  // card, the bubble and the face can never tell different stories.
  const week = weekDelta(app.series)
  const goalUsable = goal !== null && !params.goalRefused
  const rateToward = params.mood?.rateTowardKgPerWeek ?? null
  const segmentReadings = useMemo(() => readingCount(currentSegment(app.series)), [app.series])
  const daysSinceWeighIn = app.latestWeight ? Math.max(0, diffDays(app.latestWeight.date, today)) : null
  const bubble: BubbleInput = {
    justLogged: showLogged,
    underweight: params.underweight,
    hasWeights: app.weights.length > 0,
    calibrating: params.calibrating,
    readings: segmentReadings,
    loggedToday: app.loggedToday,
    daysSinceLog: sinceLog,
    daysSinceWeighIn,
    nearGoal: params.mood?.nearGoal ?? false,
    weekDeltaKg: week?.deltaKg ?? null,
    towardGoal: goalUsable && rateToward !== null ? rateToward > 0 : null,
    units,
  }
  // A hello never talks over the "Logged" line, and a failed load says so instead of guessing.
  const line = failed ? LOAD_ERROR_LINE : hello && !showLogged ? HELLO_LINE : bubbleLine(bubble)

  const period = heroPeriod(now.getHours())
  const name = profile?.displayName?.trim()
  const greeting = name ? `${greetingFor(now)}, ${name}` : greetingFor(now)
  // The diary day, not the wall clock: between midnight and the day cutoff every number on screen still belongs to yesterday.
  const dateLabel = dayKeyToDate(app.today).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const target = app.target

  return (
    <div className="flex flex-col">
      <HeroBackdrop
        background={avatar.look.background}
        period={period}
        aria-labelledby="home-greeting"
        aria-busy={!loaded}
        role="region"
        className="rounded-b-[2rem] px-4 pt-[calc(var(--safe-top)+0.5rem)] pb-0"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-muted-foreground">{dateLabel}</p>
            <h1 id="home-greeting" className="font-display text-[1.75rem] leading-tight font-extrabold tracking-tight text-balance">
              {greeting}
            </h1>
          </div>
          <Button variant="outline" size="icon" aria-label="Edit avatar" onClick={() => openSheet({ kind: 'avatar-editor' })} className="shrink-0 bg-card/75 backdrop-blur-sm">
            <Pencil aria-hidden="true" className="size-[18px]" />
          </Button>
        </div>

        <div className="mt-2.5">
          {loaded && !failed ? (
            <HomeChips adult={app.adult} band={params.band} calibrating={params.calibrating} readings={segmentReadings} streak={streak} />
          ) : (
            // Same height as one chip row, so the hero doesn't jump; nothing of the new-user state is rendered.
            <div aria-hidden="true" className="min-h-9" />
          )}
        </div>

        <div className="mt-2.5 flex flex-col">
          {/* Mounted only once the data agrees, so assistive tech never queues the new-user line for someone with data. */}
          <SpeechBubble text={line} pending={!loaded} />
          <div inert={!loaded} className={loaded ? 'opacity-100 transition-opacity duration-300 motion-reduce:transition-none' : 'opacity-0'}>
            <HeroAvatar
              bmi={failed ? NEUTRAL_BMI : (params.bmi ?? NEUTRAL_BMI)}
              m={failed ? 0 : params.m}
              look={avatar.look}
              settings={avatar.settings}
              lowRange={!failed && params.underweight}
              animate={motionOn}
              reaction={reaction}
              onReactionDone={onReactionDone}
              burst={burst}
              onTap={() => {
                setTapReaction('happy')
                setHello(true)
              }}
              onLongPress={() => openSheet({ kind: 'avatar-editor' })}
              className="mx-auto"
            />
          </div>
        </div>
      </HeroBackdrop>

      <div className="flex flex-col gap-3 px-4 pt-4">
        <DbErrorNotice />
        {!loaded ? (
          <HomeSkeleton />
        ) : failed ? (
          dbBanner ? null : <HomeLoadError onRetry={retry} />
        ) : (
          <>
            {params.underweight ? <SupportCard /> : null}

            {/* Auto-fit on rem: two across at normal text, one per row once large text would clip a card. */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.75rem),1fr))] gap-3">
              <CaloriesCard todayKcal={app.todayKcal} target={target} hasMeals={app.todayMeals.length > 0} hasGoal={goalUsable} />
              <WeightCard series={app.series} trendKg={app.trendKg} units={units} today={today} />
            </div>

            <QuickLog date={today} />

            <GoalCard goal={goal} trendKg={app.trendKg} units={units} projection={app.projection} today={today} refused={params.goalRefused} quiet={params.underweight} />
          </>
        )}
      </div>
    </div>
  )
}
