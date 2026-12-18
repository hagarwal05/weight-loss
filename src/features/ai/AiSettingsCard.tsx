import { useEffect, useRef, useState } from 'react'
import { Lock, Sparkles, Trash2 } from 'lucide-react'
import { PAID_PRESETS, presetFor, resolveProviders, type AiProviderPreset } from '@/ai'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SettingsCard } from '@/features/settings/SettingsCard'
import { userMessage } from './addMeal'
import { Notice } from './Notice'
import { ProviderPanel } from './ProviderPanel'
import { computeReadiness, consumeAiCardFocus, removeAllKeys, useAiCardFocusPending, useAiConfigState, useKeyStatus } from './runtime'

function PaidRow({ preset }: { preset: AiProviderPreset }) {
  return (
    <li className="flex min-h-14 items-center gap-3 rounded-2xl border bg-muted/40 px-[16px] py-2 opacity-70">
      <Lock aria-hidden="true" className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{preset.config.label}</span>
        <span className="block text-sm text-muted-foreground">Paid - not used automatically</span>
      </span>
    </li>
  )
}

function RemoveAllKeys({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await removeAllKeys()
      setOpen(false)
    } catch (err) {
      setError(userMessage(err, "Couldn't remove the keys. Please try again."))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button variant="outline" size="lg" className="self-start" disabled={disabled} onClick={() => setOpen(true)}>
        <Trash2 aria-hidden="true" />
        Remove all keys
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return
          setOpen(next)
          if (!next) setError(null)
        }}
      >
        <DialogContent className="text-base">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">Remove every saved key?</DialogTitle>
            <DialogDescription className="text-base">
              Your keys are erased from this phone. Your meals and weigh-ins are not touched, and you can paste a key again any time.
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-base">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" size="lg" onClick={() => setOpen(false)}>
              Keep them
            </Button>
            <Button size="lg" disabled={busy} onClick={() => void confirm()}>
              {busy ? 'Removing…' : 'Remove all keys'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * AI provider & keys (REPORT §8.1 You tab, §5, DECISIONS D6/D7): providers in priority order with
 * on/off, per-provider key, models and a connection test. Everything is free-tier only; the card
 * explains what is sent where before the first key is saved.
 */
export function AiSettingsCard() {
  const { config, loading } = useAiConfigState()
  const keys = useKeyStatus()
  const pendingFocus = useAiCardFocusPending()
  const [openId, setOpenId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const cardRef = useRef<HTMLDivElement>(null)

  const resolved = resolveProviders(config)
  const readiness = computeReadiness(config, keys)
  const readyIds = readiness.providers.map((provider) => provider.id)

  // Sheets that need a key send the user here: scroll to the card and open the first provider
  // that still has no key (Gemini on a fresh install).
  useEffect(() => {
    if (!pendingFocus || loading || keys.loading) return
    const target = resolved.find((provider) => !keys.has[provider.id] && provider.id !== 'custom') ?? resolved[0]
    if (target) setOpenId(target.id)
    consumeAiCardFocus()
    // Not cancelled in a cleanup: consuming the request re-renders this card, which would cancel it.
    requestAnimationFrame(() => cardRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }))
  }, [pendingFocus, loading, keys, resolved])

  const anyKey = Object.values(keys.has).some(Boolean)
  let summary: string
  if (keys.loading || loading) summary = 'Checking…'
  else if (readiness.providers.length === 0) summary = anyKey ? 'A key is saved but not switched on yet.' : 'Not set up yet. Everything else works without it.'
  else summary = `Ready: ${readiness.providers.map((provider) => provider.label).join(', then ')}.`

  return (
    <div ref={cardRef} id="ai-settings" className="scroll-mt-4">
      <SettingsCard
        id="ai"
        icon={Sparkles}
        title="AI meal estimates"
        description="Photo and Describe use a free AI key you paste here. It is optional, costs nothing, and stays on this phone."
      >
        <p role="status" className="text-base font-medium" data-testid="ai-summary">
          {summary}
        </p>

        {keys.extractable ? (
          <Notice icon={Lock} tone="warm">
            This browser could not lock your key to this device, so it is encrypted with a key that can be read back. Treat it as less private, and remove it if you share this phone.
          </Notice>
        ) : null}

        {/* Providers are tried in this order; arrows reorder without dragging. */}
        <ol className="flex flex-col gap-3" aria-label="AI providers, in the order they are tried">
          {resolved.map((provider, index) => {
            const preset = presetFor(provider.id)
            if (!preset) return null
            return (
              <ProviderPanel
                key={provider.id}
                preset={preset}
                resolved={provider}
                config={config}
                index={index}
                count={resolved.length}
                keys={keys}
                readyIds={readyIds}
                open={openId === provider.id}
                onToggle={() => setOpenId(openId === provider.id ? null : provider.id)}
                announce={setMessage}
              />
            )
          })}
        </ol>

        {PAID_PRESETS.length > 0 ? (
          <ul className="flex flex-col gap-2" aria-label="Paid providers">
            {PAID_PRESETS.map((preset) => (
              <PaidRow key={preset.config.id} preset={preset} />
            ))}
          </ul>
        ) : null}

        <p className="text-sm text-muted-foreground">
          If the first provider hits its free limit, the next one switched on is tried. A provider that could cost money is never used automatically.
        </p>

        <RemoveAllKeys disabled={!anyKey && !Object.values(keys.unreadable).some(Boolean)} />

        <p className="sr-only" aria-live="polite" data-testid="ai-announce">
          {message}
        </p>
      </SettingsCard>
    </div>
  )
}
