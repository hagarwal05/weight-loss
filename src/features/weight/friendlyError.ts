import { DbError } from '@/db'

/** One plain sentence for a failed save: storage failures keep their specific message, the rest get a generic retry. */
export function friendlyError(err: unknown, fallback = "That didn't save. Please try again."): string {
  return err instanceof DbError ? err.message : fallback
}
