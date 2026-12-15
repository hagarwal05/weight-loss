import { useEffect, useState } from 'react'

/**
 * The current time, refreshed at every local hour boundary (so the greeting changes at 05/12/18
 * and "today" rolls over at local midnight) and whenever the app returns to the foreground.
 * An iOS Home Screen app can stay alive for days, and its timers pause in the background, so
 * capturing `new Date()` once per render would leave the date strip and greeting stale.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer: number | undefined
    const schedule = () => {
      window.clearTimeout(timer)
      const current = new Date()
      const nextHour = new Date(current.getFullYear(), current.getMonth(), current.getDate(), current.getHours() + 1)
      timer = window.setTimeout(() => {
        setNow(new Date())
        schedule()
      }, nextHour.getTime() - current.getTime() + 50)
    }
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      setNow(new Date())
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return now
}
