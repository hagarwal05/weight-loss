import { useEffect, useState } from 'react'

/** Root font size (px) above which the layout counts as "large text" (125% of the 16px default). */
const LARGE_ROOT_PX = 20

const read = (): boolean => typeof document !== 'undefined' && parseFloat(getComputedStyle(document.documentElement).fontSize) >= LARGE_ROOT_PX

/** True when the user's text size is well above default; checked on mount and on resize/rotation. */
export function useLargeText(): boolean {
  const [large, setLarge] = useState(read)
  useEffect(() => {
    const update = () => setLarge(read())
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return large
}
