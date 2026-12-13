# CLAUDE.md

Read **[AGENTS.md](./AGENTS.md)** and **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** before making any architectural or code changes to **VoxCut**.

## Quick Rules
- Always verify changes with `npm run typecheck` (`tsc --noEmit`). Do **not** run `npm run build` while `npm run dev` is active (corrupts `.next`).
- Keep browser-side Playwright scripts (`domLocator.ts`, `popupCleaner.ts`) as raw JS strings to prevent esbuild/tsx `__name` injection errors inside `page.evaluate()`.
- Keep `baseScale` baked into CSS `width`/`height` inside `src/remotion/WordHighlightSequence.tsx` (never scale a 1× compositor layer via `transform: scale(3)` — causes blurry MP4 text).
- Keep `PaperGrainOverlay.tsx` GPU-based (`/textures/paper-grain.png`), never per-frame SVG `feTurbulence`.
- Keep `MatchCutCompositionProps` as a TS `type` (not `interface`) and keep `remotion` + `@remotion/*` core packages version-locked.
- User-facing UI copy is in **French**.
