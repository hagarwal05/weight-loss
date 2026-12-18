/**
 * The avatar "puppet" page (REPORT §11 M3): drive the figure by hand to judge the art, the morph and
 * the motion on the phone. Self-contained (no router, db or domain state); the integrator mounts it.
 */
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { fatness, health } from '@/domain/avatarScalars'
import { bmiBand } from '@/domain/bmi'
import { healthChip } from '@/domain/copy'
import { AvatarView } from './AvatarView'
import {
  BODY_BASES,
  BODY_CHANGES,
  BUILD_LIMIT,
  BUILD_STEP,
  CHEST_SHAPES,
  DEFAULT_AVATAR_LOOK,
  DEFAULT_AVATAR_SETTINGS,
  HEALTH_STYLES,
  type AvatarLook,
  type AvatarSettings,
} from './config'
import {
  ACCESSORIES,
  BACKGROUNDS,
  CLOTHING_COLORS,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  SKIN_TONES,
  type ChoiceOption,
  type ColorOption,
} from './palettes'
import { calibratedShapeBmi, describeAvatar, TWEAK_FULL_BMI } from './render'
import type { AvatarReaction } from './useAvatarMotion'
import { vitality } from './vitality'

/** Frames per second over the last second, from requestAnimationFrame. */
function useFps(): number {
  const [fps, setFps] = useState(0)
  useEffect(() => {
    let raf = 0
    let frames = 0
    let last = performance.now()
    const tick = (now: number) => {
      frames++
      if (now - last >= 1000) {
        setFps(Math.round((frames * 1000) / (now - last)))
        frames = 0
        last = now
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return fps
}

const slug = (label: string): string => label.replace(/\W+/g, '-').toLowerCase()

function Section(props: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{props.title}</h2>
      <div className="flex flex-col gap-4">{props.children}</div>
    </section>
  )
}

function Slider(props: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }): ReactElement {
  const id = `lab-${slug(props.label)}`
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <label htmlFor={id} className="font-medium">
          {props.label}
        </label>
        <output htmlFor={id} className="tabular-nums text-muted-foreground">
          {props.format(props.value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="h-11 w-full accent-[var(--brand,teal)]"
      />
    </div>
  )
}

function Segmented<T extends string>(props: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void }): ReactElement {
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{props.label}</legend>
      <div className="flex gap-1.5">
        {props.options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={props.value === o}
            onClick={() => props.onChange(o)}
            className={`min-h-11 flex-1 rounded-full border px-3 text-sm font-medium ${props.value === o ? 'border-foreground bg-foreground text-background' : 'bg-background'}`}
          >
            {o}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function Swatches(props: { label: string; value: string; options: readonly ColorOption[]; onChange: (id: string) => void }): ReactElement {
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{props.label}</legend>
      <div className="flex flex-wrap gap-2">
        {props.options.map((o) => (
          <button
            key={o.id}
            type="button"
            title={o.label}
            aria-label={o.label}
            aria-pressed={props.value === o.id}
            onClick={() => props.onChange(o.id)}
            className={`size-11 rounded-full border-2 ${props.value === o.id ? 'border-foreground ring-2 ring-foreground/30' : 'border-transparent'}`}
            style={{ background: `linear-gradient(135deg, ${o.base} 55%, ${o.shadow} 55%)` }}
          />
        ))}
      </div>
    </fieldset>
  )
}

function Choice(props: { label: string; value: string; options: readonly ChoiceOption[]; onChange: (id: string) => void }): ReactElement {
  const id = `lab-${slug(props.label)}`
  return (
    <div>
      <label className="mb-1 block font-medium" htmlFor={id}>
        {props.label}
      </label>
      <select
        id={id}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="min-h-11 w-full rounded-lg border bg-background px-3"
      >
        {props.options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

const fmt1 = (v: number) => v.toFixed(1)
const fmtSigned = (v: number) => (v > 0 ? '+' : '') + v.toFixed(2)

export function AvatarLab(): ReactElement {
  const [bmi, setBmi] = useState(25)
  const [m, setM] = useState(0)
  const [look, setLook] = useState<AvatarLook>(DEFAULT_AVATAR_LOOK)
  const [settings, setSettings] = useState<Pick<AvatarSettings, 'bodyChanges' | 'healthStyle'>>({
    bodyChanges: DEFAULT_AVATAR_SETTINGS.bodyChanges,
    healthStyle: DEFAULT_AVATAR_SETTINGS.healthStyle,
  })
  const [animate, setAnimate] = useState(true)
  const [lowRange, setLowRange] = useState(false)
  const [reaction, setReaction] = useState<AvatarReaction | null>(null)
  const fps = useFps()
  const set = <K extends keyof AvatarLook>(key: K, value: AvatarLook[K]) => setLook((l) => ({ ...l, [key]: value }))

  const shape = calibratedShapeBmi(bmi, settings.bodyChanges, look.build, lowRange)
  const v = vitality(bmi)
  const chip = healthChip(bmiBand(bmi))
  const play = (kind: AvatarReaction) => setReaction(kind)

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <div className="sticky top-0 z-10 -mx-4 bg-background/90 px-4 pb-2 pt-1 backdrop-blur">
        <div className="flex items-stretch gap-3">
          <div className="h-[46vh] max-h-[460px] min-h-[260px] flex-1 overflow-hidden rounded-2xl border bg-card">
            <AvatarView
              bmi={bmi}
              m={m}
              look={look}
              settings={settings}
              lowRange={lowRange}
              animate={animate}
              reaction={reaction}
              onReactionDone={() => setReaction(null)}
              height="100%"
              className="mx-auto"
            />
          </div>
          <dl className="grid w-28 shrink-0 grid-cols-1 content-start gap-1 text-sm tabular-nums">
            <dt className="text-muted-foreground">BMI</dt>
            <dd className="font-semibold">{bmi.toFixed(1)}</dd>
            <dt className="text-muted-foreground">Shape BMI</dt>
            <dd className="font-semibold">{shape.toFixed(1)}</dd>
            <dt className="text-muted-foreground">f / m / h</dt>
            <dd className="font-semibold">
              {fatness(shape).toFixed(2)} / {fmtSigned(m)} / {fmtSigned(health(bmi))}
            </dd>
            <dt className="text-muted-foreground">Band</dt>
            <dd className="font-semibold">{v.band ?? 'n/a'}</dd>
            <dt className="text-muted-foreground">Chip</dt>
            <dd className="font-semibold">{chip.label ?? 'none'}</dd>
            <dt className="text-muted-foreground">FPS</dt>
            <dd className="font-semibold" data-testid="lab-fps">
              {fps}
            </dd>
          </dl>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{describeAvatar(bmi, m)}</p>
      </div>

      <Section title="Body and mood">
        <Slider label="BMI" value={bmi} min={14} max={48} step={0.1} format={fmt1} onChange={setBmi} />
        <Slider label="Mood" value={m} min={-1} max={1} step={0.05} format={fmtSigned} onChange={setM} />
        <div className="flex flex-wrap gap-2">
          {[17, 22, 25, 30, 40].map((b) => (
            <button key={b} type="button" onClick={() => setBmi(b)} className="min-h-11 rounded-full border px-4 text-sm font-medium">
              BMI {b}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => play('happy')} className="min-h-11 flex-1 rounded-full bg-foreground px-4 font-medium text-background">
            Play reaction: happy
          </button>
          <button type="button" onClick={() => play('nod')} className="min-h-11 flex-1 rounded-full border px-4 font-medium">
            nod
          </button>
        </div>
      </Section>

      <Section title="Proportions">
        <Slider label="Height" value={look.height} min={-1} max={1} step={0.05} format={fmtSigned} onChange={(v) => set('height', v)} />
        <Slider label="Shoulders" value={look.shoulders} min={-1} max={1} step={0.05} format={fmtSigned} onChange={(v) => set('shoulders', v)} />
        <Slider label="Hips" value={look.hips} min={-1} max={1} step={0.05} format={fmtSigned} onChange={(v) => set('hips', v)} />
        <Slider label="Build (BMI units)" value={look.build} min={-BUILD_LIMIT} max={BUILD_LIMIT} step={BUILD_STEP} format={fmt1} onChange={(v) => set('build', v)} />
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={lowRange} onChange={(e) => setLowRange(e.target.checked)} className="size-5" />
          Low range flag (params.underweight, holds a few days past 18.5)
        </label>
        <p className="text-sm text-muted-foreground">
          Build, Shoulders and Hips are not drawn while the real BMI is under 18.5 or the flag is on, fade in up to BMI {TWEAK_FULL_BMI}, and never draw a body narrower than the default 18.5 figure (render.ts).
        </p>
        <button
          type="button"
          onClick={() => setLook((l) => ({ ...l, height: 0, shoulders: 0, hips: 0, build: 0, chest: 'flat' }))}
          className="min-h-11 self-start rounded-full border px-4 text-sm font-medium"
        >
          Reset proportions
        </button>
      </Section>

      <Section title="Settings">
        <Segmented label="Body changes" value={settings.bodyChanges} options={BODY_CHANGES} onChange={(bodyChanges) => setSettings((s) => ({ ...s, bodyChanges }))} />
        <Segmented label="Health style" value={settings.healthStyle} options={HEALTH_STYLES} onChange={(healthStyle) => setSettings((s) => ({ ...s, healthStyle }))} />
        <Segmented label="Body base" value={look.bodyBase} options={BODY_BASES} onChange={(b) => set('bodyBase', b)} />
        <Segmented label="Chest" value={look.chest} options={CHEST_SHAPES} onChange={(c) => set('chest', c)} />
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input type="checkbox" checked={animate} onChange={(e) => setAnimate(e.target.checked)} className="size-5" />
          Animate (off = static pose, instant changes)
        </label>
        <p className="text-sm text-muted-foreground">Expression mode is applied by the domain layer, so it is not rendered here: m is final.</p>
      </Section>

      <Section title="Look">
        <Swatches label="Skin tone" value={look.skinTone} options={SKIN_TONES} onChange={(id) => set('skinTone', id)} />
        <Choice label="Hair style" value={look.hairStyle} options={HAIR_STYLES} onChange={(id) => set('hairStyle', id)} />
        <Swatches label="Hair colour" value={look.hairColor} options={HAIR_COLORS} onChange={(id) => set('hairColor', id)} />
        <Choice label="Facial hair" value={look.facialHair} options={FACIAL_HAIR} onChange={(id) => set('facialHair', id)} />
        <Choice label="Glasses" value={look.accessory} options={ACCESSORIES} onChange={(id) => set('accessory', id)} />
        <Choice label="Hat" value={look.hat} options={HATS} onChange={(id) => set('hat', id)} />
        <Swatches label="Outfit colour" value={look.clothingColor} options={CLOTHING_COLORS} onChange={(id) => set('clothingColor', id)} />
        <Choice
          label="Background"
          value={look.background}
          options={BACKGROUNDS.map((b) => ({ id: b.id, label: b.label, value: b.id }))}
          onChange={(id) => set('background', id)}
        />
      </Section>
    </div>
  )
}
