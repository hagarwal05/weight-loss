# Mirror

A phone-first (iPhone) weight and calorie tracker, built as an installable web app (PWA). Its
cartoon avatar will get fatter or thinner with your tracked weight trend, smile or frown against
your goal, and change its look by BMI band. It's for 1–2 people, needs no account, and costs $0.

**Status: milestone M1.** This is an empty but real shell: four tabs, a log sheet, PWA install
and update plumbing, and a Diagnostics card for real-iPhone checks. Data, the avatar and AI
estimates arrive in M2–M5 (planned in the owner's local planning docs, which are not published).

## Stack

React 19 · Vite 8 · TypeScript 7 (strict) · Tailwind CSS 4 · shadcn/ui (Base UI) ·
TanStack Router (hash history) · vite-plugin-pwa 2 (Workbox, prompt-for-update) · sonner ·
lucide-react · self-hosted Nunito + Inter · Vitest · Playwright (WebKit, iPhone 17 Pro preset).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on http://localhost:5173 (no service worker, no CSP in dev). |
| `npm run build` | Production build to `dist/`. Set `BASE_PATH` for a subpath, e.g. `BASE_PATH=/weight-loss/ npm run build`. |
| `npm run preview` | Serve `dist/` on port 4173 (strict). Use the same `BASE_PATH` you built with. |
| `npm run typecheck` | `tsc -b` over `src/` and the config/e2e files. |
| `npm test` | Vitest unit tests (`src/**/*.test.ts(x)`, jsdom). |
| `npm run e2e` | Playwright shell tests on WebKit with the iPhone 17 Pro preset, against `vite preview` under `E2E_BASE_PATH` (default `/weight-loss/`). It **rebuilds `dist/`** and starts the server itself, or reuses one already running on 4173 (set `E2E_PORT` to use another port). |
| `npm run e2e:update` | Opt-in service-worker update test: rebuilds `dist/` mid-test to simulate redeploys (prompt toast, cold-start auto-apply, and tapping Reload on a toast raised while the log sheet is open). |
| `npm run screenshots` | 390×844 @3x light/dark screenshots of every tab and the log sheet into `artifacts/m1/` (git-ignored). |
| `npm run icons` | Regenerate the PWA icons in `public/` from `public/logo.svg`. |

First-time e2e setup: `npx playwright install webkit`.

## Deploying (GitHub Pages)

`.github/workflows/deploy.yml` runs on every push to `main` (and on demand). It runs
typecheck, unit tests and the WebKit e2e suite, then `npm run build` with the base path that
`actions/configure-pages` reports, and publishes `dist/` with `actions/upload-pages-artifact` +
`actions/deploy-pages`. Only the deploy job holds Pages-write and OIDC permissions.

- **One-time setup:** in the repo, go to *Settings → Pages → Build and deployment → Source* and
  pick **GitHub Actions**.
- **Base path:** a project site is served from `https://<user>.github.io/<repo-name>/`, a
  `<name>.github.io` site or custom domain from `/`; the workflow picks the right one. The
  manifest `scope`/`start_url`, the service-worker scope and every asset URL follow `BASE_PATH`.
  Locally, and on Vercel later, leave it unset (`/`).
- **Origin (decide before M2 stores data):** all Pages project sites of one account share the
  origin `https://<user>.github.io`, and with it IndexedDB, localStorage and Cache Storage, so
  other sites on that account could read Mirror's data. Changing origin later strands installed
  apps and their data. Free options: a dedicated GitHub organisation (its own `<org>.github.io`),
  or moving to Vercel before real data exists.
- **Routing** is hash-based (`…/#/log`), so Pages needs no SPA 404 rewrite.
- **Updates:** a new deploy shows an *Update available — Reload* toast. The app checks on
  launch, when it comes back to the foreground, and hourly (each check first reads a no-store
  `version.json`). A worker already waiting at cold start is applied automatically, unless you
  have already started using the app, the check was slow, or the attempt can't be recorded; then
  you get the toast instead. If iOS refuses the update twice, Mirror stops asking and tells you to
  close and reopen the app.

### On the iPhone

Open the site in Safari, then tap **Share → Add to Home Screen** and launch Mirror from its icon.
Safari-tab storage is separate from the installed app, so install before entering anything.
**You → Diagnostics** shows the display mode, persistent-storage status, the storage estimate,
the service-worker state and a camera test.

## Privacy rules

- This repo is **public** (GitHub Free Pages). **Never commit API keys, `.env` files, tokens or
  any personal data** (weights, photos, exports, screenshots of real data). `.gitignore` covers
  `.env*`, `*.local`, `.claude/`, `artifacts/`, `mockups/out/` and the local planning docs
  (`research/`, `DECISIONS.md`, `NEXT_SESSION.md`), but check `git status` before the first
  push.
- AI keys (from M5) are pasted by the user at runtime and kept on the device. They never go in
  the bundle, URLs, logs or the service-worker cache. AI origins are `NetworkOnly` in the service
  worker.
- User data lives only in the browser on the device (IndexedDB from M2), never in the Cache API.

## Licences

GPL/AGPL projects (Chompass, OpenCalorieTracker) are read as specs only. No code from them is
used here. Fonts: Nunito and Inter (OFL). Icons: Lucide (ISC). The Mirror logo
(`public/logo.svg`) is original. Every build writes the bundled packages' licence notices to
`licenses.txt` next to the app (e.g. `https://<user>.github.io/<repo-name>/licenses.txt`), and
the You tab links to it.
