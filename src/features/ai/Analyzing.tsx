import { useEffect, useState, type ReactNode, type Ref } from 'react'
import { Sparkles } from 'lucide-react'

/**
 * The wait (REPORT §8.4: skeleton, not a spinner on a blank sheet). Shows what is being analyzed and
 * a few placeholder rows; the Cancel button lives in the sheet footer. After a few seconds it says
 * plainly that free models can be slow, so a long wait never looks like a hang.
 */
export function Analyzing({ preview, label, ref }: { preview: ReactNode; label: string; ref?: Ref<HTMLDivElement> }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8000)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div ref={ref} {...(ref ? { tabIndex: -1 } : {})} className="flex flex-col gap-4 pt-2 outline-none" role="status" aria-live="polite" aria-busy="true" data-testid="analyzing">
      {preview}
      <p className="flex items-center gap-2 font-display text-lg font-bold">
        <Sparkles aria-hidden="true" className="size-5 animate-pulse text-brand-ink" />
        {label}
      </p>
      {slow ? <p className="text-muted-foreground">Still working. Free models can take a little while, and it will try a backup if this one is busy.</p> : null}
      <div aria-hidden="true" className="flex flex-col gap-3">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex flex-col gap-3 rounded-2xl border bg-card p-[16px]">
            <div className="h-5 w-2/5 animate-pulse rounded-full bg-muted" />
            <div className="h-7 w-1/3 animate-pulse rounded-full bg-muted" />
            <div className="h-3 w-full animate-pulse rounded-full bg-muted" />
          </div>
        ))}
      </div>
    </div>
  )
}
