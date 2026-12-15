import { Link } from '@tanstack/react-router'
import { buttonVariants } from '@/components/ui/button'

export function NotFound() {
  return (
    <div className="flex flex-col items-center gap-4 px-6 pt-[calc(var(--safe-top)+4rem)] text-center">
      <h1 className="font-display text-3xl font-extrabold">Nothing here</h1>
      <p className="text-muted-foreground">That page doesn’t exist in Mirror.</p>
      <Link to="/" className={buttonVariants({ size: 'lg' })}>
        Go home
      </Link>
    </div>
  )
}
