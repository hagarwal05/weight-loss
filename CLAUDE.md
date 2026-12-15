# Weight-loss app ("Mirror") — project memory

Phone-first (iPhone) weight + calorie tracker PWA whose cartoon avatar gets fatter/thinner with tracked weight, frowns/smiles against a goal, and changes look by BMI band. 1–2 users, no auth yet, $0 forever.

## Source of truth (read these, in this order, before planning work)
1. `DECISIONS.md` — owner's locked decisions (D1–D8). These override the report where they conflict.
2. `research/REPORT.md` — full research (§1 summary, §4 avatar, §5 AI, §7 hosting/iOS, §8 UX, §9 domain logic, §10 stack, §11 build plan, §17 addendum corrections). Read sections on demand; it is ~31k words, so don't load it all at once.
3. `research/raw/*.md` — per-dimension raw notes, only when a detail is missing from the report.

## Hard constraints
- Zero cash, no card on file anywhere. Never add a paid dependency or a paid model fallback.
- AI = free tiers via user-pasted keys only (Gemini, Groq, OpenRouter `:free`, custom OpenAI-compatible such as Qwen). Browser calls directly; no backend.
- Hosting = GitHub Pages (public repo) now, Vercel later. So: pure static bundle, hash routing, Vite `base` set to repo name, never commit secrets or personal data.
- iPhone first: `<input capture>` camera, install-gate onboarding, `storage.persist()`, iOS-hardened SW update flow, Share-sheet JSON backup.
- Every Dexie row carries `userId` (default `'local'`).
- Expression default = "honest" (full frown), but the BMI < 18.5 safety rules always apply.
- GPL/AGPL projects (Chompass, OpenCalorieTracker) are read as specs only, never copied.

## Workflow preferences
- The owner talks casually in the main chat; delegate substantive work to subagents/workflows with well-written prompts.
- Confirm before outward-facing actions (creating/pushing a public GitHub repo, deploying).
