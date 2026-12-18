import { useEffect, useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AddToDay } from './useAddToDay'

/**
 * The sticky "Add to <meal>" footer. Two guards: a one-line reason when Add is greyed out, and a
 * question when a correction was typed but never sent (otherwise the big obvious button would quietly
 * save the old numbers).
 */
export function AddFooter({ add, busy, inset, unsentCorrection, onUpdateCorrection }: { add: AddToDay; busy: boolean; inset: number; unsentCorrection: boolean; onUpdateCorrection(): void }) {
  const [asking, setAsking] = useState(false)
  const promptRef = useRef<HTMLParagraphElement>(null)
  const promptId = useId()

  useEffect(() => {
    if (!unsentCorrection) setAsking(false)
  }, [unsentCorrection])
  useEffect(() => {
    if (asking) promptRef.current?.focus({ preventScroll: true })
  }, [asking])

  const showPrompt = asking && unsentCorrection && !add.adding
  return (
    <div className="flex flex-col gap-2" style={{ marginBottom: inset }}>
      {add.error ? (
        <p role="alert" className="text-center text-base">
          {add.error}
        </p>
      ) : null}
      {showPrompt ? (
        <div role="group" aria-labelledby={promptId} className="flex flex-col gap-2">
          <p id={promptId} ref={promptRef} tabIndex={-1} className="text-center text-base font-medium outline-none">
            You typed a change that wasn&apos;t sent. Update the estimate first?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              className="min-h-[56px] min-w-[9rem] flex-1 px-3 text-base font-bold"
              onClick={() => {
                setAsking(false)
                onUpdateCorrection()
              }}
            >
              Update estimate
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="min-h-[56px] min-w-[9rem] flex-1 px-3 text-base font-bold"
              onClick={() => {
                setAsking(false)
                void add.add()
              }}
            >
              Add as is
            </Button>
          </div>
        </div>
      ) : (
        <>
          <Button
            size="lg"
            className="min-h-[56px] w-full text-lg font-bold"
            disabled={add.adding || add.empty || busy}
            onClick={() => (unsentCorrection ? setAsking(true) : void add.add())}
          >
            <Check aria-hidden="true" />
            {add.adding ? 'Adding…' : `Add to ${add.label}`}
          </Button>
          {add.empty ? <p className="text-center text-sm text-muted-foreground">Nothing to add yet. Put an item back or enter it yourself.</p> : null}
        </>
      )}
    </div>
  )
}
