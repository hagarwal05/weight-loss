import { useId, useState } from 'react'
import { Eye, EyeOff, KeyRound, ShieldCheck, Trash2 } from 'lucide-react'
import { AI_KEY_STORAGE_COPY, AI_SENT_DATA_COPY, type AiProviderPreset } from '@/ai'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { userMessage } from './addMeal'
import { firstSentence } from './format'
import { Notice } from './Notice'
import { removeProviderKey, saveProviderKey } from './runtime'

/** Providers whose free tier needs an explicit "I understand" before the first key (Gemini: data use). */
const NEEDS_ACK = new Set(['gemini'])

export interface KeyEntryProps {
  preset: AiProviderPreset
  hasKey: boolean
  unreadable: boolean
  masked: string | undefined
  /** Called after a key is saved or removed, so the card can switch the provider on/off sensibly. */
  onChanged(change: 'saved' | 'removed'): void
}

/**
 * Paste, save and remove one provider's key. Before the first key it shows what is sent where
 * (D7 disclosures) and, for Gemini, asks for a one-tap acknowledgement. The pasted text is cleared the
 * moment it is saved; afterwards only the last four characters are ever shown.
 */
export function KeyEntry({ preset, hasKey, unreadable, masked, onChanged }: KeyEntryProps) {
  const id = preset.config.id
  const fieldId = useId()
  const errorId = useId()
  const [value, setValue] = useState('')
  const [reveal, setReveal] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [ack, setAck] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState<string | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const ackId = useId()

  const needsAck = NEEDS_ACK.has(id) && !hasKey
  const showField = !hasKey || replacing
  const canSave = value.trim() !== '' && !saving && (!needsAck || ack)

  const save = async () => {
    if (!canSave) return
    setSaving(true)
    setError(null)
    const result = await saveProviderKey(id, value)
    setSaving(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    setValue('')
    setReveal(false)
    setReplacing(false)
    setJustSaved(result.masked)
    onChanged('saved')
  }

  const remove = async () => {
    setRemoving(true)
    setRemoveError(null)
    try {
      await removeProviderKey(id)
    } catch (err) {
      setRemoveError(userMessage(err, "Couldn't remove the key. Please try again."))
      setRemoving(false)
      return
    }
    setRemoving(false)
    setConfirmingRemove(false)
    setJustSaved(null)
    setReplacing(false)
    setAck(false)
    onChanged('removed')
  }

  const lead = firstSentence(preset.privacy)
  const moreOfPrivacy = preset.privacy.slice(lead.length).trim()

  return (
    <div className="flex flex-col gap-3">
      {!hasKey ? (
        <div className="flex flex-col gap-2 text-sm text-foreground/85" data-testid={`disclosure-${id}`}>
          <Notice icon={ShieldCheck}>
            <p className="font-medium">Before you paste a key</p>
            <p className="mt-1">{lead}</p>
            <p className="mt-1">Only the meal photo or text you send leaves this phone. Never your weight or name.</p>
            <details className="mt-1">
              <summary className="min-h-11 cursor-pointer py-2.5 font-medium select-none">More about privacy</summary>
              <div className="flex flex-col gap-2 pb-1">
                {moreOfPrivacy ? <p>{moreOfPrivacy}</p> : null}
                <p>{AI_SENT_DATA_COPY}</p>
                <p>{AI_KEY_STORAGE_COPY}</p>
              </div>
            </details>
          </Notice>
        </div>
      ) : null}

      {hasKey && !replacing ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl border bg-card px-[16px] py-[12px]">
          <p className="flex items-center gap-2 text-base">
            <KeyRound aria-hidden="true" className="size-[20px] shrink-0 text-muted-foreground" />
            <span className="font-medium">Key saved</span>
            <span className="metric font-mono text-base" data-testid={`key-mask-${id}`}>
              {masked ?? '••••'}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => setReplacing(true)}>
              Replace key
            </Button>
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => setConfirmingRemove(true)}>
              <Trash2 aria-hidden="true" />
              Remove key
            </Button>
          </div>
        </div>
      ) : null}

      {hasKey && !replacing && justSaved ? (
        <p role="status" className="text-sm text-muted-foreground">
          Saved. It is encrypted on this phone and not included in backups.
        </p>
      ) : null}

      {unreadable && !hasKey ? (
        <Notice icon={KeyRound} tone="warm" alert>
          The key saved here can't be read any more (the phone's storage was reset). Paste it again below.
        </Notice>
      ) : null}

      {showField ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={fieldId} className="text-base font-medium">
            {hasKey ? 'New key' : 'Paste your key'}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={fieldId}
              type={reveal ? 'text' : 'password'}
              value={value}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              data-1p-ignore
              data-lpignore="true"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              placeholder="Paste it here"
              onChange={(event) => {
                setValue(event.target.value)
                if (error) setError(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void save()
                }
              }}
              className="h-12 flex-1 rounded-xl px-3"
            />
            <Button
              variant="outline"
              size="icon-lg"
              aria-label={reveal ? 'Hide what I pasted' : 'Show what I pasted'}
              aria-pressed={reveal}
              onClick={() => setReveal((current) => !current)}
            >
              {reveal ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </Button>
          </div>
          {error ? (
            <p id={errorId} role="alert" className="text-sm text-foreground">
              {error}
            </p>
          ) : null}
          {needsAck ? (
            <label className="flex min-h-11 items-start gap-3 rounded-2xl border bg-card px-3 py-2.5">
              <Checkbox checked={ack} onCheckedChange={(next) => setAck(next === true)} className="mt-1" aria-labelledby={ackId} />
              <span id={ackId} className="text-base">
                I understand Google may use what I send on the free tier, and I will not send anything sensitive.
              </span>
            </label>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="lg" disabled={!canSave} onClick={() => void save()}>
              {saving ? 'Saving…' : hasKey ? 'Save new key' : 'Save key'}
            </Button>
            {replacing ? (
              <Button
                variant="ghost"
                size="lg"
                onClick={() => {
                  setReplacing(false)
                  setValue('')
                  setError(null)
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      <Dialog open={confirmingRemove} onOpenChange={(next) => (removing ? undefined : setConfirmingRemove(next))}>
        <DialogContent className="text-base">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">Remove the {preset.config.label} key?</DialogTitle>
            <DialogDescription className="text-base">It is erased from this phone. To use {preset.config.label} again you will paste a key again.</DialogDescription>
          </DialogHeader>
          {removeError ? (
            <p role="alert" className="text-base">
              {removeError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" size="lg" disabled={removing} onClick={() => setConfirmingRemove(false)}>
              Keep it
            </Button>
            <Button size="lg" disabled={removing} onClick={() => void remove()}>
              {removing ? 'Removing…' : 'Remove key'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
