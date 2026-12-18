import { useState } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { closeSheet } from '@/app/sheets'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { useAppState } from '@/app/state/useAppState'
import {
  ACCESSORIES,
  AvatarView,
  BACKGROUNDS,
  CLOTHING_COLORS,
  DEFAULT_AVATAR_CONFIG,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  SKIN_TONES,
  sanitizeLook,
  type AvatarLook,
  type BodyBase,
  type ChoiceOption,
  type ColorOption,
} from '@/avatar'
import { BODY_TEMPLATES } from '@/avatar/body/templates'
import { Button } from '@/components/ui/button'
import { avatarRepo, toDbError, useLiveState } from '@/db'
import { cn } from '@/lib/utils'
import { useNow } from '@/lib/useNow'
import { HeroBackdrop, backdropSwatch } from './HeroBackdrop'
import { heroPeriod } from './period'
import { OptionRow } from './OptionRow'
import { useLargeText } from './useLargeText'

/** Plain-words labels for the three body bases (REPORT §8.4); the ids are what the db stores. */
export const BODY_BASE_LABELS: Record<BodyBase, string> = {
  'belly-forward': 'Carries weight around the middle',
  'hip-forward': 'Carries weight around the hips',
  neutral: 'In between',
}

/** Order shown: the two real shapes first, the blend last. */
const BODY_BASE_ORDER: readonly BodyBase[] = ['belly-forward', 'hip-forward', 'neutral']

/** Figure height inside the preview and the window it is cropped to: head to hips, so the face stays big without eating the sheet. */
const PREVIEW_FIGURE_HEIGHT = 288
const PREVIEW_WINDOW_HEIGHT = 184
/** At large text the sticky preview would leave room for a single option row, so it shrinks. */
const PREVIEW_FIGURE_HEIGHT_LARGE = 180
const PREVIEW_WINDOW_HEIGHT_LARGE = 112
const NEUTRAL_BMI = 22

const gradient = (option: ColorOption): string => `linear-gradient(135deg, ${option.base} 55%, ${option.shadow} 55%)`

/**
 * Avatar editor (REPORT §8.4, §4.3). A sticky live preview at your current BMI with a neutral
 * mood (so you judge the look, not the mood), then one scrolling row per category. Everything is a
 * draft: Done saves the look through avatarRepo, Cancel (or swiping the sheet away) discards it.
 */
export function AvatarEditorSheet(_props: Record<string, never>) {
  const app = useAppState()
  const now = useNow()
  const large = useLargeText()
  // The draft is the stored look plus the user's edits. Reading the stored row through its own
  // loading flag (not useAvatarConfig's silent defaults) means Done can never save defaults over a
  // look that simply hadn't loaded yet; and saving only the edited fields leaves the rest alone.
  const stored = useLiveState(() => avatarRepo.get(), [], DEFAULT_AVATAR_CONFIG)
  const [edits, setEdits] = useState<Partial<AvatarLook>>({})
  const draft: AvatarLook = { ...sanitizeLook(stored.data.look), ...edits }
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof AvatarLook>(key: K, value: AvatarLook[K]) => setEdits((current) => ({ ...current, [key]: value }))

  // Until the hip-forward template is authored, every body base draws the same figure.
  const bodyBaseNote = !BODY_TEMPLATES['hip-forward']
  const backdrop = BACKGROUNDS.find((option) => option.id === draft.background)

  const save = async () => {
    if (saving || stored.loading) return
    setSaving(true)
    try {
      await avatarRepo.patch({ look: edits })
      closeSheet()
    } catch (error) {
      setSaving(false)
      toast.error("Couldn't save your avatar.", { description: toDbError(error, 'use').message })
    }
  }

  const choiceRow = (label: string, key: 'hairStyle' | 'facialHair' | 'accessory' | 'hat', options: readonly ChoiceOption[]) => (
    <OptionRow
      label={label}
      value={options.find((option) => option.id === draft[key])?.label ?? ''}
      options={options.map((option) => ({ id: option.id, label: option.label }))}
      selected={draft[key]}
      onSelect={(id) => set(key, id)}
      ready={!stored.loading}
    />
  )

  const swatchRow = (label: string, key: 'skinTone' | 'hairColor' | 'clothingColor', options: readonly ColorOption[]) => (
    <OptionRow
      label={label}
      value={options.find((option) => option.id === draft[key])?.label ?? ''}
      options={options.map((option) => ({ id: option.id, label: option.label, swatch: gradient(option) }))}
      selected={draft[key]}
      onSelect={(id) => set(key, id)}
      swatches
      ready={!stored.loading}
    />
  )

  return (
    <SheetFrame
      title="Edit avatar"
      description={large ? undefined : "Pick a look. You'll see it change right here."}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" size="lg" onClick={closeSheet} disabled={saving}>
            Cancel
          </Button>
          <Button size="lg" onClick={save} disabled={saving || stored.loading}>
            Done
          </Button>
        </div>
      }
    >
      <div className="sticky top-0 z-10 -mx-5 bg-popover px-5 pt-1 pb-2">
        <HeroBackdrop
          panel
          background={draft.background}
          period={heroPeriod(now.getHours())}
          className="flex justify-center overflow-hidden rounded-3xl pt-3 ring-1 ring-foreground/10"
          style={{ height: large ? PREVIEW_WINDOW_HEIGHT_LARGE : PREVIEW_WINDOW_HEIGHT }}
        >
          <AvatarView
            bmi={app.params.bmi ?? NEUTRAL_BMI}
            m={0}
            look={{ ...draft, background: 'default' }}
            settings={app.avatar.settings}
            height={large ? PREVIEW_FIGURE_HEIGHT_LARGE : PREVIEW_FIGURE_HEIGHT}
            title="Preview of your avatar"
          />
        </HeroBackdrop>
      </div>

      <div className="flex flex-col gap-4 pt-2">
        {swatchRow('Skin', 'skinTone', SKIN_TONES)}
        {choiceRow('Hair', 'hairStyle', HAIR_STYLES)}
        {swatchRow('Hair colour', 'hairColor', HAIR_COLORS)}
        {choiceRow('Facial hair', 'facialHair', FACIAL_HAIR)}
        {choiceRow('Glasses', 'accessory', ACCESSORIES)}
        {choiceRow('Hat', 'hat', HATS)}
        {swatchRow('Outfit colour', 'clothingColor', CLOTHING_COLORS)}

        <fieldset className="min-w-0">
          <legend className="mb-1.5 font-display text-base font-bold">Body base</legend>
          <div className="flex flex-col gap-2">
            {BODY_BASE_ORDER.map((base) => {
              const on = draft.bodyBase === base
              return (
                <button
                  key={base}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set('bodyBase', base)}
                  className={cn(
                    'flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-4 py-2 text-left font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-[0.99]',
                    on ? 'border-foreground bg-foreground text-background' : 'bg-card',
                  )}
                >
                  <span>{BODY_BASE_LABELS[base]}</span>
                  {on ? <Check aria-hidden="true" className="size-5 shrink-0" strokeWidth={2.6} /> : null}
                </button>
              )
            })}
          </div>
          {bodyBaseNote ? (
            <p className="mt-1.5 text-sm text-muted-foreground">More body shapes are on the way; for now all three look alike.</p>
          ) : null}
        </fieldset>

        <OptionRow
          label="Background"
          value={backdrop?.label ?? ''}
          options={BACKGROUNDS.map((option) => ({
            id: option.id,
            label: option.label,
            swatch: option.stops
              ? backdropSwatch(option.id, option.stops)
              : 'conic-gradient(from 0deg, #FDE7D3, #E5F3DF, #D9E7FA, #E9DDF6, #FDE7D3)',
          }))}
          selected={draft.background}
          onSelect={(id) => set('background', id)}
          swatches
          ready={!stored.loading}
        />
      </div>
    </SheetFrame>
  )
}
