const BUBBLE =
  'home-bubble relative w-fit max-w-[22rem] rounded-3xl bg-card px-4 py-2.5 text-center font-display text-base leading-snug font-bold text-balance text-card-foreground shadow-sm ring-1 ring-foreground/10 duration-300 dark:shadow-none'

/**
 * One-line bubble above the avatar. The live region is the stable wrapper; the keyed <p> replays the
 * pop-in on each new line. While `pending` (the data hasn't landed) only an invisible spacer is
 * rendered: no live region, so nothing is announced and the layout does not jump when the real line
 * arrives.
 */
export function SpeechBubble({ text, pending = false }: { text: string; pending?: boolean }) {
  if (pending) {
    return (
      <div aria-hidden="true" className="invisible mb-2.5 flex justify-center">
        <p className={BUBBLE}>{' '}</p>
      </div>
    )
  }
  return (
    <div role="status" aria-live="polite" className="mb-2.5 flex justify-center">
      <p key={text} className={`${BUBBLE} motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95`}>
        {text}
      </p>
    </div>
  )
}
