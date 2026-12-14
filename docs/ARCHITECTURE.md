# Architecture Technique — VoxCut

Ce document détaille les pipelines internes, les formules de cadrage Match-Cut et la synchronisation audio/silences pour faciliter la maintenance humaine et IA.

---

## 1. Vue d'ensemble des flux

```mermaid
flowchart LR
    U["Studio UI (Next.js / React)"] -->|"Mode Texte"| API_P["POST /api/projects"]
    U -->|"Mode Musique"| API_U["POST /api/audio/upload"]
    API_U -->|"WaveSurfer Trim"| API_T["POST /api/projects/[id]/audio/transcribe"]
    API_T -->|"FFmpeg 0.0s + Whisper/LRCLIB"| API_AI["POST /api/projects/[id]/audio/plan"]
    API_AI -->|"Mini IA (Local / Gemini / Groq / OpenAI)"| API_S["POST /api/projects/[id]/audio/sync"]
    API_P --> PW["Playwright Queue (captureService)"]
    API_S --> PW
    PW -->|"Auto-Split si introuvable"| PW
    PW -->|"PNG 3x + Thumb JPG + JSON"| STORE["data/projects/[id]/"]
    STORE -->|"GET /api/assets (Range 206)"| PLAYER["@remotion/player (Live 30/60fps)"]
    STORE -->|"POST /api/projects/[id]/render"| RENDER["@remotion/renderer (MP4 H.264 GPU/VideoToolbox)"]
```

---

## 2. Pipeline Playwright & Extraction DOM (`src/lib/scraper/`)

1. **Recherche thématique (`search.ts`) :**
   - Interroge en parallèle `Serper` (si clé présente), `Bing News RSS`, `DuckDuckGo HTML` et `Wikipédia` (filtré contre les homonymies et fiches films/albums).
   - Utilise `settings.editorialTheme` (jamais de mots bruts/argot des paroles) afin de conserver des sources presse cohérentes.
2. **Nettoyage CMP (`popupCleaner.ts`) :**
   - Une seule passe JS parallèle sur toutes les `frames` (clique Didomi, OneTrust, Quantcast, Cookiebot, Axeptio, textes FR/EN) + injection CSS + masquage des modals `fixed`/`sticky` et rétablissement du scroll.
3. **Repérage & Centrage strict (`domLocator.ts`) :**
   - `TreeWalker` sur les nœuds texte en excluant `nav/header/footer/aside`, `<figure>`, `<figcaption>`, carrousels (`.carousel`, `.slider`, `.swiper`), textes masqués (`sr-only`, `visually-hidden`, `clip`, `overflow: hidden`) et bandeaux Wikipédia (`.hatnote`, `.homonymie`, `.infobox`, `.navbox`).
   - **Intégrité mono-ligne :** `getVisualLineRects(range)` rejette toute occurrence coupée sur 2 lignes afin qu'un groupe multi-mots ne soit jamais surligné à moitié.
   - `Range.getBoundingClientRect()` → `window.scrollTo` pour centrer le mot au milieu du viewport `1440×810` → sonde `elementsFromPoint()` sur **3 points horizontaux** (gauche, centre, droite) pour rejeter tout texte recouvert par une image/carrousel → mesure finale `(x, y, width, height)` et coordonnées normalisées `(nx, ny, nWidth, nHeight)`.
4. **Capture HiDPI, sandbox & secours typographique transparent (`captureService.ts`) :**
   - Chromium tourne avec sa sandbox OS activée par défaut (`VOXCUT_ALLOW_NO_SANDBOX=1` optionnel pour Docker), sans `bypassCSP` ni `ignoreHTTPSErrors`, et chaque URL/redirection est vérifiée par `assertSafePublicHttpUrl` / `isObviouslyUnsafeUrl`.
   - Capture master en **PNG sans perte à `deviceScaleFactor: 3`** (`4320×2430`) pour préserver une netteté d'impression sous zoom 3×, plus une vignette JPEG recadrée (`460×240`, `scale: "css"`, ~15–30 Ko) pour le filmstrip UI.
   - Si aucun article web ne contient l'expression (argot, contractions), génération d'une carte typographique locale marquée `isSyntheticFallback: true` (`sourceDomain: "carte générée"`, `white-space: nowrap`) sur laquelle le badge de crédit presse est automatiquement masqué dans Remotion.

---

## 3. Pipeline Audio Sync, Mini IA & Auto-Split (`src/lib/audio/` & `src/lib/ai/`)

```mermaid
flowchart TD
    A["Audio brut (MP3/WAV/FLAC/M4A)"] --> B["FFmpeg Trim [start..end] -> 0.0s"]
    B --> C1["trimmed.mp3 (192k stereo)"]
    B --> C2["whisper-16k.wav (16kHz mono PCM)"]
    A -->|"Nom de fichier + durée (±6s)"| L["LRCLIB Lookup vérifié (~150ms)"]
    C2 --> W["Whisper (Groq / OpenAI / whisper.cpp Metal, prompt neutre)"]
    W --> H{"Hallucination détectée ?"}
    H -->|"Oui + LRCLIB durée ±6s"| R["Secours LRCLIB Sync [trimStart..trimEnd]"]
    H -->|"Non"| M["Aligneur forcé semi-global par ancres (0 mot perdu)"]
    R --> M
    M --> AI["Mini IA (planEditorialCuts)"]
    AI -->|"Groupes 1-3 mots + idiomes + thème"| CAP["Playwright Capture (strictPhrase)"]
    CAP -->|"Introuvable (multi-mots)"| SPLIT["smartSplitPhrase sur rawSyncedWords"]
    SPLIT --> CAP
```

- **Synchronisation acoustique calibrée & Alignement forcé (`transcribeService.ts`, `lyricsMatcher.ts`, `sync/route.ts`) :**
  - `whisper.cpp` utilise `cap.timestampMs` (`t_dtw * 10`) compensé de **`-90 ms`** (attaque consonantique) avec un `--prompt` neutre sans point final (`buildSafeWhisperPrompt`, évitant à la fois les boucles `*Musique de fin*` et les coupures de début de piste).
  - Le secours `lrclib-sync` (timestamps `[mm:ss.xx]` compensés **`-120 ms`**, cadence `0.052s/caractère`) n'est autorisé que si la durée LRCLIB correspond à `originalDurationSec` à **`±6 s` près** (exclut les clips YouTube décalés).
  - L'aligneur forcé **semi-global par ancres** (`reconstructAlignedRefWords`) supprime les ad-libs entre parenthèses `(rah)`, reconnaît les élisions/phonétiques françaises (`d'pression`, `Regarde`, `aisance`), conserve **100 % des mots de référence** entre chaque ancre Whisper par interpolation pondérée par caractères, et auto-recalibre Whisper sur `whisper-*.wav` si les mots stockés divergent des paroles collées.
- **Groupement lisible & Auto-Split mesuré (`editorialPlanner.ts` & `audioProjectRunner.ts`) :** la Mini IA cible des groupes de **2 à 4 mots (~0,95 s–1,7 s/plan)** avec lissage des orphelins `< 0,42 s`. L'Auto-Split ne redécoupe que les longues phrases (`≥ 4 mots` ou `≥ 1,55 s`) pour éviter les flashs illisibles.

---

## 4. Mathématiques Match-Cut & Silences dans Remotion (`src/remotion/`)

### Verrouillage du point focal & netteté HiDPI (`WordHighlightSequence.tsx`)
Pour une capture de dimensions logiques `(imgW, imgH)` contenant un mot de boîte `(bbox.x, bbox.y, bbox.width, bbox.height)` :

- Centre logique du mot : `(wordCenterX, wordCenterY) = (bbox.x + bbox.width/2, bbox.y + bbox.height/2)`
- Point focal sur le canvas `(canvasW, canvasH)` :
  `focalX = canvasW * (0.5 + framing.offsetX / 100)`
  `focalY = canvasH * (0.5 + framing.offsetY / 100)`
- Facteur de zoom éditorial `baseScale` adapté à la taille du mot puis multiplié par `framing.zoom`.
- **Rastérisation native :** les dimensions CSS du calque papier **et** de l'overlay SVG Stabilo sont directement multipliées par `baseScale` (`layoutW = imgW * baseScale`, `layoutH = imgH * baseScale`), positionnées à `(focalX - wordCenterX * baseScale, focalY - wordCenterY * baseScale)` avec `transformOrigin` au centre exact du mot.
- La propriété CSS `transform` applique uniquement le faible delta dynamique (`translate3d` + `scale` + `rotateX/Y/Z`) selon **6 chorégraphies caméra variées** (`push-in`, `pull-back`, `pan-glide`, `snap-tilt`, `depth-sweep`, `stop-motion` 15 fps) combinées à **3 styles de Stabilo** (`chisel-sweep`, `double-pass`, `ink-stamp`) : le mot reste rigoureusement lisible au point focal et la typographie reste nette sans upscaling GPU 1×.

### Timeline synchronisée, FPS (`30 / 60`) & Export GPU (`MatchCutComposition.tsx` & `renderService.ts`)
En mode `audio` (`fps = 30 | 60`, toutes les durées en frames s'adaptent automatiquement au FPS) :
- Pour chaque plan `i` :
  - `startSec = word[i].startTimeSec + syncOffsetMs / 1000`
  - `endSec = word[i].endTimeSec + syncOffsetMs / 1000`
  - `cutFrame[i] = max(0, round((startSec - highlightAnticipationMs / 1000) * fps))` *(anticipation par défaut : `120 ms`)*
  - `highlightSweepFrames = clamp(round((endSec - startSec) * fps * 0.5), round(fps * 0.13), round(fps * 0.4))` *(vitesse du Stabilo calée sur le débit vocal)*
- **Silences (`silenceMode === "fade"` et `gap >= silenceThresholdSec`) :**
  - *Intro instrumentale :* si `startSec[0] >= silenceThresholdSec`, la piste reste sur le fond sombre texturé + grain papier jusqu'à `cutFrame[0]`.
  - *Pauses entre phrases :* le plan `i` conserve une courte queue de lecture (`180 ms`) puis effectue un fondu sortant (`~150 ms`) vers le fond texturé jusqu'à `cutFrame[i+1]`.
  - *Outro :* queue de `280 ms` puis fondu sortant (`~230 ms`).
- **Export MP4 accéléré (`renderService.ts`) :** verrou synchrone anti-course, réutilisation d'une instance `openBrowser()`, compositing GPU `gl: "angle"` (Metal sur macOS), encodage matériel `hardwareAcceleration: "if-possible"` (Apple VideoToolbox, `videoBitrate: "14M"`), capture `imageFormat: "jpeg"` (`jpegQuality: 95`) et parallélisme automatique `CPU - 1` (`VOXCUT_RENDER_CONCURRENCY`).

---

## 5. Sécurité, Fiabilité & Architecture UI Modulaire

- **Gardes HTTP (`src/lib/security/httpGuards.ts`) & Validation (`src/lib/validation/schemas.ts`) :**
  - Protection anti-SSRF (blocage `file://`, `localhost`, IP privées/loopback/link-local/CGNAT et vérification DNS) sur `customUrl`, les résultats de recherche Playwright et `audioUrl` distant (avec suivi manuel de 4 redirections max et limite 80 Mo en streaming).
  - Protection anti-CSRF (`Origin`, `Sec-Fetch-Site`, `Content-Type: application/json`) sur toutes les routes mutantes (`POST`/`PATCH`/`DELETE`), et résolution sûre de l'URL locale de rendu (`resolveSafeRenderBaseUrl`).
  - Schémas Zod unifiés (`PartialProjectSettingsSchema` BPM `45–160`, `SyncedWordItemSchema` max 300 mots avec `end >= start`).
- **Fiabilité & cycle de vie des projets :**
  - Debounces accumulatifs par plan (`framingPendingRef`) et sur le calage audio (`audioTimingPendingRef`) dans `VoxCutStudio.tsx` pour éviter toute perte d'édition rapide.
  - Récupération automatique des rendus **et** des captures orphelines (`captureTracker.ts`) sur `GET /api/projects/[id]`, invalidation systématique des MP4 périmés après modification, et suppression complète des fichiers via `DELETE /api/projects/[id]`.
- **UI modulaire :** `VoxCutStudio.tsx` délègue le rendu aux sous-composants `src/components/studio/` (`StudioHeader`, `StudioSidebar`, `PlaybackCueBar`, `ActivityLogPanel`), et `SyncedWordsEditor.tsx` délègue à `src/components/sync/` (`LrclibSearchDrawer`, `SyncedWordRow`, `AudioTimingControls`).
