import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { NumberField, parseDecimal, sanitizeDecimal } from './NumberField'

function Harness({ initial = '', onValue, ...props }: { initial?: string; onValue?: (v: string) => void } & Partial<React.ComponentProps<typeof NumberField>>) {
  const [value, setValue] = useState(initial)
  return (
    <NumberField
      label="Weight"
      unit="kg"
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next)
        onValue?.(next)
      }}
    />
  )
}

describe('parseDecimal / sanitizeDecimal', () => {
  it('reads a comma as the decimal mark', () => {
    expect(parseDecimal('81,4')).toBe(81.4)
    expect(parseDecimal('81.4')).toBe(81.4)
    expect(parseDecimal(' 80 ')).toBe(80)
  })

  it('rejects text that is not a number', () => {
    expect(parseDecimal('')).toBeNull()
    expect(parseDecimal('.')).toBeNull()
    expect(parseDecimal('8a')).toBeNull()
    expect(parseDecimal('1.2.3')).toBeNull()
    expect(parseDecimal('-5')).toBeNull()
  })

  it('keeps one decimal mark, converts comma to dot, strips letters', () => {
    expect(sanitizeDecimal('81,4')).toBe('81.4')
    expect(sanitizeDecimal('8,1,4')).toBe('8.14')
    expect(sanitizeDecimal('abc80.5kg')).toBe('80.5')
  })
})

describe('NumberField', () => {
  it('is a decimal-keyboard input with a visible label', () => {
    render(<Harness initial="80.0" />)
    const input = screen.getByLabelText('Weight', { selector: 'input' })
    expect(input).toHaveAttribute('inputmode', 'decimal')
    expect(input).toHaveValue('80.0')
    expect(screen.getByText('kg')).toBeVisible()
  })

  it('accepts a comma decimal and reports it with a dot', async () => {
    const onValue = vi.fn()
    render(<Harness onValue={onValue} />)
    await userEvent.setup().type(screen.getByLabelText('Weight', { selector: 'input' }), '81,4')
    expect(onValue).toHaveBeenLastCalledWith('81.4')
    expect(screen.getByLabelText('Weight', { selector: 'input' })).toHaveValue('81.4')
  })

  it('steps by the given amount without float noise, and clamps to min and max', async () => {
    const user = userEvent.setup()
    render(<Harness initial="80.0" step={0.1} min={79.9} max={80.1} />)
    const input = screen.getByLabelText('Weight', { selector: 'input' })
    await user.click(screen.getByRole('button', { name: 'Increase Weight' }))
    expect(input).toHaveValue('80.1')
    expect(screen.getByRole('button', { name: 'Increase Weight' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Decrease Weight' }))
    await user.click(screen.getByRole('button', { name: 'Decrease Weight' }))
    expect(input).toHaveValue('79.9')
    expect(screen.getByRole('button', { name: 'Decrease Weight' })).toBeDisabled()
  })

  it('starts the steppers from the seed when the field is empty', async () => {
    render(<Harness seed={70} step={0.5} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Increase Weight' }))
    expect(screen.getByLabelText('Weight', { selector: 'input' })).toHaveValue('70.5')
  })

  it('links a hint to the input and flags it invalid', () => {
    render(<Harness initial="5" hint="Enter a weight between 20 and 650 kg." invalid />)
    const input = screen.getByLabelText('Weight', { selector: 'input' })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('Enter a weight between 20 and 650 kg.')
  })

  it('announces a validation message as an alert, but leaves a plain hint quiet', () => {
    const { rerender } = render(<NumberField label="Weight" value="5" onChange={() => undefined} hint="You're at 80.0 kg now." />)
    expect(screen.queryByRole('alert')).toBeNull()
    // The same field flipping to an error must be announced, not just restyled.
    rerender(<NumberField label="Weight" value="5" onChange={() => undefined} hint="Enter a weight between 20 and 650 kg." invalid />)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a weight between 20 and 650 kg.')
  })

  describe('a prefill that arrives after the field has focus', () => {
    const input = () => screen.getByLabelText('Weight', { selector: 'input' }) as HTMLInputElement

    it('is selected, so typing replaces it instead of landing after it', () => {
      const { rerender } = render(<NumberField label="Weight" value="" onChange={() => undefined} />)
      act(() => input().focus())
      rerender(<NumberField label="Weight" value="80.7" onChange={() => undefined} />)
      expect([input().selectionStart, input().selectionEnd]).toEqual([0, 4])
    })

    it('is not selected over something the user has already typed', async () => {
      const user = userEvent.setup()
      const { rerender } = render(<NumberField label="Weight" value="" onChange={() => undefined} />)
      await user.click(input())
      await user.keyboard('7')
      rerender(<NumberField label="Weight" value="80.7" onChange={() => undefined} />)
      expect(input().selectionStart).toBe(input().selectionEnd)
    })

    it('is not selected when the field does not have focus', () => {
      const { rerender } = render(<NumberField label="Weight" value="" onChange={() => undefined} />)
      rerender(<NumberField label="Weight" value="80.7" onChange={() => undefined} />)
      expect(input().selectionStart).toBe(input().selectionEnd)
    })
  })
})
