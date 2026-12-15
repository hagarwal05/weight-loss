import { RouterProvider } from '@tanstack/react-router'
import { createPortal } from 'react-dom'
import { Toaster } from '@/components/ui/sonner'
import type { AppRouter } from './router'

export function App({ router }: { router: AppRouter }) {
  return (
    <>
      <RouterProvider router={router} />
      <ToastLayer />
    </>
  )
}

/**
 * Toasts render as a direct child of <body>, outside #root, like the drawer's portal. Inside #root
 * they would be trapped under any open sheet: #root is its own stacking context (index.css), so
 * sonner's z-index (999999999) would only count within it while the sheet sits above it at z-50,
 * and the sheet also makes #root `inert` (components/ui/drawer.tsx). Out here a toast raised while
 * a sheet is open (the update prompt now, validation / AI errors / Undo later) stays on top,
 * tappable, and readable by VoiceOver. Base UI leaves the toaster's aria-live region visible
 * to assistive tech when it hides the rest of the page behind a modal.
 */
function ToastLayer() {
  return createPortal(
    <Toaster
      position="top-center"
      offset={{ top: 'calc(var(--safe-top) + 12px)' }}
      mobileOffset={{ top: 'calc(var(--safe-top) + 8px)', left: '12px', right: '12px' }}
      className="font-sans!"
      toastOptions={{
        classNames: {
          toast: 'cn-toast rounded-2xl! text-[0.9375rem]! shadow-lg!',
          title: 'font-semibold!',
          description: 'text-sm! text-muted-foreground!',
          actionButton:
            'h-10! rounded-full! bg-primary! px-4! text-sm! font-semibold! text-primary-foreground!',
        },
      }}
    />,
    document.body,
  )
}
