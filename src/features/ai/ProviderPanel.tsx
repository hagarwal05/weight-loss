import { useId, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ExternalLink, Gauge, Info, TriangleAlert } from 'lucide-react'
import { AI_SENT_DATA_COPY, validateCustomBaseUrl, type AiConfig, type AiProviderConfig, type AiProviderPreset } from '@/ai'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { CommitField } from './CommitField'
import { KeyEntry } from './KeyEntry'
import { Notice } from './Notice'
import { TestConnection } from './TestConnection'
import {
  hostOf,
  moveProvider,
  setCustomField,
  setCustomFree,
  setOverride,
  setProviderEnabled,
  validateFreeModelName,
  validateModelName,
  type OverrideKey,
} from './configEdits'
import { updateAiConfig, type KeyStatus } from './runtime'

/** Runs a config edit and turns a refusal (bad custom URL, storage error) into a message for the field. */
async function saveConfig(change: (config: AiConfig) => AiConfig): Promise<string | null> {
  try {
    await updateAiConfig(change)
    return null
  } catch (error) {
    return error instanceof Error && error.message ? error.message : "That didn't save. Please try again."
  }
}

const SIGNUP_LABEL: Record<string, string> = {
  gemini: 'Get a free Gemini key',
  groq: 'Get a free Groq key',
  openrouter: 'Get a free OpenRouter key',
  custom: 'Open setup help',
}

function ExternalLinkButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 self-start rounded-3xl border bg-card px-[20px] py-2 text-center text-base font-medium outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 dark:bg-input/30"
    >
      <ExternalLink aria-hidden="true" className="size-4" />
      {children}
    </a>
  )
}

/** One editable model name. Saved values equal to the preset default are stored as "no override". */
function ModelField({
  label,
  hint,
  overrideKey,
  providerId,
  current,
  defaultValue,
  validate,
  emptyMeans,
}: {
  label: string
  hint?: string
  overrideKey: OverrideKey
  providerId: string
  current: string
  defaultValue: string
  validate: (text: string) => string | null
  /** 'default': an empty box restores the default. 'off': an empty box turns the feature off. */
  emptyMeans: 'default' | 'off'
}) {
  const reset = () => void saveConfig((config) => setOverride(config, providerId, overrideKey, undefined))
  return (
    <CommitField
      label={label}
      value={current}
      hint={hint}
      validate={validate}
      placeholder={defaultValue || 'Off'}
      onCommit={(text) =>
        saveConfig((config) => {
          if (text === defaultValue) return setOverride(config, providerId, overrideKey, undefined)
          if (text === '') return setOverride(config, providerId, overrideKey, emptyMeans === 'off' ? '' : undefined)
          return setOverride(config, providerId, overrideKey, text)
        })
      }
      {...(current !== defaultValue ? { resetLabel: defaultValue ? `Reset to default (${defaultValue})` : 'Reset to default', onReset: reset } : {})}
    />
  )
}

function ModelFields({ preset, resolved }: { preset: AiProviderPreset; resolved: AiProviderConfig }) {
  const id = resolved.id
  const base = preset.config
  const note = 'Model names change every few months. If a photo stops working, update the name here.'
  if (id === 'gemini') {
    return (
      <div className="flex flex-col gap-4">
        <ModelField label="Model" hint={note} overrideKey="model" providerId={id} current={resolved.model} defaultValue={base.model} validate={validateModelName} emptyMeans="default" />
        <ModelField
          label="Backup free model"
          hint="Tried automatically if the main model is rate-limited. Leave empty to turn off."
          overrideKey="fallbackModel"
          providerId={id}
          current={resolved.fallbackModel ?? ''}
          defaultValue={base.fallbackModel ?? ''}
          validate={validateModelName}
          emptyMeans="off"
        />
        <ModelField
          label="Better model (only when you tap)"
          hint="Used by the Re-analyze button. Its free daily limit is small. Leave empty to hide the button."
          overrideKey="betterModel"
          providerId={id}
          current={resolved.betterModel ?? ''}
          defaultValue={base.betterModel ?? ''}
          validate={validateModelName}
          emptyMeans="off"
        />
      </div>
    )
  }
  if (id === 'groq') {
    return (
      <div className="flex flex-col gap-4">
        <ModelField label="Photo model" hint={note} overrideKey="visionModel" providerId={id} current={resolved.visionModel ?? resolved.model} defaultValue={base.visionModel ?? base.model} validate={validateModelName} emptyMeans="default" />
        <ModelField label="Text model" overrideKey="textModel" providerId={id} current={resolved.textModel ?? resolved.model} defaultValue={base.textModel ?? base.model} validate={validateModelName} emptyMeans="default" />
      </div>
    )
  }
  if (id === 'openrouter') {
    return (
      <ModelField
        label="Model"
        hint='Must end in ":free" (or be "openrouter/free"), so nothing here can ever cost money.'
        overrideKey="model"
        providerId={id}
        current={resolved.model}
        defaultValue={base.model}
        validate={validateFreeModelName}
        emptyMeans="default"
      />
    )
  }
  return null
}

function CustomFields({ config, resolved }: { config: AiConfig; resolved: AiProviderConfig }) {
  const freeId = useId()
  const host = hostOf(resolved.baseUrl)
  return (
    <div className="flex flex-col gap-4">
      <CommitField
        label="Web address (base URL)"
        value={config.custom.baseUrl}
        inputMode="url"
        placeholder="https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
        hint="Must start with https:// and be a host this app is allowed to contact."
        validate={(text) => {
          const check = validateCustomBaseUrl(text)
          return check.ok ? null : check.reason
        }}
        onCommit={(text) => saveConfig((current) => setCustomField(current, 'baseUrl', text))}
      />
      <CommitField
        label="Model name"
        value={config.custom.model}
        placeholder="qwen-vl-plus"
        validate={validateModelName}
        onCommit={(text) => saveConfig((current) => setCustomField(current, 'model', text))}
      />
      <CommitField
        label="Name (optional)"
        value={config.custom.label}
        placeholder="Qwen"
        validate={(text) => (text.length > 40 ? 'Keep the name under 40 characters.' : null)}
        onCommit={(text) => saveConfig((current) => setCustomField(current, 'label', text || 'Custom'))}
      />
      <div className="flex flex-col gap-2 rounded-2xl border bg-card px-[16px] py-[12px]">
        <label htmlFor={freeId} className="flex min-h-11 cursor-pointer items-start gap-3">
          <Checkbox
            id={freeId}
            checked={config.custom.freeConfirmed}
            onCheckedChange={(next) => void saveConfig((current) => setCustomFree(current, next === true))}
            className="mt-1"
          />
          <span className="text-base font-medium">This endpoint is free to use{host ? ` (${host})` : ''}</span>
        </label>
        <p className="text-sm text-muted-foreground">
          Mirror can't tell whether a service charges you, so a custom endpoint counts as paid. Nothing is sent to it, not even Test connection, until you tick this. Only tick it if you know no money can be spent.
        </p>
      </div>
    </div>
  )
}

export interface ProviderPanelProps {
  preset: AiProviderPreset
  resolved: AiProviderConfig
  config: AiConfig
  index: number
  count: number
  keys: KeyStatus
  /** Ids that an automatic request would use, in order. */
  readyIds: readonly string[]
  open: boolean
  onToggle(): void
  announce(message: string): void
}

export function ProviderPanel({ preset, resolved, config, index, count, keys, readyIds, open, onToggle, announce }: ProviderPanelProps) {
  const id = resolved.id
  const panelId = useId()
  const hasKey = keys.has[id] === true
  const customReady = id !== 'custom' || (resolved.baseUrl !== '' && resolved.model !== '')
  const enabled = resolved.enabled
  const readyRank = readyIds.indexOf(id)

  let status: string
  if (!hasKey) status = preset.config.experimental ? 'No key yet · Experimental' : 'No key yet'
  else if (id === 'custom' && resolved.paid) status = "Key saved · Won't be used until you tick \"free\""
  else if (!customReady) status = 'Key saved · Add a web address and model'
  else if (!enabled) status = 'Key saved · Off'
  else status = readyRank === 0 ? 'Key saved · In use, first choice' : 'Key saved · In use, backup'

  const switchLabel = `Use ${resolved.label}`
  const onMove = (direction: 'up' | 'down') => {
    void saveConfig((current) => moveProvider(current, id, direction)).then((problem) => {
      if (!problem) announce(`${resolved.label} moved ${direction === 'up' ? 'up' : 'down'} to position ${index + (direction === 'up' ? 0 : 2)} of ${count}.`)
    })
  }

  return (
    <li className="rounded-2xl border bg-card" data-testid={`provider-${id}`}>
      <div className="flex flex-col p-[8px]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted"
        >
          <span aria-hidden="true" className="flex size-[28px] shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-ink">
            {index + 1}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{resolved.label}</span>
            <span className="block text-sm text-muted-foreground" data-testid={`provider-status-${id}`}>
              {status}
            </span>
          </span>
          <ChevronDown aria-hidden="true" className={cn('size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={`Move ${resolved.label} up`}
              disabled={index === 0}
              onClick={() => onMove('up')}
              className="flex size-[44px] items-center justify-center rounded-full outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 disabled:opacity-30"
            >
              <ArrowUp aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              aria-label={`Move ${resolved.label} down`}
              disabled={index === count - 1}
              onClick={() => onMove('down')}
              className="flex size-[44px] items-center justify-center rounded-full outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 disabled:opacity-30"
            >
              <ArrowDown aria-hidden="true" className="size-5" />
            </button>
          </div>
          <div className="flex min-h-11 items-center gap-3">
            <span aria-hidden="true" className="text-base font-medium text-muted-foreground">
              {!hasKey ? 'Waiting for a key' : enabled ? 'On' : 'Off'}
            </span>
            {/* The base switch is 32 px wide; scaled up for thumbs, with room left for the scaling. */}
            <Switch
              checked={enabled}
              disabled={!customReady}
              aria-label={switchLabel}
              onCheckedChange={(next) => void saveConfig((current) => setProviderEnabled(current, id, next))}
              className={cn('mr-2 ml-2 origin-right scale-[1.35]', !hasKey && 'opacity-50')}
            />
          </div>
        </div>
      </div>

      {open ? (
        <div id={panelId} className="flex flex-col gap-5 border-t px-[16px] py-[16px]" data-testid={`panel-${id}`}>
          <div className="flex flex-col gap-2">
            <p className="text-base [overflow-wrap:anywhere]">{preset.keyHint}</p>
            <ExternalLinkButton href={preset.signupUrl}>{SIGNUP_LABEL[id] ?? 'Get a key'}</ExternalLinkButton>
          </div>

          {preset.config.experimental ? (
            <Notice icon={TriangleAlert} tone="warm">
              {preset.notes ?? 'Experimental: use Test connection to see whether it works from this app.'}
            </Notice>
          ) : preset.notes ? (
            <Notice icon={Info}>{preset.notes}</Notice>
          ) : null}

          {id === 'custom' ? <CustomFields config={config} resolved={resolved} /> : null}

          <KeyEntry
            preset={preset}
            hasKey={hasKey}
            unreadable={keys.unreadable[id] === true}
            masked={keys.masks[id]}
            onChanged={(change) => {
              // A freshly saved key means the user wants it used; switching it on spares a second trip.
              if (change === 'saved' && !enabled && customReady) void saveConfig((current) => setProviderEnabled(current, id, true))
            }}
          />

          {id !== 'custom' ? <ModelFields preset={preset} resolved={resolved} /> : null}

          <TestConnection
            providerId={id}
            ready={hasKey && customReady && !resolved.paid}
            fingerprint={`${keys.masks[id] ?? ''}|${resolved.model}|${resolved.visionModel ?? ''}|${resolved.textModel ?? ''}|${resolved.baseUrl}`}
            blockedReason={
              !hasKey ? 'Save a key first.' : !customReady ? 'Add the web address and model name first.' : resolved.paid ? 'Tick "This endpoint is free" first. Nothing is sent to a service that might charge you.' : undefined
            }
            context={{ label: resolved.label, host: hostOf(resolved.baseUrl), experimental: resolved.experimental === true }}
          />

          <section aria-label={`${resolved.label} limits`} className="flex flex-col gap-2 rounded-2xl bg-muted/60 p-[16px]">
            <h4 className="flex items-center gap-2 font-semibold">
              <Gauge aria-hidden="true" className="size-4" />
              Free limits (advisory)
            </h4>
            <p className="text-base text-foreground/85">{preset.limits}</p>
            {preset.usageUrl ? (
              <a href={preset.usageUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 self-start text-base font-medium text-brand-ink underline underline-offset-4">
                <ExternalLink aria-hidden="true" className="size-4" />
                See your real usage
              </a>
            ) : null}
          </section>

          {hasKey ? (
            <details className="rounded-2xl border px-[16px] py-1">
              <summary className="min-h-11 cursor-pointer py-2.5 text-base font-medium select-none">What is sent, and where</summary>
              <div className="flex flex-col gap-2 pb-3 text-base text-muted-foreground">
                <p>{preset.privacy}</p>
                <p>{AI_SENT_DATA_COPY}</p>
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
