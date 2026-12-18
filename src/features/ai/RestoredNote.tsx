import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Notice } from './Notice'

/** Shown when a sheet reopens with the photo/text/estimate the user left behind (see pending.ts). */
export function RestoredNote({ what, onStartFresh }: { what: string; onStartFresh(): void }) {
  return (
    <Notice icon={History}>
      <p>Picked up where you left off: {what}.</p>
      <Button variant="ghost" className="mt-1 -ml-3 justify-start text-left" onClick={onStartFresh}>
        Start fresh
      </Button>
    </Notice>
  )
}
