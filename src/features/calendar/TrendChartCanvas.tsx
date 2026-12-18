/**
 * The Chart.js trend chart. This is the ONLY module that imports chart.js / react-chartjs-2, and it
 * is only ever loaded through React.lazy (TrendCard.tsx), so the library stays out of the main bundle.
 *
 * x is a plain number (days since the first point) rather than a time scale: no date adapter is
 * installed, and ticks are formatted back into dates here. Colours come from the theme variables,
 * resolved through a canvas so oklch() tokens work, and re-read when the OS switches light/dark.
 */
import { useEffect, useMemo, useState } from 'react'
import { Chart as ChartJS, Filler, LineController, LineElement, LinearScale, PointElement, Tooltip, type ChartData, type ChartOptions, type TooltipItem } from 'chart.js'
import { Line } from 'react-chartjs-2'
import type { UnitsPref } from '@/db/types'
import { MAINTENANCE_BAND_KG, addDaysKey, dayKeyToDate, diffDays, formatWeight, fromDisplayWeight, toDisplayWeight, type TrendPoint } from '@/domain'
import { readingsOf, yBounds } from './trendRange'

ChartJS.register(LineController, LineElement, PointElement, LinearScale, Tooltip, Filler)

export interface TrendChartProps {
  points: readonly TrendPoint[]
  goalKg: number | null
  units: UnitsPref
  /** Spoken description of the chart (the canvas itself is opaque to screen readers). */
  summary: string
}

interface Palette {
  ink: string
  muted: string
  trend: string
  goal: string
  band: string
  dot: string
  grid: string
  card: string
}

/** Any CSS colour (oklch, color-mix, var()) -> [r, g, b] by painting one pixel. */
function toRgb(color: string): [number, number, number] {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return [128, 128, 128]
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = '#808080'
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const data = ctx.getImageData(0, 0, 1, 1).data
  return [data[0] ?? 128, data[1] ?? 128, data[2] ?? 128]
}

function readPalette(): Palette {
  const probe = document.createElement('span')
  probe.style.display = 'none'
  document.body.appendChild(probe)
  const resolve = (token: string, alpha = 1): string => {
    probe.style.color = `var(${token})`
    const [r, g, b] = toRgb(getComputedStyle(probe).color)
    return alpha === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`
  }
  const palette: Palette = {
    ink: resolve('--foreground'),
    muted: resolve('--muted-foreground'),
    trend: resolve('--brand-ink'),
    goal: resolve('--foreground', 0.75),
    band: resolve('--primary', 0.18),
    dot: resolve('--foreground', 0.35),
    grid: resolve('--foreground', 0.1),
    card: resolve('--card'),
  }
  probe.remove()
  return palette
}

/** Re-resolved whenever the OS colour scheme flips. */
function usePalette(): Palette {
  const [palette, setPalette] = useState<Palette>(readPalette)
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setPalette(readPalette())
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return palette
}

const remPx = (): number => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16

const shortDate = (key: string): string => dayKeyToDate(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export default function TrendChartCanvas({ points, goalKg, units, summary }: TrendChartProps) {
  const palette = usePalette()
  const origin = points[0]?.date
  const rem = remPx()

  const { data, options } = useMemo(() => {
    if (!origin) return { data: { datasets: [] } as ChartData<'line'>, options: {} as ChartOptions<'line'> }
    const show = (kg: number) => toDisplayWeight(kg, units)
    const x = (date: string) => diffDays(origin, date)
    const xMin = 0
    const xMax = Math.max(1, x(points[points.length - 1]!.date))
    const trend = points.map((p) => ({ x: x(p.date), y: show(p.trend) }))
    const dots = readingsOf(points).map((p) => ({ x: x(p.date), y: show(p.kg) }))
    const bounds = yBounds(
      [...points.map((p) => p.trend), ...readingsOf(points).map((p) => p.kg), ...(goalKg !== null ? [goalKg - MAINTENANCE_BAND_KG, goalKg + MAINTENANCE_BAND_KG] : [])],
      units,
    )
    const flat = (kg: number) => [
      { x: xMin, y: show(kg) },
      { x: xMax, y: show(kg) },
    ]
    const none = { pointRadius: 0, pointHoverRadius: 0, borderWidth: 0 } as const

    const datasets: ChartData<'line'>['datasets'] = []
    if (goalKg !== null) {
      // Maintenance band: two flat lines, the upper one filled down to the lower.
      datasets.push({ label: 'Maintenance range', data: flat(goalKg + MAINTENANCE_BAND_KG), ...none, fill: '+1', backgroundColor: palette.band, order: 5 })
      datasets.push({ label: 'Maintenance range (low)', data: flat(goalKg - MAINTENANCE_BAND_KG), ...none, fill: false, order: 5 })
      datasets.push({ label: 'Goal', data: flat(goalKg), borderColor: palette.goal, borderWidth: 2, borderDash: [7, 6], pointRadius: 0, pointHoverRadius: 0, fill: false, order: 4 })
    }
    datasets.push({ label: 'Weigh-in', data: dots, showLine: false, pointRadius: 3, pointHoverRadius: 5, pointBackgroundColor: palette.dot, pointBorderWidth: 0, order: 3 })
    datasets.push({ label: 'Trend', data: trend, borderColor: palette.trend, borderWidth: 3.5, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: palette.trend, tension: 0.15, fill: false, order: 1 })

    const font = { family: getComputedStyle(document.body).fontFamily, size: Math.round(rem * 0.8125) }
    const unit = units === 'imperial' ? 'lb' : 'kg'

    const options: ChartOptions<'line'> = {
      responsive: true,
      maintainAspectRatio: false,
      animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 300 },
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      layout: { padding: { right: 6, top: 6 } },
      scales: {
        x: {
          type: 'linear',
          min: xMin,
          max: xMax,
          grid: { display: false },
          border: { color: palette.grid },
          ticks: { color: palette.muted, font, maxTicksLimit: 5, maxRotation: 0, callback: (value) => shortDate(addDaysKey(origin, Math.round(Number(value)))) },
        },
        y: {
          min: bounds?.min,
          max: bounds?.max,
          grid: { color: palette.grid },
          border: { display: false },
          ticks: { color: palette.muted, font, maxTicksLimit: 5, callback: (value) => `${Number(value).toFixed(Number.isInteger(Number(value)) ? 0 : 1)}` },
          title: { display: true, text: unit, color: palette.muted, font },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: palette.card,
          titleColor: palette.ink,
          bodyColor: palette.ink,
          borderColor: palette.grid,
          borderWidth: 1,
          padding: 10,
          titleFont: { ...font, weight: 'bold' },
          bodyFont: font,
          filter: (item: TooltipItem<'line'>) => item.dataset.label === 'Trend' || item.dataset.label === 'Weigh-in',
          callbacks: {
            title: (items) => (items[0] ? shortDate(addDaysKey(origin, Math.round(items[0].parsed.x ?? 0))) : ''),
            // The axis is in the display unit; formatWeight wants kg.
            label: (item) => `${item.dataset.label}: ${formatWeight(fromDisplayWeight(item.parsed.y ?? 0, units), units)}`,
          },
        },
      },
    }
    return { data: { datasets } as ChartData<'line'>, options }
  }, [points, goalKg, units, palette, origin, rem])

  return (
    <div className="h-[240px] w-full">
      <Line role="img" aria-label={summary} data={data} options={options} />
    </div>
  )
}
