#!/bin/sh
# Static server for the diary screenshots: private build dir + port, GitHub Pages base path.
# Playwright starts webServer commands in the config's folder, so go back to the project root
# first (vite looks for vite.config.ts in the cwd; without it the base falls back to "/").
cd "$(dirname "$0")/../.." || exit 1
export BASE_PATH=/weight-loss/
exec npx vite preview --bypass-lock --outDir /tmp/mirror-diary-dist --port 4193 --strictPort
