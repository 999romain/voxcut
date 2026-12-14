# CLAUDE.md

Read **[AGENTS.md](./AGENTS.md)** and **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** before making any architectural or code changes to **VoxCut**.

## Quick Rules
- Always verify changes with `npm run typecheck` (`tsc --noEmit`), `npm run test`, and `npm run lint`. Do **not** run `npm run build` while `npm run dev` is active (corrupts `.next`).
- Keep SSRF/CSRF guards (`src/lib/security/httpGuards.ts`) and Chromium sandboxing intact on all mutating routes and Playwright captures.
- Keep browser-side Playwright scripts (`domLocator.ts`, `popupCleaner.ts`) as raw JS strings to prevent esbuild/tsx `__name` injection errors inside `page.evaluate()`, and preserve strict single-line + 3-point `elementsFromPoint()` uncovered-text verification.
- Keep `whisper.cpp` on DTW acoustic timestamps (`cap.timestampMs - 90ms`) with a short neutral `--prompt` with **no trailing period** (never pass target lyrics into `--prompt` — causes Whisper to skip opening lines or stall on repeated ad-libs), strict `±6s` LRCLIB duration verification, and semi-global anchor-interpolation alignment (zero lost words).
- Keep GPU-accelerated MP4 rendering in `renderService.ts` (`gl: "angle"` on macOS, `hardwareAcceleration: "if-possible"`, `imageFormat: "jpeg"`, `jpegQuality: 95`, shared `openBrowser()`, `30/60 fps` support).
- Keep `baseScale` baked into CSS `width`/`height` inside `src/remotion/WordHighlightSequence.tsx` (never scale a 1× compositor layer via `transform: scale(3)` — causes blurry MP4 text).
- Keep `PaperGrainOverlay.tsx` GPU-based (`/textures/paper-grain.png`), never per-frame SVG `feTurbulence`.
- Keep `MatchCutCompositionProps` as a TS `type` (not `interface`) and keep `remotion` + `@remotion/*` core packages version-locked.
- User-facing UI copy is in **French**.
