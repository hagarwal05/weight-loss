import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { closeSheet, type AvatarEditorTab } from '@/app/sheets'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { useAppState } from '@/app/state/useAppState'
import {
  ACCESSORIES,
  AvatarView,
  BACKGROUNDS,
  BUILD_LIMIT,
  BUILD_STEP,
  CHEST_SHAPES,
  CLOTHING_COLORS,
  DEFAULT_AVATAR_CONFIG,
  DEFAULT_AVATAR_LOOK,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  SKIN_TONES,
  sanitizeLook,
  type AvatarLook,
  type BodyBase,
  type ChestShape,
  type ChoiceOption,
  type ColorOption,
} from '@/avatar'
import { BODY_TEMPLATES } from '@/avatar/body/templates'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { avatarRepo, toDbError, useLiveState } from '@/db'
import { cn } from '@/lib/utils'
import { useNow } from '@/lib/useNow'
import { HeroBackdrop, backdropSwatch } from './HeroBackdrop'
import { heroPeriod } from './period'
import { BodySlider, describeBuild, describeProportion } from './BodySlider'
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

/** Look tab: figure height inside the preview and the window it is cropped to (head to hips), so the face stays big without eating the sheet. */
const PREVIEW_FIGURE_HEIGHT = 288
const PREVIEW_WINDOW_HEIGHT = 184
/** At large text the sticky preview would leave room for a single option row, so it shrinks. */
const PREVIEW_FIGURE_HEIGHT_LARGE = 180
const PREVIEW_WINDOW_HEIGHT_LARGE = 112
/** Body tab: the whole figure, feet included, so you can judge height and build against the rest. */
const BODY_PREVIEW_HEIGHT = 276
/** At large text the sticky preview is small and the tab list scrolls away, so a slider block (label, hint, track) still fits under it. */
const BODY_PREVIEW_HEIGHT_LARGE = 120
const NEUTRAL_BMI = 22

/**
 * The sheet scrolls under the sticky preview, so a control that scrolls (or is focused) "into view"
 * would land behind it. Reserve the preview's height as the scroll container's scroll-padding, kept in
 * sync as the preview changes size (tab switch, large text). The container belongs to SheetFrame, so
 * this only sets one inline property on it and clears it on unmount.
 */
function useStickyScrollPadding(sticky: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const header = sticky.current
    if (!header || typeof ResizeObserver === 'undefined') return
    let scroller: HTMLElement | null = header.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    if (!scroller) return
    const target = scroller
    const sync = () => {
      target.style.scrollPaddingTop = `${header.offsetHeight}px`
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(header)
    return () => {
      observer.disconnect()
      target.style.scrollPaddingTop = ''
    }
  }, [sticky])
}

/** The Body tab's fields, in the order Reset restores them. */
const BODY_FIELDS = ['bodyBase', 'chest', 'height', 'shoulders', 'hips', 'build'] as const
/** Plain, even-handed words for the two chest drawings (the stored ids stay 'flat' and 'bust'). */
export const CHEST_LABELS: Record<ChestShape, string> = { flat: 'No bust', bust: 'Bust' }

interface SliderSpec {
  key: 'height' | 'shoulders' | 'hips' | 'build'
  label: string
  minLabel: string
  maxLabel: string
  min: number
  max: number
  step: number
  largeStep: number
  describe: (value: number) => string
  /** Not drawn while the trend is in the low range (render.ts), so it is shown stored and disabled. */
  pausable: boolean
}

const PROPORTION: Pick<SliderSpec, 'min' | 'max' | 'step' | 'largeStep'> = { min: -1, max: 1, step: 0.05, largeStep: 0.25 }
const BODY_SLIDERS: readonly SliderSpec[] = [
  { key: 'height', label: 'Height', minLabel: 'Shorter', maxLabel: 'Taller', ...PROPORTION, describe: (v) => describeProportion(v, 'shorter', 'taller'), pausable: false },
  { key: 'shoulders', label: 'Shoulders', minLabel: 'Narrower', maxLabel: 'Broader', ...PROPORTION, describe: (v) => describeProportion(v, 'narrower', 'broader'), pausable: true },
  { key: 'hips', label: 'Hips', minLabel: 'Narrower', maxLabel: 'Wider', ...PROPORTION, describe: (v) => describeProportion(v, 'narrower', 'wider'), pausable: true },
  { key: 'build', label: 'Build at your weight', minLabel: 'Slimmer', maxLabel: 'Fuller', min: -BUILD_LIMIT, max: BUILD_LIMIT, step: BUILD_STEP, largeStep: 1, describe: describeBuild, pausable: true },
]

const gradient = (option: ColorOption): string => `linear-gradient(135deg, ${option.base} 55%, ${option.shadow} 55%)`

/**
 * Avatar editor (REPORT §8.4, §4.3). A sticky live preview at your current BMI with a neutral
 * mood (so you judge the look, not the mood), then one scrolling row per category. Everything is a
 * draft: Done saves the look through avatarRepo, Cancel (or swiping the sheet away) discards it.
 */
export function AvatarEditorSheet({ tab: initialTab = 'look' }: { tab?: AvatarEditorTab }) {
  const app = useAppState()
  const [tab, setTab] = useState<AvatarEditorTab>(initialTab)
  const sticky = useRef<HTMLDivElement>(null)
  useStickyScrollPadding(sticky)
  const pauseNoteId = useId()
  // The slider being used, so the sticky header can name it and read out its value (at large text the slider's own label scrolls under the preview).
  const [active, setActive] = useState<SliderSpec['key'] | null>(null)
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

  // Until a second template is registered, every body base draws the same figure.
  const bodyBaseNote = !BODY_TEMPLATES['hip-forward']
  const backdrop = BACKGROUNDS.find((option) => option.id === draft.background)
  // Build, Shoulders and Hips are not drawn while the trend is in the low range (render.ts: one flag, the same one that
  // shows the support prompt), so the figure is never exaggerated there. The stored values stay, shown on disabled sliders.
  const lowRange = app.params.underweight
  const bodyIsDefault = BODY_FIELDS.every((key) => draft[key] === DEFAULT_AVATAR_LOOK[key])
  const resetBody = () => setEdits((current) => ({ ...current, ...Object.fromEntries(BODY_FIELDS.map((key) => [key, DEFAULT_AVATAR_LOOK[key]])) }))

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

  const bmi = app.params.bmi ?? NEUTRAL_BMI
  const settings = app.avatar.settings
  const bodyPreview = tab === 'body'
  const activeSpec = BODY_SLIDERS.find((spec) => spec.key === active)

  // The two tabs sit above the preview, so the preview is the last thing before the options and stays in view while you drag.
  // The list's own h-8 is variant-prefixed, so it is cleared the same way; the triggers are 44 px tall.
  const tabList = (
    <TabsList aria-label="Avatar editor" className="mb-2 grid w-full grid-cols-2 rounded-2xl p-1 group-data-horizontal/tabs:h-auto">
      <TabsTrigger value="look" className="min-h-11 rounded-xl text-base font-semibold">
        Look
      </TabsTrigger>
      <TabsTrigger value="body" className="min-h-11 rounded-xl text-base font-semibold">
        Body
      </TabsTrigger>
    </TabsList>
  )

  const bodyBases = (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 font-display text-base font-bold">Where you carry weight</legend>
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
  )

  return (
    <SheetFrame
      title="Edit avatar"
      description={large ? undefined : tab === 'body' ? 'Shape the body to match yours.' : "Pick a look. You'll see it change right here."}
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
      <Tabs value={tab} onValueChange={(next) => setTab(next === 'body' ? 'body' : 'look')} className="gap-0">
        {/* At large text the tabs scroll away with the content and only the preview stays: together they would fill the sheet. */}
        {large ? tabList : null}
        <div ref={sticky} className="sticky top-0 z-10 -mx-5 bg-popover px-5 pt-1 pb-2">
          {large ? null : tabList}
          <HeroBackdrop
            panel
            background={draft.background}
            period={heroPeriod(now.getHours())}
            className="flex justify-center overflow-hidden rounded-3xl pt-3 ring-1 ring-foreground/10"
            style={{ height: bodyPreview ? undefined : large ? PREVIEW_WINDOW_HEIGHT_LARGE : PREVIEW_WINDOW_HEIGHT }}
          >
            <AvatarView
              bmi={bmi}
              m={0}
              look={{ ...draft, background: 'default' }}
              settings={settings}
              lowRange={lowRange}
              height={bodyPreview ? (large ? BODY_PREVIEW_HEIGHT_LARGE : BODY_PREVIEW_HEIGHT) : large ? PREVIEW_FIGURE_HEIGHT_LARGE : PREVIEW_FIGURE_HEIGHT}
              title="Preview of your avatar"
            />
          </HeroBackdrop>
          {large && bodyPreview ? (
            <p aria-hidden="true" data-testid="active-slider" className="mt-1 min-h-[1.5em] text-center text-sm font-medium">
              {activeSpec ? `${activeSpec.label}: ${activeSpec.describe(activeSpec.key === 'build' && lowRange ? draft.build : draft[activeSpec.key])}` : ' '}
            </p>
          ) : null}
        </div>

        <TabsContent value="look" className="flex flex-col gap-4 pt-2 text-base">
          {swatchRow('Skin', 'skinTone', SKIN_TONES)}
          {choiceRow('Hair', 'hairStyle', HAIR_STYLES)}
          {swatchRow('Hair colour', 'hairColor', HAIR_COLORS)}
          {choiceRow('Facial hair', 'facialHair', FACIAL_HAIR)}
          {choiceRow('Glasses', 'accessory', ACCESSORIES)}
          {choiceRow('Hat', 'hat', HATS)}
          {swatchRow('Outfit colour', 'clothingColor', CLOTHING_COLORS)}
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
        </TabsContent>

        <TabsContent value="body" className="flex flex-col gap-5 pt-2 text-base">
          {bodyBases}

          <OptionRow
            label="Chest"
            value={CHEST_LABELS[draft.chest]}
            options={CHEST_SHAPES.map((id) => ({ id, label: CHEST_LABELS[id] }))}
            selected={draft.chest}
            onSelect={(id) => set('chest', id === 'bust' ? 'bust' : 'flat')}
            ready={!stored.loading}
          />

          {BODY_SLIDERS.map((spec) => (
            <Fragment key={spec.key}>
              <BodySlider
                label={spec.label}
                minLabel={spec.minLabel}
                maxLabel={spec.maxLabel}
                value={draft[spec.key]}
                min={spec.min}
                max={spec.max}
                step={spec.step}
                largeStep={spec.largeStep}
                onChange={(v) => set(spec.key, v)}
                describe={spec.describe}
                disabled={lowRange && spec.pausable}
                describedBy={lowRange && spec.pausable ? pauseNoteId : undefined}
                onActiveChange={(on) => setActive((current) => (on ? spec.key : current === spec.key ? null : current))}
                hint={
                  spec.key === 'build' ? (
                    <span>Does your avatar look heavier or lighter than you? Nudge this. It still changes as your weight does, and it never changes your numbers.</span>
                  ) : undefined
                }
              />
              {/* One note for the three paused sliders, read out with each of them (aria-describedby). */}
              {spec.key === 'height' && lowRange ? (
                <p id={pauseNoteId} className="rounded-2xl bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">Paused while your trend is in the low range.</span> Shoulders, Hips and Build keep what you set and come back once it is out of that range.
                </p>
              ) : null}
            </Fragment>
          ))}

          <Button type="button" variant="outline" size="lg" onClick={resetBody} disabled={bodyIsDefault} className="min-h-12 self-start">
            <RotateCcw aria-hidden="true" />
            Reset body
          </Button>
        </TabsContent>
      </Tabs>
    </SheetFrame>
  )
}
