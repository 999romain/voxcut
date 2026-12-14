# VoxCut — Studio de Montage Vidéo Match-Cut Documentaire

**VoxCut** est une application web complète (**Next.js App Router + TypeScript + Playwright + Remotion + Whisper.cpp**) qui génère automatiquement des vidéos dynamiques de style documentaire / montage *match-cut* d'articles de presse (style *Vox*, *Brut*, *Konbini*) à partir d'une **phrase** ou d'un **extrait musical synchronisé mot-à-mot** — sans avoir besoin de fichier `.lrc`.

<p align="center">
  <img src="./docs/images/studio-text-mode.png" alt="VoxCut Studio — Mode Texte & Documentaire 16:9" width="100%" />
</p>

---

## Aperçu du Studio & Rendu Match-Cut

<table>
  <tr>
    <td width="68%" align="center" valign="top">
      <img src="./docs/images/studio-audio-sync.png" alt="Mode Musique & Synchronisation Vocale 9:16" width="100%" />
      <br />
      <sub><strong>Mode Musique (Sync 9:16)</strong> — Trimmer <code>WaveSurfer.js</code>, Auto-Pilot 1 clic, Player Remotion temps réel et barre de paroles active.</sub>
    </td>
    <td width="32%" align="center" valign="top">
      <img src="./docs/images/match-cut-demo.gif" alt="Aperçu animé du rendu Match-Cut 60 fps" width="100%" />
      <br />
      <sub><strong>Rendu Match-Cut (extrait MP4)</strong> — Enchaînement centré sur les mots surlignés avec animations caméra variées.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/images/sync-editor.png" alt="Éditeur de synchronisation et Mini IA éditoriale" width="92%" />
  <br />
  <sub><strong>Éditeur de synchronisation &amp; Mini IA</strong> — Groupage lisible par séquences, détection automatique des intros/pauses instrumentales et réglages temps réel.</sub>
</p>

---

## Fonctionnalités principales

### 1. Mode Texte & BPM
- Saisie d'une phrase ou d'une liste de mots-clés avec découpage **Intelligent**, **Mot par mot** ou **Par virgules/lignes**.
- Réglage du rythme en **BPM** (`45–160 BPM`), du format (**`16:9` Paysage** `1920×1080` ou **`9:16` Vertical** `1080×1920` pour Reels/Shorts/TikTok), de la couleur du surligneur **Stabilo**, du grain papier 12 fps et des effets sonores (trait de marqueur + clic).

### 2. Mode Musique & Synchronisation Vocale (sans `.lrc`)
- **Import & Audio Trimmer visuel (`wavesurfer.js`) :** import de fichiers locaux (`MP3`, `WAV`, `FLAC`, `M4A`, `OGG`) ou d'un lien audio direct, sélection précise de la plage (`début` / `fin`) sur l'onde sonore avec pré-écoute en boucle et bouton **1 clic `Créer le montage`** (enchaînant automatiquement découpe, synchro, découpage éditorial et captures).
- **Découpe FFmpeg + Synchronisation vocale DTW & Alignement forcé (0 mot perdu) :**
  - Découpe propre à partir de `0.0s` via les binaires `ffmpeg` / `ffprobe` embarqués par Remotion (aucune installation système requise).
  - Transcription mot-à-mot en **local sur Apple Silicon Metal (`whisper.cpp`)** utilisant l'alignement acoustique **DTW (`t_dtw`)** avec avance d'attaque (`-90 ms`), vérification stricte de durée **LRCLIB (`±6 s`)** pour ignorer les versions clip/YouTube décalées et secours automatique `lrclib-sync` (`-120 ms`) si la durée correspond.
  - **Aligneur forcé semi-global par ancres :** quand tu colles tes paroles exactes (ou via LRCLIB), tous les mots entre deux ancres Whisper sont intégralement conservés (0 mot perdu, 0 hallucination), les ad-libs entre parenthèses `(rah)`, `(sale, sale…)` sont ignorés proprement, les élisions/phonétiques françaises (`d'pression`, `Regarde`, `aisance`) sont reconnues, et un recalibrage automatique Whisper se déclenche si les mots précédents ne correspondaient pas.
  - Accélération cloud optionnelle via `GROQ_API_KEY` (`whisper-large-v3-turbo`) ou `OPENAI_API_KEY` (`whisper-1`).
- **Mini IA de découpage éditorial lisible :**
  - Regroupe les mots en séquences naturelles de **2 à 4 mots (~1 s à 1,7 s/plan)** pour éviter tout clignotement illisible, conserve les expressions idiomatiques (*« l'appât du gain »*, *« monde d'aujourd'hui »*), infère un **Thème presse** cohérent et génère les requêtes de recherche.
  - Fonctionne en local sans clé (`local-ai`) ou via `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`.
- **Gestion précise des vides, Caleur au clavier & barre de suivi en direct :**
  - Bandeau de paroles synchronisé avec la tête de lecture directement sous le Player Remotion (le mot chanté s'allume en direct) + navigation clavier `← / →` entre les plans.
  - Mode **Caler au clavier (`Tap-to-Sync`)** dans l'onglet *Paroles et synchro* : appuie sur `Espace` au fil de la musique (`P` pour les pauses, `⌫` pour annuler) pour caler à la frame près même les couplets rapides.
  - Respiration visuelle en **fondu sombre texturé** (ou maintien du plan) pendant les intros/pauses/outros, **carton titre éditorial (`Artiste / Titre`)** dès la frame `0` pendant les intros instrumentales, **fondu audio entrée / sortie** (boucle TikTok propre), **décalage global (`±250ms`)** et **anticipation trait (`-120ms`)** ajustables en temps réel.

### 3. Scraping Presse HD & Auto-Split Playwright
- Recherche multi-sources sans clé API (**Bing News RSS**, **DuckDuckGo HTML**, **Wikipédia** filtré + **Serper.dev** optionnel) guidée par le thème éditorial, avec protection anti-SSRF (blocage `file://`, loopback, IP privées et résolution DNS) et exclusion des sites cassés/paywall agressifs (dont `letelegramme.fr`).
- Suppression automatique des bannières cookies/CMP (*Didomi, OneTrust, Quantcast, Cookiebot, Axeptio*, iframes) et overlays fixes dans un contexte Chromium sandboxé forcé en mode clair (`colorScheme: "light"`).
- Repérage exact via `TreeWalker` + `Range.getBoundingClientRect()` : exige la **phrase complète sur une seule ligne**, vérifie la visibilité sur toute la chaîne d'ancêtres (exclut carrousels, `<figure>`, `sr-only`, méga-menus/paywalls), sonde 3 points via `elementsFromPoint()`, puis **re-vérifie la stabilité juste après `page.screenshot()`** pour éviter tout décalage dû à une pub ou un overlay tardif.
- Capture master `1440×1080` à **`deviceScaleFactor: 2.5`** (`3600×2700` PNG sans perte, adapté autant au `16:9` qu'au `9:16` TikTok) + mini-vignette JPEG (~20 Ko).
- **Auto-Split intelligent & carte typographique de secours transparente :** redécoupe uniquement les longues phrases introuvables (`≥ 4 mots` ou `≥ 1,55 s`) sur leurs timestamps exacts ; si aucun article web ne contient l'expression (argot/contractions), génère une carte typographique locale marquée `isSyntheticFallback: true` (le badge de crédit presse est automatiquement masqué sur ces plans pour ne jamais afficher de fausse source).

### 4. Moteur Vidéo Programmatique Remotion & Pack TikTok (`30 / 60 fps` accéléré GPU)
- Verrouillage mathématique **Match-Cut** : chaque mot/groupe surligné reste aligné au pixel près au point focal d'un plan à l'autre, avec **cadrage haut TikTok (`44 %`)**, calque **Zone TikTok** (aperçu uniquement) et fond papier flouté sans bande noire sur les titres en bord de page.
- **4 rendus papier en temps réel** (`Original`, **`N&B + Stabilo`** où seul le trait reste en couleur vive, `Archive journal`, `Nuit / Négatif`) et **5 transitions entre plans** (`Coupe`, `Flash`, `Punch`, `Secousse`, `Glissé`).
- **6 chorégraphies caméra variées** (`push-in`, `pull-back`, `pan-glide`, `snap-tilt`, `depth-sweep`, `stop-motion` 15 fps) + **3 styles de Stabilo organiques** (`chisel-sweep`, `double-pass`, `ink-stamp`) pour ne jamais répéter la même animation, avec sélecteur de style (`Variée / Cinéma doux / Stop-Motion / Fixe zoom`) et grain papier GPU 12 fps.
- Prévisualisation temps réel via `@remotion/player`, presets rapides (**Documentaire / Dynamique / Sobre**), ajustements de cadrage par plan et **export MP4 H.264 haute vitesse** via `@remotion/renderer` (GPU ANGLE/Metal + Apple VideoToolbox) : choix **`720p` brouillon rapide (`30 fps`)** ou **`HD 1080p` (`30/60 fps`)**, nom de fichier propre (`Artiste - Titre (9x16 1080p).mp4`) et bouton **Révéler dans le Finder** (prêt pour AirDrop sur macOS).

---

## Télécharger l'application Desktop (macOS, Windows, Linux)

Des installateurs natifs (**Electron**, sans besoin d'installer Node.js ni FFmpeg) sont construits automatiquement par GitHub Actions à chaque nouvelle release :

- **macOS (Apple Silicon)** : `VoxCut-<version>-arm64.dmg`
- **Windows (64-bit)** : `VoxCut-Setup-<version>.exe`
- **Linux (64-bit)** : `VoxCut-<version>-x86_64.AppImage`

Rendez-vous sur **[GitHub Releases](https://github.com/999romain/voxcut/releases)** pour télécharger la dernière version. L'application détecte automatiquement les nouvelles mises à jour disponibles au démarrage (et via le menu **Rechercher des mises à jour…**).

> **Note macOS (application non signée Apple Developer) :** au premier lancement, si macOS bloque l'ouverture, exécutez une fois dans le Terminal :
> ```bash
> xattr -cr /Applications/VoxCut.app
> ```

---

## Prérequis (mode développeur / depuis les sources)

- **Node.js** `>= 20` (testé avec Node 22 / 26 sur macOS Apple Silicon)
- **npm** `>= 10`
- **Outils de compilation C/C++** (`clang` + `make`, inclus avec Xcode Command Line Tools sur macOS) pour la compilation locale de `whisper.cpp` (uniquement au premier lancement audio)

---

## Installation & Démarrage

```bash
# 1. Installer les dépendances Node.js
npm install

# 2. Installer Chromium pour Playwright
npx playwright install chromium

# 3. (Optionnel) Copier la configuration d'environnement
cp .env.example .env.local

# 4. Lancer le Studio en développement (Turbopack)
npm run dev
```

Ouvrir ensuite [http://localhost:3000](http://localhost:3000).

> **Note premier lancement :**
> - Au premier usage du mode **Musique (Sync)** sans clé Groq/OpenAI, `whisper.cpp` et le modèle `ggml-small.bin` (~466 Mo) sont compilés et mis en cache automatiquement dans `data/whisper.cpp/`. Les transcriptions suivantes prennent ~0,7 à 2 s.
> - Au premier **Export MP4**, Remotion utilise `chrome-headless-shell` (dans `node_modules/.remotion/`, avec fallback automatique vers le Chromium de Playwright).

---

## Variables d'environnement (`.env.local`, toutes optionnelles)

L'application fonctionne **100 % gratuitement sans aucune clé API**. Les variables suivantes permettent d'accélérer ou d'affiner certaines étapes :

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `SERPER_API_KEY` | Recherche Google Search/News via Serper.dev | *(Bing News + DuckDuckGo + Wikipédia)* |
| `GROQ_API_KEY` | Whisper `large-v3-turbo` (~0,4 s) + Mini IA Llama 3.3 | *(whisper.cpp Metal + Mini IA locale)* |
| `OPENAI_API_KEY` | Whisper `whisper-1` + Mini IA `gpt-4o-mini` | *(whisper.cpp Metal + Mini IA locale)* |
| `GEMINI_API_KEY` | Mini IA de découpage éditorial via `gemini-2.5-flash` | *(Mini IA locale)* |
| `VOXCUT_WHISPER_MODEL` | Modèle local `whisper.cpp` (`tiny`, `base`, `small`, `medium`) | `small` |
| `VOXCUT_CONCURRENCY` | Nombre maximal d'onglets Playwright simultanés | `3` |
| `VOXCUT_RENDER_CONCURRENCY` | Nombre de workers Chromium pour le rendu MP4 Remotion | `CPU - 1` (max `10`) |
| `VOXCUT_BASE_URL` | URL locale utilisée par `@remotion/renderer` pour charger les assets | `http://localhost:3000` |

---

## Scripts disponibles

```bash
npm run dev                     # Lance le Studio Next.js (Turbopack) sur :3000
npm run build                   # Build de production Next.js
npm run start                   # Démarre le build de production
npm run typecheck               # Vérification TypeScript stricte (tsc --noEmit)
npm run test                    # Lance les tests unitaires (SSRF, CSRF, alignement, validation)
npm run lint                    # Vérifie le code avec ESLint
npm run remotion:studio         # Ouvre les compositions dans Remotion Studio
npm run capture:test -- "mot"   # Teste Playwright + extraction BBox DOM en CLI
npm run sfx:generate            # Régénère public/sfx/*.wav procéduralement
npx tsx scripts/generate-textures.ts     # Régénère public/textures/paper-grain.png
npx tsx scripts/test-audio-pipeline.ts   # Teste FFmpeg + Whisper.cpp de bout en bout
```

---

## Structure du projet

```text
voxcut/
├── AGENTS.md / CLAUDE.md       # Contexte & règles techniques pour agents IA
├── LICENSE                     # Licence MIT
├── eslint.config.mjs           # Configuration ESLint v9 (TypeScript + React Hooks)
├── docs/
│   ├── ARCHITECTURE.md         # Schémas de flux, sécurité et détails mathématiques
│   └── images/                 # Captures du Studio et aperçu GIF pour le README
├── data/                       # Stockage local ignoré par Git (projets, captures, MP4, whisper.cpp)
├── public/
│   ├── sfx/                    # Effets sonores WAV (Stabilo + clic)
│   └── textures/               # Texture grain papier tuilable 256×256
├── scripts/                    # Scripts CLI de test et génération d'assets
└── src/
    ├── types/project.ts        # Types partagés (ProjectData, WordCapture, AudioTrackConfig...)
    ├── lib/
    │   ├── ai/                 # Mini IA de découpage éditorial & Auto-Split intelligent
    │   ├── audio/              # FFmpeg, Whisper hybride, aligneur forcé LRCLIB & tests
    │   ├── remotion/           # Service de rendu serveur MP4 H.264 30/60 fps (GPU/VideoToolbox)
    │   ├── scraper/            # Recherche web, nettoyage CMP, DOM locator, Playwright & tracker
    │   ├── security/           # Gardes anti-SSRF (DNS + IP privées), anti-CSRF & tests
    │   ├── storage/            # Stockage JSON atomique avec verrou par projet & suppression
    │   └── validation/         # Schémas Zod unifiés (BPM 45–160, syncedWords) & tests
    ├── remotion/               # Compositions vidéo React (WordHighlightSequence, MatchCutComposition, IntroTitleCard, TiktokSafeZoneOverlay)
    ├── components/
    │   ├── studio/             # Sous-composants du Studio (Header, Sidebar, CueBar, ActivityLog)
    │   ├── sync/               # Sous-composants Sync (LRCLIB, Row, TimingControls, TapToSyncPanel)
    │   └── *.tsx               # Orchestrateurs Studio, Player, WaveSurfer, Filmstrip, Inspector
    └── app/                    # Pages Next.js App Router et routes API sécurisées
```

---

## Documentation technique & Collaboration IA

- **[AGENTS.md](./AGENTS.md)** : guide complet pour permettre à n'importe quelle IA (Claude Code, Cursor, Codex, Antigravity, Gemini CLI…) de modifier le projet sans casser les invariants critiques.
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** : diagrammes de flux et formules exactes (coordonnées Match-Cut, rastérisation HiDPI, timeline audio avec gestion des silences).

---

## Droits d'auteur & Usage responsable

VoxCut est un outil local de montage créatif distribué sous licence **MIT** ([LICENSE](./LICENSE)). Les articles de presse capturés et les pistes musicales importées restent la propriété de leurs ayants droit respectifs : il appartient à l'utilisateur de vérifier les droits de citation, de reproduction et d'utilisation avant toute publication commerciale ou publique.
