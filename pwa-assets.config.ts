import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// `npm run icons` regenerates public/{pwa-*,maskable-icon-*,apple-touch-icon-*,favicon.ico}
// from public/logo.svg. Re-run it whenever the logo changes, then commit the PNGs.
const background = '#fcf8f1' // warm light base, oklch(98% 0.01 80)

export default defineConfig({
  headLinkOptions: {
    preset: '2023',
  },
  preset: {
    ...minimal2023Preset,
    maskable: {
      sizes: [512],
      padding: 0.3,
      resizeOptions: { background, fit: 'contain' },
    },
    apple: {
      sizes: [180],
      padding: 0.2,
      resizeOptions: { background, fit: 'contain' },
    },
  },
  images: ['public/logo.svg'],
})
