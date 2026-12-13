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
    STORE -->|"GET /api/assets (Range 206)"| PLAYER["@remotion/player (Live 60fps)"]
    STORE -->|"POST /api/projects/[id]/render"| RENDER["@remotion/renderer (MP4 H.264 60fps)"]
```

---

## 2. Pipeline Playwright & Extraction DOM (`src/lib/scraper/`)

1. **Recherche thématique (`search.ts`) :**
   - Interroge en parallèle `Serper` (si clé présente), `Bing News RSS`, `DuckDuckGo HTML` et `Wikipédia` (filtré contre les homonymies et fiches films/albums).
   - Utilise `settings.editorialTheme` (jamais de mots bruts/argot des paroles) afin de conserver des sources presse cohérentes.
2. **Nettoyage CMP (`popupCleaner.ts`) :**
   - Une seule passe JS parallèle sur toutes les `frames` (clique Didomi, OneTrust, Quantcast, Cookiebot, Axeptio, textes FR/EN) + injection CSS + masquage des modals `fixed`/`sticky` et rétablissement du scroll.
3. **Repérage & Centrage (`domLocator.ts`) :**
   - `TreeWalker` sur les nœuds texte en excluant `nav/header/footer/aside` et les bandeaux Wikipédia (`.hatnote`, `.homonymie`, `.infobox`, `.navbox`).
   - Scoring éditorial privilégiant `<article>`, `<main>`, `<p>` longs et occurrences sur une seule ligne.
   - `Range.getBoundingClientRect()` → `window.scrollTo` pour centrer le mot au milieu du viewport `1440×810` → vérification `elementsFromPoint()` contre tout bandeau résiduel → mesure finale `(x, y, width, height)` et coordonnées normalisées `(nx, ny, nWidth, nHeight)`.
4. **Capture HiDPI (`captureService.ts`) :**
   - Capture master en **PNG sans perte à `deviceScaleFactor: 3`** (`4320×2430`) pour préserver une netteté d'impression sous zoom 3×.
   - Capture d'une vignette JPEG recadrée (`460×240`, `scale: "css"`, ~15–30 Ko) pour le filmstrip UI.

---

## 3. Pipeline Audio Sync, Mini IA & Auto-Split (`src/lib/audio/` & `src/lib/ai/`)

```mermaid
flowchart TD
    A["Audio brut (MP3/WAV/FLAC/M4A)"] --> B["FFmpeg Trim [start..end] -> 0.0s"]
    B --> C1["trimmed.mp3 (192k stereo)"]
    B --> C2["whisper-16k.wav (16kHz mono PCM)"]
    A -->|"Nom de fichier nettoyé"| L["LRCLIB Lookup (~150ms)"]
    C2 --> W["Whisper (Groq / OpenAI / whisper.cpp Metal)"]
    L -->|"--prompt extrait exact"| W
    W --> H{"Hallucination détectée ?"}
    H -->|"Oui + LRCLIB sync"| R["Secours LRCLIB Sync [trimStart..trimEnd]"]
    H -->|"Non"| M["Mots horodatés + alignement orthographique"]
    R --> M
    M --> AI["Mini IA (planEditorialCuts)"]
    AI -->|"Groupes 1-3 mots + idiomes + thème"| CAP["Playwright Capture (strictPhrase)"]
    CAP -->|"Introuvable (multi-mots)"| SPLIT["smartSplitPhrase sur rawSyncedWords"]
    SPLIT --> CAP
```

- **Auto-Split récursif (`audioProjectRunner.ts`) :** lorsqu'un groupe multi-mots échoue en correspondance exacte (`strictPhrase: true`), `smartSplitPhrase()` le découpe sur la meilleure frontière grammaticale/idiomatique (ex. `appâté par l'appât du gain` → `appâté` + `l'appât du gain`) en réutilisant les timestamps exacts de `rawSyncedWords`, jusqu'à profondeur `2`.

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
- La propriété CSS `transform` n'applique que le faible delta dynamique Ken Burns (`~0.95 → 1.09`) et la parallaxe 3D (`rotateX/Y/Z`) : le mot reste rigoureusement immobile au point focal d'un cut à l'autre et la typographie reste nette sans upscaling GPU 1×.

### Timeline synchronisée & gestion des vides (`MatchCutComposition.tsx`)
En mode `audio` (`fps = 60`) :
- Pour chaque plan `i` :
  - `startSec = word[i].startTimeSec + syncOffsetMs / 1000`
  - `endSec = word[i].endTimeSec + syncOffsetMs / 1000`
  - `cutFrame[i] = max(0, round((startSec - highlightAnticipationMs / 1000) * fps))`
- **Silences (`silenceMode === "fade"` et `gap >= silenceThresholdSec`) :**
  - *Intro instrumentale :* si `startSec[0] >= silenceThresholdSec`, la piste reste sur le fond sombre texturé + grain papier jusqu'à `cutFrame[0]`.
  - *Pauses entre phrases :* le plan `i` conserve une courte queue de lecture (`180 ms`) puis effectue un fondu sortant (`9 frames`) vers le fond texturé jusqu'à `cutFrame[i+1]`.
  - *Outro :* queue de `280 ms` puis fondu sortant (`14 frames`).
