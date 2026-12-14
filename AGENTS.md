# AGENTS.md — AI Contributor & Maintainer Guide for VoxCut

This file provides complete context, architecture rules, and hard-won invariants so any AI coding agent (Claude Code, Cursor, Codex, Antigravity, Gemini CLI, Copilot) can safely work on **VoxCut** without introducing regressions.

---

## 1. Project Overview

**VoxCut** is a full-stack local web application built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **Playwright**, **Remotion 4**, **WaveSurfer.js**, and **Whisper.cpp** (`@remotion/install-whisper-cpp`).

It produces documentary-style **Match-Cut** videos from real press articles in two modes:
1. **Text / BPM mode (`mode: "text"`):** Tokenizes a sentence/keywords, scrapes press articles with Playwright, aligns every highlighted word to the exact same screen focal point in Remotion, and exports 60 fps H.264 MP4.
2. **Audio Sync mode (`mode: "audio"`):** Uploads an audio track (or direct audio URL), lets the user trim `[start, end]` on a WaveSurfer waveform, cuts the segment to `0.0s` with FFmpeg, extracts word-level timestamps (local Metal `whisper.cpp` + LRCLIB prompt seeding/rescue, or optional Groq/OpenAI Whisper), runs a Mini IA editorial chunker, captures only selected chunks (with recursive Auto-Split if a multi-word lyric phrase isn't found verbatim), and syncs the Remotion timeline + `<Audio>` track with explicit instrumental silence/gap handling.

---

## 2. Repository Map

| Path | Responsibility |
| --- | --- |
| `src/types/project.ts` | Single source of truth for all TypeScript types (`ProjectData`, `WordCapture`, `WordBoundingBox`, `AudioTrackConfig`, `SyncedWordItem`, `AiPlanSummary`, `ActivityLogEntry`, `MatchCutCompositionProps`) and duration helpers. |
| `src/lib/storage/projectStore.ts` | Local persistence under `data/projects/<projectId>/` with per-project write locks, atomic JSON rename writes (`project.json.tmp` → `project.json`), mtime-sorted `listRecentProjects()`, and safe recursive `deleteProject()`. |
| `src/lib/security/httpGuards.ts` | SSRF protection (`assertSafePublicHttpUrl`, DNS lookup + private/loopback/link-local IP blocking, `fetchPublicBinaryWithLimit` with manual redirects & streaming 80 MB cap), CSRF/Content-Type guard (`verifyMutationRequest`), and safe render base URL resolver (`resolveSafeRenderBaseUrl`). |
| `src/lib/validation/schemas.ts` | Shared Zod v4 schemas (`PartialProjectSettingsSchema` with BPM `45–160`, `SyncedWordItemSchema` enforcing `end >= start` and max 300 items). |
| `src/lib/scraper/tokenizer.ts` | `smart` / `words` / `lines` tokenization + FR/EN language heuristic. |
| `src/lib/scraper/search.ts` | Multi-provider search (optional Serper, Bing News RSS, DuckDuckGo HTML, filtered Wikipedia fallback) guided by clean `editorialTheme` keywords (never raw slang/lyrics). |
| `src/lib/scraper/popupCleaner.ts` | Single-pass CMP/cookie banner & modal remover across main frame + iframes. |
| `src/lib/scraper/domLocator.ts` | `TreeWalker` + `Range.getBoundingClientRect()` single-line complete-phrase scorer, ancestor visibility check (rejects `sr-only`/carousels/`<figure>`/mega-menus/paywalls), viewport centering, 3-point `elementsFromPoint` uncovered verification, post-overlay settle re-measurement, and `remeasureLocatedWord()` for post-screenshot CLS/overlay stability verification. |
| `src/lib/scraper/captureService.ts` | Sandboxed headless Chromium manager (`colorScheme: "light"`) + `ConcurrencyQueue` (`queue.ts`) with SSRF URL & route blocking. Captures `1440×1080 @ 2.5x` (`3600×2700`) lossless PNG masters (auto-retaken if post-screenshot CLS > 3px, rejected if a delayed overlay covers the target) + ~20 KB cropped JPEG thumbnails + JSON sidecars, with an explicit local typographic fallback (`isSyntheticFallback: true`, source badge hidden, `white-space: nowrap`) when no web press article matches. |
| `src/lib/scraper/captureTracker.ts` | Process-local ref-counted tracker (`isCaptureActiveInProcess`, `trackProjectCapture`) enabling orphan capture recovery after server restarts / dev hot-reloads. |
| `src/lib/scraper/projectRunner.ts` | Async capture orchestrator for Text/BPM projects (explicit 24-cut limit notice) and single-word regeneration. |
| `src/lib/audio/ffmpeg.ts` | Cross-platform resolver for bundled `@remotion/compositor-*` `ffmpeg`/`ffprobe` (macOS/Linux/Windows `.exe`), probes duration, trims `[start, end]` to stereo 192k MP3 (`0.0s`) + 16 kHz mono PCM WAV. |
| `src/lib/audio/lyricsMatcher.ts` | LRCLIB search, filename track parser, synced LRC slicer (`parseSyncedLrcToWords` with `-120ms` reaction lead, `0.052s/char` cadence, and verse breath separation), semi-global anchor-interpolation forced aligner (French elision/phonetic similarity, parenthetical ad-lib stripping, zero lost words, clause-aware line grouping), rhythm/count grouping, and word splitting. |
| `src/lib/audio/transcribeService.ts` | Hybrid transcription engine: title + duration-verified (`±6s`) LRCLIB lookup → Groq / OpenAI / local Metal `whisper.cpp` (45s timeout) using acoustic DTW timestamps (`cap.timestampMs - 90ms`) + neutral no-period `--prompt` (`buildSafeWhisperPrompt`) → hallucination detector + verified `lrclib-sync` rescue. |
| `src/lib/audio/audioProjectRunner.ts` | Launches Playwright only on `selected: true` synced words and performs Auto-Split (`smartSplitPhrase`) only on long failed phrases (`>= 4` words or `>= 1.55s`) to keep cuts readable. |
| `src/lib/ai/editorialPlanner.ts` | Mini IA planner: Gemini 2.5 Flash / Groq Llama 3.3 / OpenAI GPT-4o-mini (strict monotonic cut validation + unique IDs + warning logs) if keys exist, else zero-config local FR/EN idiom & syntax chunker targeting `2–4` words (`~0.95s–1.7s/cut`) + orphan `< 0.42s` smoothing + thematic classifier (`inferEditorialTheme`). |
| `src/lib/remotion/renderService.ts` | Server-side `@remotion/bundler` + `@remotion/renderer` H.264 exporter supporting **`draft` (`720p`, 30 fps, 6M)** and **`hd` (`1080p`, 30/60 fps, 14M)** (`gl: "angle"` on macOS, `hardwareAcceleration: "if-possible"`, shared `openBrowser()`, auto `CPU-1` concurrency, clean AirDrop-ready filenames) with synchronous render lock, source-mtime bundle invalidation, cross-platform browser resolution, and active-job tracking. |
| `src/remotion/WordHighlightSequence.tsx` | Single match-cut shot: HiDPI native layout scaling, focal-point lock (44% Y in `9:16` TikTok framing), 4 paper looks (`original`, `bw-editorial`, `archive`, `night`), 5 cut transitions (`cut`, `flash`, `punch`, `shake`, `whip`), seamless edge-near blurred paper backdrop, 6 varied camera choreographies + 3 organic Stabilo styles, vocal-matched sweep speed, optional fade-out into silences, and automatic hiding of source badge on `isSyntheticFallback` shots. |
| `src/remotion/MatchCutComposition.tsx` | Full timeline: BPM `Series` mode OR Audio-Synced `<Sequence>` mode with `<Audio>` (smooth `fadeInSec`/`fadeOutSec`), `IntroTitleCard` during instrumental intros + optional top track credit, preview-only `TiktokSafeZoneOverlay`, `syncOffsetMs`, `highlightAnticipationMs` (default `120ms`), vocal-paced `highlightSweepFrames`, and `silenceMode` (`"fade"` / `"hold"`). |
| `src/remotion/PaperGrainOverlay.tsx` | GPU-composited 12 fps stop-motion paper grain using `/textures/paper-grain.png` (FPS-aware for 30 & 60 fps). |
| `src/components/VoxCutStudio.tsx` | Main Studio state orchestrator (per-word accumulating framing debounce, accumulating audio timing debounce, keyboard plan navigation `←`/`→`, polling, player sync) composing `src/components/studio/*` (`StudioHeader`, `StudioSidebar`, `PlaybackCueBar`, `ActivityLogPanel`). |
| `src/components/AudioTrimmerPanel.tsx` | File upload / direct URL import + WaveSurfer v8 Regions trimmer + 1-click Auto-Pilot (`Créer le montage`) chaining `transcribe → plan → sync/capture`. |
| `src/components/SyncedWordsEditor.tsx` | Step 2 sync editor orchestrator composing `src/components/sync/*` (`LrclibSearchDrawer`, `TapToSyncPanel`, `SyncedWordRow`, `AudioTimingControls`). |
| `src/components/RemotionPreview.tsx` | Memoized `@remotion/player` wrapper (`16:9` & `9:16`, `30` & `60 fps`). |

---

## 3. API Routes (`src/app/api/`)

All API routes run with `export const runtime = "nodejs"` and `export const dynamic = "force-dynamic"`.

| Method & Path | Purpose |
| --- | --- |
| `GET /api/projects` | Lists the 12 most recently updated local projects. |
| `POST /api/projects` | Creates a Text/BPM project and launches Playwright captures asynchronously. |
| `GET /api/projects/[id]` | Fetches project JSON; auto-recovers orphaned `"bundling"`/`"rendering"` AND orphaned `"pending"`/`"capturing"` jobs after dev reloads. |
| `PATCH /api/projects/[id]` | Updates `project.settings` (format, fps, BPM 45–160, highlighter, theme, autoSplitOnFail, etc.) and invalidates stale `"done"` renders. |
| `DELETE /api/projects/[id]` | Permanently deletes a project directory (`captures`, `audio`, `renders`, `project.json`) when no job is actively running. |
| `PATCH /api/projects/[id]/words/[wordId]` | Persists per-word framing (`zoom`, `offsetX`, `offsetY`, `bboxPadX`, `bboxPadY`) & duration override. |
| `POST /api/projects/[id]/words/[wordId]/regenerate` | Re-scrapes one word skipping `triedUrls`, or using a custom query/URL. |
| `POST /api/projects/[id]/render` | Triggers background `@remotion/renderer` H.264 MP4 export (`quality: "draft" | "hd"`). |
| `GET /api/projects/[id]/render` | Returns current `RenderJob` status and progress. |
| `POST /api/projects/[id]/render/reveal` | Reveals the latest rendered MP4 in macOS Finder (ready for AirDrop), verifying path containment inside `renders/`. |
| `POST /api/audio/upload` | Accepts `multipart/form-data` audio file or `{ audioUrl }`, probes duration, creates `mode: "audio"` project. |
| `POST /api/projects/[id]/audio/transcribe` | Runs FFmpeg trim (`[trimStartSec, trimEndSec]` → `0.0s`) + hybrid Whisper/LRCLIB transcription. |
| `POST /api/projects/[id]/audio/plan` | Runs Mini IA (`planEditorialCuts`), updates `syncedWords`, `settings.editorialTheme`, and `aiPlan`. |
| `POST /api/projects/[id]/audio/sync` | Saves edited `syncedWords`, timing settings, optional lyrics alignment, and optionally launches Playwright (`captureNow: true`). |
| `GET /api/audio/lyrics?q=...` | Proxies LRCLIB lyrics search (`plainLyrics` + `syncedLyrics`). |
| `GET /api/assets/[projectId]/[...filepath]` | Serves PNG/JPG/JSON/MP4/MP3/WAV assets with path-traversal protection and HTTP `Range` (`206 Partial Content`) support. |

---

## 4. CRITICAL INVARIANTS & PITFALLS (DO NOT BREAK)

These are real bugs already encountered and fixed in this codebase. **Preserve every one of these invariants:**

1. **NEVER put nested `function` declarations inside Playwright `page.evaluate(() => ...)`:**
   - `tsx` / `esbuild` / SWC injects Node-side `__name(fn, "...")` helpers that throw `ReferenceError: __name is not defined` inside the browser.
   - Keep browser-side scripts in `domLocator.ts` and `popupCleaner.ts` as **raw JS template strings** passed to `page.evaluate(scriptString)`.

2. **NEVER revert `WordHighlightSequence.tsx` to `width: imgW; transform: scale(baseScale)`:**
   - Applying large CSS `transform: scale(2.8–3.15)` (especially with `willChange: "transform"`) causes Chromium to rasterize the screenshot into a 1× compositor texture (`1440×810`) and bilinearly upscale it into blurry text in MP4 renders.
   - `baseScale` MUST remain baked directly into CSS layout dimensions (`layoutW = imgW * baseScale`, `layoutH = imgH * baseScale`) so `transform: scale(...)` only handles the tiny Ken Burns delta (`~0.95 → 1.09`).

3. **NEVER replace `PaperGrainOverlay.tsx` with per-frame SVG `<feTurbulence>`:**
   - Recomputing SVG fractal noise across 1920×1080 on CPU kills `@remotion/player` FPS and makes the whole UI sluggish.
   - Keep the GPU-composited `translate3d` shift over `/textures/paper-grain.png`.

4. **Keep `MatchCutCompositionProps` as a TypeScript `type` (NOT `interface`):**
   - Remotion's `<Composition>` and `<Player>` require props assignable to `Record<string, unknown>`, which fails on TS `interface` without an index signature.

5. **Keep `next.config.ts` `serverExternalPackages` intact:**
   - `playwright`, `playwright-core`, `@remotion/bundler`, `@remotion/renderer`, `@remotion/install-whisper-cpp`, and `esbuild` MUST remain externalized.

6. **Keep `@` alias `webpackOverride` & mtime invalidation in `renderService.ts`:**
   - `@remotion/bundler` does not read `tsconfig.json` paths automatically; `webpackOverride` maps `@` → `path.resolve(process.cwd(), "src")`.
   - `resolveRemotionBrowser()` explicitly resolves `node_modules/.remotion/chrome-headless-shell/...` with a fallback to Playwright's `chromium.executablePath()`, because Node 26's zip extraction inside Remotion's `ensureBrowser()` can stop early.

7. **Keep HTTP `Range` (`206 Partial Content`) on `/api/assets/[projectId]/[...filepath]`:**
   - WaveSurfer.js and Remotion `<Audio>` in Safari/Chrome require `Accept-Ranges: bytes` + `206` responses to seek accurately.

8. **Keep `whisper.cpp` DTW acoustic timestamps, neutral `--prompt`, LRCLIB `±6s` duration guard & zero-lost-words aligner:**
   - `whisper.cpp` runs with `cwd: data/whisper.cpp`, so `inputPath` MUST be `path.resolve(...)`.
   - Use **`cap.timestampMs` (`t_dtw * 10` minus `90ms` onset lead)** rather than `cap.startMs` (`offsets.from`), which drifts 400–900 ms early on music.
   - **NEVER feed target lyrics or a trailing period `.` into `whisper.cpp`'s `--prompt`:** in `whisper.cpp`, `--prompt` means text *already spoken before the clip* — feeding target lyrics makes Whisper skip the opening lines or stall/loop on repeated ad-libs like `(sale, sale, sale)`, a trailing `.` can prematurely end decoding, and omitting `--prompt` entirely triggers `*Musique de fin de vidéo*` loops. Keep `buildSafeWhisperPrompt()` (`"Paroles chantées en français sans balises"` / `"Sung song lyrics without music tags"`).
   - Only enable `lrclib-sync` timestamp rescue when LRCLIB's `duration` matches `originalDurationSec` within **`±6s`** (rejecting shifted YouTube/clip versions) and agrees with any user-supplied `referenceLyrics`.
   - Keep semi-global anchor interpolation in `lyricsMatcher.ts` (never drop unmatched reference words between anchors, strip parenthetical ad-libs `(rah)` before alignment) and Whisper self-heal on `POST /api/projects/[id]/audio/sync` when stored `rawSyncedWords` diverge from user-pasted lyrics.

9. **Keep strict single-line & uncovered-text DOM checks in `domLocator.ts`:**
   - Reject wrapped multi-line occurrences (`getVisualLineRects().length !== 1`) so multi-word phrases are never half-highlighted.
   - Keep ancestor visibility checks (`opacity`, `clip`, `overflow: hidden`) and 3-point `elementsFromPoint()` checks so words hidden behind carousel `<img>` or `sr-only` blocks are always rejected.
   - Keep `white-space: nowrap` around the target phrase in the `archive.presse` broadsheet fallback in `captureService.ts`.

10. **Keep `remotion` package versions pinned identically:**
    - `remotion`, `@remotion/player`, `@remotion/renderer`, `@remotion/bundler`, and `@remotion/install-whisper-cpp` MUST share the exact same version (`4.0.549`) in `package.json`.

11. **Keep SSRF, CSRF & synthetic fallback guards intact:**
    - Never bypass `assertSafePublicHttpUrl` / `fetchPublicBinaryWithLimit` on remote audio URLs or Playwright `customUrl`/search navigations, and keep Chromium OS sandbox enabled by default.
    - Keep `verifyMutationRequest` on every mutating `POST`/`PATCH`/`DELETE` route.
    - Never show a press source badge (`showSourceBadge`) when `capture.isSyntheticFallback` is true.

12. **DO NOT run `npm run build` while `npm run dev` is running:**
    - It overwrites `.next/` under the active dev server and causes `ENOENT: .next/routes-manifest.json`. Use `npm run typecheck` for verification during dev; only run `npm run build` when the dev server is stopped.

---

## 5. Verification Commands

```bash
# Always run after code changes (safe while dev server is running):
npm run typecheck
npm run test
npm run lint

# Verify Playwright web search + popup cleanup + DOM Range bbox + 3x PNG capture:
npm run capture:test -- "intelligence artificielle"

# Verify FFmpeg trim + Whisper.cpp local transcription end-to-end:
npx tsx scripts/test-audio-pipeline.ts

# Regenerate procedural assets if ever modified:
npm run sfx:generate
npx tsx scripts/generate-textures.ts
```

---

## 6. Coding Conventions

- **UI language & design system:** French (`lang="fr"`), Warm Dark editorial aesthetic (`#161513` canvas, `#12110f` chrome/sidebar, `#1c1a18` cards, `#262421` active, `#efe9de/[0.08]` hairlines, `Instrument Sans` + `JetBrains Mono` `tabular-nums`, signature `2px` Stabilo rule).
- **Storage:** All runtime project files live in `data/` (gitignored). Never commit `data/` artifacts.
- **Performance:** Filmstrip thumbnails MUST use `word.thumbnailUrl` (~20 KB JPEG) rather than full 4K/5K `imageUrl` PNGs. Poll loops MUST short-circuit state updates when `project.updatedAt` is unchanged.
