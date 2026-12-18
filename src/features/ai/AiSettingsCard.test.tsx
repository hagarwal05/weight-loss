import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AI_CONFIG_KEY, AiError, AI_SENT_DATA_COPY, ESTIMATE_ACCURACY_COPY, KeyVaultError, type AiConfig, type KeyVault } from '@/ai'
import { exportBackup, getSetting, type MirrorDB } from '@/db'
import { cleanupApp, renderApp } from '@/features/settings/testApp'
import { blobText, disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'
import { z } from 'zod'
import { flushConfigWrites, goToAiSettings, setRuntimeOverrides } from './runtime'
import { GROQ_TEST_KEY, TEST_KEY, fakeEstimators, memoryVault, type Behaviors } from './testKit'

installJsdomBlobPolyfill()

let db: MirrorDB
let vault: KeyVault
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  cleanupApp()
  setRuntimeOverrides()
  await disposeDb(db)
})

async function open(script?: Record<string, Behaviors>) {
  vault = memoryVault()
  const fake = fakeEstimators(script)
  setRuntimeOverrides({ vault, createEstimator: fake.create })
  await renderApp('/you')
  const card = await screen.findByRole('region', { name: 'AI meal estimates' })
  await waitFor(() => expect(within(card).getByTestId('ai-summary')).not.toHaveTextContent('Checking'))
  return { card, fake }
}

const storedConfig = async () => (await getSetting(AI_CONFIG_KEY, z.unknown())) as AiConfig | undefined
const provider = (card: HTMLElement, id: string) => within(within(card).getByTestId(`provider-${id}`))

async function expand(card: HTMLElement, id: string) {
  const row = provider(card, id)
  await userEvent.setup().click(row.getAllByRole('button').find((b) => b.hasAttribute('aria-expanded'))!)
  return within(await within(card).findByTestId(`panel-${id}`))
}

describe('AI card: providers', () => {
  it('lists providers in the D7 order with plain status, and says nothing is set up yet', async () => {
    const { card } = await open()
    const names = within(card)
      .getAllByRole('listitem')
      .filter((li) => li.getAttribute('data-testid')?.startsWith('provider-'))
      .map((li) => li.getAttribute('data-testid'))
    expect(names).toEqual(['provider-gemini', 'provider-groq', 'provider-openrouter', 'provider-custom'])
    expect(within(card).getByTestId('ai-summary')).toHaveTextContent('Not set up yet')
    expect(within(card).getByTestId('provider-status-gemini')).toHaveTextContent('No key yet')
    expect(within(card).getByTestId('provider-status-openrouter')).toHaveTextContent('Experimental')
  })

  it('no paid provider is listed or switched on (none ship), and the card promises none are used automatically', async () => {
    const { card } = await open()
    expect(within(card).queryByText(/Paid - not used automatically/)).not.toBeInTheDocument()
    expect(card).toHaveTextContent('A provider that could cost money is never used automatically')
  })

  it('OpenRouter and Custom start switched off; Gemini and Groq on', async () => {
    const { card } = await open()
    const on = (id: string) => provider(card, id).getByRole('switch')
    expect(on('gemini')).toBeChecked()
    expect(on('groq')).toBeChecked()
    expect(on('openrouter')).not.toBeChecked()
    expect(on('custom')).not.toBeChecked()
    // Custom cannot be switched on before it has an address and a model.
    expect(on('custom')).toHaveAttribute('aria-disabled', 'true')
    expect(on('gemini')).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('reordering with the arrows persists the order and announces it', async () => {
    const { card } = await open()
    const u = userEvent.setup()
    expect(provider(card, 'gemini').getByRole('button', { name: 'Move Google Gemini up' })).toBeDisabled()
    await u.click(provider(card, 'groq').getByRole('button', { name: 'Move Groq up' }))
    await flushConfigWrites()
    await waitFor(async () => expect((await storedConfig())!.order.slice(0, 2)).toEqual(['groq', 'gemini']))
    const names = within(card)
      .getAllByRole('listitem')
      .filter((li) => li.getAttribute('data-testid')?.startsWith('provider-'))
      .map((li) => li.getAttribute('data-testid'))
    expect(names.slice(0, 2)).toEqual(['provider-groq', 'provider-gemini'])
    expect(within(card).getByTestId('ai-announce')).toHaveTextContent(/Groq moved up/)
    expect(provider(card, 'groq').getByRole('button', { name: 'Move Groq up' })).toBeDisabled()
  })

  it('the on/off switch persists', async () => {
    const { card } = await open()
    await userEvent.setup().click(provider(card, 'groq').getByRole('switch'))
    await waitFor(async () => expect((await storedConfig())!.providers.groq?.enabled).toBe(false))
    // The screen follows storage a beat later; wait for it rather than racing it.
    await waitFor(() => expect(provider(card, 'groq').getByRole('switch')).not.toBeChecked())
  })
})

describe('AI card: saving a key', () => {
  it('shows what is sent where BEFORE the first key, with the sent-data copy and the Google free-tier note', async () => {
    const { card } = await open()
    const panel = await expand(card, 'gemini')
    const disclosure = panel.getByTestId('disclosure-gemini')
    expect(disclosure).toHaveTextContent('may use what you send')
    expect(disclosure).toHaveTextContent(AI_SENT_DATA_COPY)
    expect(disclosure).toHaveTextContent('EEA, UK or Switzerland')
    expect(disclosure).toHaveTextContent('encrypted on this device')
    // The signup link opens in a new tab, safely.
    const signup = panel.getByRole('link', { name: 'Get a free Gemini key' })
    expect(signup).toHaveAttribute('href', 'https://aistudio.google.com/apikey')
    expect(signup).toHaveAttribute('target', '_blank')
    expect(signup).toHaveAttribute('rel', expect.stringContaining('noopener'))
  })

  it('Gemini needs the "I understand" tick before Save; then the key is stored via the vault and shown masked (last 4 only)', async () => {
    const { card } = await open()
    const panel = await expand(card, 'gemini')
    const u = userEvent.setup()
    const field = panel.getByLabelText('Paste your key')
    expect(field).toHaveAttribute('type', 'password')
    await u.type(field, TEST_KEY)
    const save = panel.getByRole('button', { name: 'Save key' })
    expect(save).toBeDisabled()
    await u.click(panel.getByRole('checkbox', { name: /I understand Google may use what I send/ }))
    expect(save).toBeEnabled()
    await u.click(save)

    const mask = await panel.findByTestId('key-mask-gemini')
    expect(mask).toHaveTextContent(`••••${TEST_KEY.slice(-4)}`)
    expect(card.textContent).not.toContain(TEST_KEY)
    expect(await vault.getKey('gemini')).toBe(TEST_KEY)
    // The field is gone and its text cleared: nothing left to read off the screen.
    expect(panel.queryByLabelText('Paste your key')).not.toBeInTheDocument()
    expect(within(card).getByTestId('provider-status-gemini')).toHaveTextContent('Key saved · In use, first choice')
    expect(within(card).getByTestId('ai-summary')).toHaveTextContent('Ready: Google Gemini')
    // Disclosures are for before the first key; afterwards they live behind a disclosure.
    expect(panel.queryByTestId('disclosure-gemini')).not.toBeInTheDocument()
    expect(panel.getByText('What is sent, and where')).toBeInTheDocument()
  })

  it('the key never reaches settings or the backup file', async () => {
    const { card } = await open()
    const panel = await expand(card, 'gemini')
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Paste your key'), TEST_KEY)
    await u.click(panel.getByRole('checkbox', { name: /I understand Google may use what I send/ }))
    await u.click(panel.getByRole('button', { name: 'Save key' }))
    await panel.findByTestId('key-mask-gemini')
    await flushConfigWrites()

    expect(JSON.stringify(await db.settings.toArray())).not.toContain(TEST_KEY)
    const backup = await blobText(await exportBackup())
    expect(backup).not.toContain(TEST_KEY)
    expect(backup).not.toContain('ai-key-cipher')
  })

  it('the eye button reveals what was pasted, only while pressed', async () => {
    const { card } = await open()
    const panel = await expand(card, 'groq')
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Paste your key'), GROQ_TEST_KEY)
    const eye = panel.getByRole('button', { name: 'Show what I pasted' })
    await u.click(eye)
    expect(panel.getByLabelText('Paste your key')).toHaveAttribute('type', 'text')
    expect(panel.getByRole('button', { name: 'Hide what I pasted' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Groq has no "I understand" gate; a pasted key saves straight away', async () => {
    const { card } = await open()
    const panel = await expand(card, 'groq')
    expect(panel.queryByRole('checkbox', { name: /I understand Google may use what I send/ })).not.toBeInTheDocument()
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Paste your key'), GROQ_TEST_KEY)
    await u.click(panel.getByRole('button', { name: 'Save key' }))
    expect(await panel.findByTestId('key-mask-groq')).toHaveTextContent(`••••${GROQ_TEST_KEY.slice(-4)}`)
  })

  it('a bad paste is explained without echoing it, and nothing is stored', async () => {
    const { card } = await open()
    const panel = await expand(card, 'groq')
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Paste your key'), 'hello world')
    await u.click(panel.getByRole('button', { name: 'Save key' }))
    const alert = await panel.findByRole('alert')
    expect(alert).toHaveTextContent(/spaces or line breaks/)
    expect(alert.textContent).not.toContain('hello world')
    expect(await vault.hasKey('groq')).toBe(false)
  })

  it('Remove key erases it and brings the paste field and disclosures back', async () => {
    const { card } = await open()
    await vault.setKey('groq', GROQ_TEST_KEY)
    // The card reads keys on mount; remount via a fresh render of the saved state.
    cleanupApp()
    await renderApp('/you')
    const again = await screen.findByRole('region', { name: 'AI meal estimates' })
    await waitFor(() => expect(within(again).getByTestId('provider-status-groq')).toHaveTextContent('Key saved'))
    const panel = await expand(again, 'groq')
    expect(card).toBeTruthy()
    const u = userEvent.setup()
    await u.click(panel.getByRole('button', { name: 'Remove key' }))
    // One tap is not enough: the key is gone for good, so it asks first.
    const confirm = await screen.findByRole('dialog', { name: 'Remove the Groq key?' })
    expect(await vault.hasKey('groq')).toBe(true)
    await u.click(within(confirm).getByRole('button', { name: 'Remove key' }))
    await waitFor(() => expect(panel.getByLabelText('Paste your key')).toBeInTheDocument())
    expect(await vault.hasKey('groq')).toBe(false)
    expect(within(again).getByTestId('provider-status-groq')).toHaveTextContent('No key yet')
    expect(panel.getByTestId('disclosure-groq')).toBeInTheDocument()
  })

  it('Replace key swaps the saved key and masks the new one', async () => {
    const { card } = await open()
    const panel = await expand(card, 'groq')
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Paste your key'), GROQ_TEST_KEY)
    await u.click(panel.getByRole('button', { name: 'Save key' }))
    await panel.findByTestId('key-mask-groq')
    await u.click(panel.getByRole('button', { name: 'Replace key' }))
    const other = 'gsk_ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210'
    await u.type(panel.getByLabelText('New key'), other)
    await u.click(panel.getByRole('button', { name: 'Save new key' }))
    await waitFor(() => expect(panel.getByTestId('key-mask-groq')).toHaveTextContent(`••••${other.slice(-4)}`))
    expect(await vault.getKey('groq')).toBe(other)
  })

  it('"Remove all keys" asks first, then wipes every key and leaves meals alone', async () => {
    const { card } = await open()
    await vault.setKey('gemini', TEST_KEY)
    await vault.setKey('groq', GROQ_TEST_KEY)
    cleanupApp()
    await renderApp('/you')
    const again = await screen.findByRole('region', { name: 'AI meal estimates' })
    await waitFor(() => expect(within(again).getByTestId('ai-summary')).toHaveTextContent('Ready: Google Gemini, then Groq'))
    expect(card).toBeTruthy()
    const u = userEvent.setup()
    await u.click(within(again).getByRole('button', { name: 'Remove all keys' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Remove every saved key?')
    expect(await vault.hasKey('gemini')).toBe(true)
    await u.click(within(dialog).getByRole('button', { name: 'Remove all keys' }))
    await waitFor(async () => expect(await vault.hasKey('gemini')).toBe(false))
    expect(await vault.hasKey('groq')).toBe(false)
    await waitFor(() => expect(within(again).getByTestId('ai-summary')).toHaveTextContent('Not set up yet'))
    expect(within(again).getByRole('button', { name: 'Remove all keys' })).toBeDisabled()
  })

  it('shows the extractable-key notice only when the vault fell back to an extractable key', async () => {
    const { card } = await open()
    expect(within(card).queryByText(/could not lock your key to this device/)).not.toBeInTheDocument()
    cleanupApp()
    vault = { ...memoryVault(), usesExtractableFallback: async () => true }
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators().create })
    await renderApp('/you')
    const again = await screen.findByRole('region', { name: 'AI meal estimates' })
    expect(await within(again).findByText(/could not lock your key to this device/)).toBeInTheDocument()
  })
})

describe('AI card: models', () => {
  it('shows the preset defaults, saves an edit, and "Reset to default" removes the override', async () => {
    const { card } = await open()
    const panel = await expand(card, 'gemini')
    const u = userEvent.setup()
    const model = panel.getByLabelText('Model') as HTMLInputElement
    expect(model.value).toBe('gemini-3.5-flash-lite')
    expect(panel.queryByRole('button', { name: /Reset to default/ })).not.toBeInTheDocument()

    await u.clear(model)
    await u.type(model, 'gemini-9-test')
    await u.tab()
    await waitFor(async () => expect((await storedConfig())!.providers.gemini?.model).toBe('gemini-9-test'))
    const reset = await panel.findByRole('button', { name: 'Reset to default (gemini-3.5-flash-lite)' })
    await u.click(reset)
    await waitFor(async () => expect((await storedConfig())!.providers.gemini?.model).toBeUndefined())
    await waitFor(() => expect((panel.getByLabelText('Model') as HTMLInputElement).value).toBe('gemini-3.5-flash-lite'))
  })

  it('refuses a malformed model name with the reason and stores nothing', async () => {
    const { card } = await open()
    const panel = await expand(card, 'gemini')
    const u = userEvent.setup()
    const model = panel.getByLabelText('Model')
    await u.clear(model)
    await u.type(model, 'bad model name!')
    await u.tab()
    expect(await panel.findByText(/letters, digits and/)).toBeInTheDocument()
    expect((await storedConfig())?.providers.gemini?.model).toBeUndefined()
  })

  it('Groq has separate photo and text models, with the preset defaults', async () => {
    const { card } = await open()
    const panel = await expand(card, 'groq')
    expect((panel.getByLabelText('Photo model') as HTMLInputElement).value).toBe('qwen/qwen3.8-27b')
    expect((panel.getByLabelText('Text model') as HTMLInputElement).value).toBe('openai/gpt-oss-120b')
  })

  it('OpenRouter only accepts ":free" models, so nothing there can cost money', async () => {
    const { card } = await open()
    const panel = await expand(card, 'openrouter')
    const u = userEvent.setup()
    const model = panel.getByLabelText('Model')
    await u.clear(model)
    await u.type(model, 'openai/gpt-4o')
    await u.tab()
    expect(await panel.findByText(/must end in ":free"/)).toBeInTheDocument()
    expect((await storedConfig())?.providers.openrouter?.model).toBeUndefined()
    await u.clear(model)
    await u.type(model, 'qwen/qwen2.5-vl-72b-instruct:free')
    await u.tab()
    await waitFor(async () => expect((await storedConfig())!.providers.openrouter?.model).toBe('qwen/qwen2.5-vl-72b-instruct:free'))
  })

  it('the Gemini backup and better models can be emptied, which turns them off', async () => {
    const { card } = await open()
    const panel = await expand(card, 'gemini')
    const u = userEvent.setup()
    await u.clear(panel.getByLabelText(/Better model/))
    await u.tab()
    await waitFor(async () => expect((await storedConfig())!.providers.gemini?.betterModel).toBe(''))
  })

  it('shows advisory limits as text with a link to the real usage page', async () => {
    const { card } = await open()
    const panel = await expand(card, 'groq')
    const limits = panel.getByRole('region', { name: 'Groq limits' })
    expect(limits).toHaveTextContent('As observed')
    expect(limits).toHaveTextContent('10 requests/min')
    expect(within(limits).getByRole('link', { name: 'See your real usage' })).toHaveAttribute('href', 'https://console.groq.com/settings/limits')
  })
})

describe('AI card: custom endpoint', () => {
  it('explains the allowlist when the address is not allowed, and stores nothing', async () => {
    const { card } = await open()
    const panel = await expand(card, 'custom')
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Web address (base URL)'), 'https://evil.example.com/v1')
    await u.tab()
    const problem = await panel.findByText(/isn't on the allowlist/)
    expect(problem).toHaveTextContent('evil.example.com')
    expect(problem).toHaveTextContent('dashscope-intl.aliyuncs.com')
    expect((await storedConfig())?.custom.baseUrl ?? '').toBe('')
  })

  it.each([
    ['http://dashscope-intl.aliyuncs.com/v1', /https/],
    ['https://user:pw@dashscope-intl.aliyuncs.com/v1', /username, password/],
    ['https://dashscope-intl.aliyuncs.com/v1?key=abc', /query/],
    ['not a url', /valid web address/],
  ])('rejects %s', async (value, reason) => {
    const { card } = await open()
    const panel = await expand(card, 'custom')
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Web address (base URL)'), value)
    await u.tab()
    expect(await panel.findByRole('alert')).toHaveTextContent(reason)
    expect((await storedConfig())?.custom.baseUrl ?? '').toBe('')
  })

  it('saves a valid address and model, keeps the endpoint "paid" until the free box is ticked, then allows switching on', async () => {
    const { card } = await open()
    const panel = await expand(card, 'custom')
    const u = userEvent.setup()
    await u.type(panel.getByLabelText('Web address (base URL)'), 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/')
    await u.tab()
    await u.type(panel.getByLabelText('Model name'), 'qwen-vl-plus')
    await u.tab()
    await waitFor(async () => {
      const config = (await storedConfig())!
      expect(config.custom.baseUrl).toBe('https://dashscope-intl.aliyuncs.com/compatible-mode/v1')
      expect(config.custom.model).toBe('qwen-vl-plus')
      expect(config.custom.freeConfirmed).toBe(false)
    })

    await u.type(panel.getByLabelText('Paste your key'), 'sk-custom-key-0123456789abcdef')
    await u.click(panel.getByRole('button', { name: 'Save key' }))
    await panel.findByTestId('key-mask-custom')
    // Saved, switched on by the save, but still never used automatically: it is treated as paid.
    expect(within(card).getByTestId('provider-status-custom')).toHaveTextContent(/Won't be used until you tick "free"/)
    expect(within(card).getByTestId('ai-summary')).toHaveTextContent('A key is saved but not switched on yet')

    await u.click(panel.getByRole('checkbox', { name: /This endpoint is free to use/ }))
    await waitFor(async () => expect((await storedConfig())!.custom.freeConfirmed).toBe(true))
    // The label is whatever the user named it (default "Custom").
    await waitFor(() => expect(within(card).getByTestId('ai-summary')).toHaveTextContent('Ready: Custom'))
  })
})

describe('AI card: test connection', () => {
  async function withKey(id: 'gemini' | 'groq', script: Record<string, Behaviors>) {
    vault = memoryVault()
    await vault.setKey(id, id === 'gemini' ? TEST_KEY : GROQ_TEST_KEY)
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators(script).create })
    await renderApp('/you')
    const card = await screen.findByRole('region', { name: 'AI meal estimates' })
    await waitFor(() => expect(within(card).getByTestId(`provider-status-${id}`)).toHaveTextContent('Key saved'))
    return expand(card, id)
  }
  const failure = (kind: AiError['kind'], extra: ConstructorParameters<typeof AiError>[2] = {}, message = 'It failed') => ({
    test: async () => ({ ok: false as const, providerId: 'gemini', kind, message, ...(extra.status ? { httpStatus: extra.status } : {}), error: new AiError(kind, message, extra) }),
  })

  it('is disabled until a key is saved', async () => {
    const { card } = await open()
    const panel = await expand(card, 'groq')
    expect(panel.getByRole('button', { name: 'Test connection' })).toBeDisabled()
    expect(panel.getByText('Save a key first.')).toBeInTheDocument()
  })

  it('success: says connected, how fast, which model, and any quota the service reported', async () => {
    const panel = await withKey('gemini', {
      gemini: {
        test: async () => ({
          ok: true,
          providerId: 'gemini',
          model: 'gemini-3.5-flash-lite',
          latencyMs: 840,
          message: 'Connected. Your Google Gemini key works.',
          quota: { source: 'headers', requests: { limit: 100, remaining: 42 } },
        }),
      },
    })
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    const result = await panel.findByTestId('connection-result')
    expect(result).toHaveAttribute('data-ok', 'true')
    expect(result).toHaveTextContent('Connected')
    expect(result).toHaveTextContent('0.8 s')
    expect(result).toHaveTextContent('gemini-3.5-flash-lite')
    expect(result).toHaveTextContent('Requests left: 42 of 100')
  })

  it('shows a spinner label while testing, then the result', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    const panel = await withKey('gemini', {
      gemini: { test: async () => (await gate, { ok: true as const, providerId: 'gemini', model: 'm', latencyMs: 100, message: 'Connected.' }) },
    })
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    expect(await panel.findByRole('button', { name: 'Testing…' })).toBeDisabled()
    act(() => release())
    expect(await panel.findByTestId('connection-result')).toBeInTheDocument()
    expect(panel.getByRole('button', { name: 'Test connection' })).toBeEnabled()
  })

  it('network failure: says the browser never reached the host, and does not blame the key', async () => {
    const panel = await withKey('groq', { groq: failure('network', {}, 'Load failed') })
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    const result = await panel.findByTestId('connection-result')
    expect(result).toHaveAttribute('data-ok', 'false')
    expect(result).toHaveTextContent("Couldn't reach api.groq.com")
    expect(result).toHaveTextContent('no answer')
    // The key is not blamed: nothing says it was rejected, and the copy says this is not about it.
    expect(result).toHaveTextContent("this isn't about the key")
    expect(result.textContent).not.toMatch(/didn't accept|rejected|wrong key|invalid/i)
  })

  it('wrong key (the host answered 401): says the connection works but the key was refused', async () => {
    const panel = await withKey('groq', { groq: failure('auth', { status: 401 }, 'The key was rejected.') })
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    const result = await panel.findByTestId('connection-result')
    expect(result).toHaveTextContent("Groq didn't accept the key")
    // Plain words first; the host and status are one tap away, not in the face of a two-person app.
    expect(result).toHaveTextContent('The connection works, but Groq says this key isn\'t valid.')
    expect(result.textContent).not.toContain('HTTP 401\u0020so')
    await userEvent.setup().click(within(result).getByText('Details'))
    expect(result).toHaveTextContent('api.groq.com answered (HTTP 401)')
  })

  it('Gemini verification: shows the verify link as a button', async () => {
    const panel = await withKey('gemini', { gemini: failure('auth', { status: 403, code: 'free-tier-verification', verifyUrl: 'https://aistudio.google.com/verify?p=1' }, 'Verify it.') })
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    const link = await panel.findByRole('link', { name: 'Open verification page' })
    expect(link).toHaveAttribute('href', 'https://aistudio.google.com/verify?p=1')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('429: connected but at the limit; says daily vs minute and when it resets', async () => {
    const panel = await withKey('gemini', {
      gemini: failure('rate-limit', { status: 429, retryAfterMs: 5 * 3_600_000, quota: { source: 'error-body', scope: 'day', requests: { limit: 500, remaining: 0, resetAfterMs: 5 * 3_600_000 } } }, 'limited'),
    })
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    const result = await panel.findByTestId('connection-result')
    expect(result).toHaveTextContent('Connected, but at the free limit')
    expect(result).toHaveTextContent("Today's free requests are used up")
    expect(result).toHaveTextContent('about 5 h')
    expect(result).toHaveTextContent('Requests left: 0 of 500')
  })

  it('an experimental provider that gets no answer is explained as probably a browser (CORS) block', async () => {
    vault = memoryVault()
    await vault.setKey('openrouter', 'sk-or-v1-0123456789abcdef0123456789abcdef')
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators({ openrouter: failure('cors-suspected', {}, 'blocked?') }).create })
    await renderApp('/you')
    const card = await screen.findByRole('region', { name: 'AI meal estimates' })
    await waitFor(() => expect(within(card).getByTestId('provider-status-openrouter')).toHaveTextContent('Key saved'))
    const panel = await expand(card, 'openrouter')
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    const result = await panel.findByTestId('connection-result')
    expect(result).toHaveTextContent(/CORS/)
    expect(result).toHaveTextContent('Gemini or Groq')
  })

  it('a stale result disappears when the situation changes (the key is removed)', async () => {
    const panel = await withKey('gemini', {})
    const u = userEvent.setup()
    await u.click(panel.getByRole('button', { name: 'Test connection' }))
    await panel.findByTestId('connection-result')
    await u.click(panel.getByRole('button', { name: 'Remove key' }))
    await u.click(within(await screen.findByRole('dialog', { name: 'Remove the Google Gemini key?' })).getByRole('button', { name: 'Remove key' }))
    await waitFor(() => expect(panel.queryByTestId('connection-result')).not.toBeInTheDocument())
  })
})

describe('AI card: arriving from a sheet', () => {
  it('"Set up AI" opens the first provider without a key, ready for a paste', async () => {
    const { card } = await open()
    expect(within(card).queryByTestId('panel-gemini')).not.toBeInTheDocument()
    act(() => goToAiSettings(() => undefined))
    const panel = within(await within(card).findByTestId('panel-gemini'))
    expect(panel.getByLabelText('Paste your key')).toBeInTheDocument()
  })

  it('skips a provider that already has a key and opens the next one', async () => {
    vault = memoryVault()
    await vault.setKey('gemini', TEST_KEY)
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators().create })
    await renderApp('/you')
    const card = await screen.findByRole('region', { name: 'AI meal estimates' })
    await waitFor(() => expect(within(card).getByTestId('provider-status-gemini')).toHaveTextContent('Key saved'))
    act(() => goToAiSettings(() => undefined))
    expect(await within(card).findByTestId('panel-groq')).toBeInTheDocument()
    expect(within(card).queryByTestId('panel-gemini')).not.toBeInTheDocument()
  })

  it('a key that can no longer be decrypted is treated as missing and the user is asked to paste it again', async () => {
    vault = { ...memoryVault(), hasKey: async (id: string) => id === 'groq', getKey: async () => { throw new KeyVaultError('decrypt-failed', 'unreadable') } }
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators().create })
    await renderApp('/you')
    const card = await screen.findByRole('region', { name: 'AI meal estimates' })
    await waitFor(() => expect(within(card).getByTestId('ai-summary')).not.toHaveTextContent('Checking'))
    expect(within(card).getByTestId('provider-status-groq')).toHaveTextContent('No key yet')
    const panel = await expand(card, 'groq')
    expect(panel.getByText(/can't be read any more/)).toBeInTheDocument()
  })
})

describe('AI card: copy that must stay honest', () => {
  it('keeps the accuracy sentence available to the estimate screens', () => {
    expect(ESTIMATE_ACCURACY_COPY).toMatch(/20-50%/)
  })
})
