/**
 * The avatar's "logged it" reaction as a short-lived flag. SHARED CONTRACT with Home:
 *   const reaction = useAvatarReaction()
 *   <AvatarView reaction={reaction} onReactionDone={clearAvatarReaction} .../>
 * Whoever logs something (weigh-in, a meal) calls triggerAvatarReaction(). If no avatar is on screen
 * to play it, the flag expires on its own so a stale reaction never fires minutes later.
 */
import type { AvatarReaction } from '@/avatar'
import { createStore, useStore } from '@/lib/createStore'

export const REACTION_TTL_MS = 4000

const store = createStore<{ reaction: AvatarReaction | null }>({ reaction: null })
let timer: ReturnType<typeof setTimeout> | undefined

export function clearAvatarReaction(): void {
  clearTimeout(timer)
  timer = undefined
  if (store.get().reaction !== null) store.set({ reaction: null })
}

export function triggerAvatarReaction(kind: AvatarReaction = 'happy'): void {
  clearTimeout(timer)
  store.set({ reaction: kind })
  timer = setTimeout(clearAvatarReaction, REACTION_TTL_MS)
}

export const getAvatarReaction = (): AvatarReaction | null => store.get().reaction

export const useAvatarReaction = (): AvatarReaction | null => useStore(store).reaction
