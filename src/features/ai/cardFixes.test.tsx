import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AiConfig, KeyVault } from '@/ai'
import { DbError, type MirrorDB } from '@/db'
import { cleanupApp, renderApp } from '@/features/settings/testApp'
import { disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'
import { setRuntimeOverrides, updateAiConfig } from './runtime'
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

async function openCard(keys: ('gemini' | 'groq')[], script?: Record<string, Behaviors>, wrap?: (v: KeyVault) => KeyVault) {
  const base = memoryVault()
  for (const id of keys) await base.setKey(id, id === 'gemini' ? TEST_KEY : GROQ_TEST_KEY)
  vault = wrap ? wrap(base) : base
  setRuntimeOverrides({ vault, createEstimator: fakeEstimators(script).create })
  await renderApp('/you')
  const card = await screen.findByRole('region', { name: 'AI meal estimates' })
  await waitFor(() => expect(within(card).getByTestId('ai-summary')).not.toHaveTextContent('Checking'))
  return card
}

async function expand(card: HTMLElement, id: string) {
  const row = within(within(card).getByTestId(`provider-${id}`))
  await userEvent.setup().click(row.getAllByRole('button').find((b) => b.hasAttribute('aria-expanded'))!)
  return within(await within(card).findByTestId(`panel-${id}`))
}

describe('Test connection result', () => {
  it('disappears when the key is replaced, so "Connected" never describes a key that is gone', async () => {
    const card = await openCard(['groq'])
    const panel = await expand(card, 'groq')
    const u = userEvent.setup()
    await u.click(panel.getByRole('button', { name: 'Test connection' }))
    await panel.findByTestId('connection-result')
    await u.click(panel.getByRole('button', { name: 'Replace key' }))
    await u.type(panel.getByLabelText('New key'), 'gsk_ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210')
    await u.click(panel.getByRole('button', { name: 'Save new key' }))
    await waitFor(() => expect(panel.getByTestId('key-mask-groq')).toHaveTextContent('3210'))
    expect(panel.queryByTestId('connection-result')).not.toBeInTheDocument()
  })

  it('disappears when the model name changes', async () => {
    const card = await openCard(['groq'])
    const panel = await expand(card, 'groq')
    const u = userEvent.setup()
    await u.click(panel.getByRole('button', { name: 'Test connection' }))
    await panel.findByTestId('connection-result')
    const model = panel.getByLabelText('Text model')
    await u.clear(model)
    await u.type(model, 'openai/gpt-oss-20b')
    await u.tab()
    await waitFor(() => expect(panel.queryByTestId('connection-result')).not.toBeInTheDocument())
  })

  it('says "Connected" once, in plain words, without the host or status code up front', async () => {
    const card = await openCard(['groq'])
    const panel = await expand(card, 'groq')
    await userEvent.setup().click(panel.getByRole('button', { name: 'Test connection' }))
    const result = await panel.findByTestId('connection-result')
    expect(result.textContent?.match(/Connected/g)).toHaveLength(1)
    expect(result).toHaveTextContent('Your Groq key works.')
  })
})

describe('a custom endpoint that might charge money', () => {
  it('cannot be tested until it is confirmed free, and says why', async () => {
    const card = await openCard([])
    await updateAiConfig((config: AiConfig) => ({
      ...config,
      providers: { ...config.providers, custom: { enabled: true } },
      custom: { baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-plus', label: 'Qwen', freeConfirmed: false },
    }))
    await vault.setKey('custom', 'sk-custom-key-0123456789abcdef')
    // Re-render so the card reads the key just stored behind its back.
    cleanupApp()
    await renderApp('/you')
    const again = await screen.findByRole('region', { name: 'AI meal estimates' })
    await waitFor(() => expect(within(again).getByTestId('provider-status-custom')).toHaveTextContent('Key saved'))
    expect(card).toBeTruthy()
    const panel = await expand(again, 'custom')
    expect(panel.getByRole('button', { name: 'Test connection' })).toBeDisabled()
    expect(panel.getByText(/Tick "This endpoint is free" first/)).toBeInTheDocument()
    await userEvent.setup().click(panel.getByRole('checkbox', { name: /This endpoint is free to use/ }))
    await waitFor(() => expect(panel.getByRole('button', { name: 'Test connection' })).toBeEnabled())
  })
})

describe('provider rows without a key', () => {
  it('do not read as working: the switch says it is waiting for a key', async () => {
    const card = await openCard([])
    const gemini = within(within(card).getByTestId('provider-gemini'))
    expect(gemini.getByText('Waiting for a key')).toBeInTheDocument()
    expect(gemini.queryByText('On')).not.toBeInTheDocument()
  })

  it('show On once a key is saved', async () => {
    const card = await openCard(['groq'])
    const groq = within(within(card).getByTestId('provider-groq'))
    expect(groq.getByText('On')).toBeInTheDocument()
  })
})

describe('Gemini acknowledgement', () => {
  it('is named by the sentence the user is agreeing to, not by "I understand"', async () => {
    const card = await openCard([])
    const panel = await expand(card, 'gemini')
    const box = panel.getByRole('checkbox', { name: /Google may use what I send on the free tier/ })
    expect(box).toBeInTheDocument()
  })

  it('the privacy notice leads with the short version, with the rest behind "More about privacy"', async () => {
    const card = await openCard([])
    const panel = await expand(card, 'gemini')
    const disclosure = panel.getByTestId('disclosure-gemini')
    const more = within(disclosure).getByText('More about privacy').closest('details')!
    expect(more).not.toHaveAttribute('open')
    expect(disclosure).toHaveTextContent('Google may use what you send')
    // Still all there for anyone who opens it.
    expect(more).toHaveTextContent('EEA, UK or Switzerland')
    expect(more).toHaveTextContent('encrypted on this device')
  })
})

describe('removing keys', () => {
  it('"Remove key" asks first and "Keep it" changes nothing', async () => {
    const card = await openCard(['groq'])
    const panel = await expand(card, 'groq')
    const u = userEvent.setup()
    await u.click(panel.getByRole('button', { name: 'Remove key' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove the Groq key?' })
    await u.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Remove the Groq key?' })).not.toBeInTheDocument())
    expect(await vault.hasKey('groq')).toBe(true)
  })

  it('a storage failure while removing is shown, not swallowed, and the key is still listed as saved', async () => {
    const card = await openCard(['groq'], undefined, (base) => ({
      ...base,
      removeKey: async () => {
        throw new DbError('quota')
      },
    }))
    const panel = await expand(card, 'groq')
    const u = userEvent.setup()
    await u.click(panel.getByRole('button', { name: 'Remove key' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove the Groq key?' })
    await u.click(within(dialog).getByRole('button', { name: 'Remove key' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/out of storage space/)
    expect(await vault.hasKey('groq')).toBe(true)
  })

  it('a failure while removing every key is shown in the dialog', async () => {
    const card = await openCard(['gemini'], undefined, (base) => ({
      ...base,
      wipe: async () => {
        throw new DbError('closed')
      },
    }))
    const u = userEvent.setup()
    await u.click(within(card).getByRole('button', { name: 'Remove all keys' }))
    const dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Remove all keys' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/updated in another window/)
    await act(async () => undefined)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
