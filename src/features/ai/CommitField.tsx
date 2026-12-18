import { useEffect, useId, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface CommitFieldProps {
  label: string
  /** The saved value shown when the field is not being edited. */
  value: string
  /** Validate a trimmed, non-committed value; return a plain-language problem or null. */
  validate?: (text: string) => string | null
  /** Save. Return a message to show it as the field's error (e.g. the config layer refused it). */
  onCommit: (text: string) => Promise<string | null | void> | void
  placeholder?: string
  hint?: string
  /** Shown as a "Reset to default" button when set. */
  resetLabel?: string
  onReset?: () => void
  disabled?: boolean
  inputMode?: 'text' | 'url'
}

/**
 * A text field that saves when you leave it (or press Return), and only if it is valid: a bad value
 * shows its reason under the field and never reaches storage. A visible label, always.
 */
export function CommitField({ label, value, validate, onCommit, placeholder, hint, resetLabel, onReset, disabled, inputMode = 'text' }: CommitFieldProps) {
  const id = useId()
  const [text, setText] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const editing = useRef(false)

  // Follow the saved value, unless the user is mid-edit.
  useEffect(() => {
    if (!editing.current) {
      setText(value)
      setError(null)
    }
  }, [value])

  const commit = async () => {
    editing.current = false
    const next = text.trim()
    if (next === value.trim()) {
      setText(value)
      setError(null)
      return
    }
    const problem = next === '' ? null : (validate?.(next) ?? null)
    if (problem) {
      setError(problem)
      return
    }
    const refused = await onCommit(next)
    if (typeof refused === 'string' && refused) setError(refused)
    else setError(null)
  }

  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium">
        {label}
      </label>
      <Input
        id={id}
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onFocus={() => {
          editing.current = true
        }}
        onChange={(event) => {
          setText(event.target.value)
          if (error) setError(null)
        }}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
        }}
        className={cn('h-12 rounded-xl px-3', error && 'border-destructive')}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-foreground">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {resetLabel && onReset ? (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-full px-1 text-sm font-medium text-brand-ink underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/60"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {resetLabel}
        </button>
      ) : null}
    </div>
  )
}
