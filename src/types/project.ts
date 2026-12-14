export type VideoFormat = "16:9" | "9:16";

export type VideoFps = 30 | 60;

export type ProjectMode = "text" | "audio";

export type TokenMode = "smart" | "words" | "lines";

export type AnimationStyle = "varied" | "smooth" | "stop-motion" | "classic";

export type TransitionStyle = "cut" | "flash" | "punch" | "shake" | "whip";

export type ExportQuality = "draft" | "hd";

export type PaperLook = "original" | "bw-editorial" | "archive" | "night";

export interface IntroTitleConfig {
  enabled: boolean;
  artist: string;
  trackTitle: string;
  showTopCredit: boolean;
}

export type WordCaptureStatus =
  | "pending"
  | "searching"
  | "capturing"
  | "ready"
  | "error";

export interface WordBoundingBox {
  /** Logical CSS pixels relative to the viewport screenshot */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Logical CSS viewport dimensions of the screenshot */
  imageWidth: number;
  imageHeight: number;
  /** Device scale factor used by Playwright (e.g. 2 for 3840x2160 PNG) */
  deviceScaleFactor: number;
  /** Normalized 0..1 coordinates independent of DPI or render scaling */
  nx: number;
  ny: number;
  nWidth: number;
  nHeight: number;
}

export interface FramingAdjustment {
  /** Multiplier applied on top of automatic word-centric framing (0.6 - 2.2) */
  zoom: number;
  /** Horizontal focal offset in % of output frame (-30 to 30) */
  offsetX: number;
  /** Vertical focal offset in % of output frame (-30 to 30) */
  offsetY: number;
  /** Extra highlighter stroke horizontal padding in CSS px */
  bboxPadX: number;
  /** Extra highlighter stroke vertical padding in CSS px */
  bboxPadY: number;
}

export interface WordCapture {
  id: string;
  index: number;
  /** Word or phrase to search and highlight */
  word: string;
  /** Search query used to locate articles */
  query: string;
  status: WordCaptureStatus;
  error?: string;
  /** Saved image filename inside project captures directory */
  imageFilename?: string;
  /** Served URL path, e.g. /api/assets/<projectId>/captures/01-monde.jpg */
  imageUrl?: string;
  /** Lightweight cropped thumbnail URL for fast Filmstrip UI rendering */
  thumbnailUrl?: string;
  /** Exact DOM coordinates of the matched occurrence */
  bbox?: WordBoundingBox;
  sourceUrl?: string;
  sourceTitle?: string;
  sourceDomain?: string;
  /** True when no real web press article matched and a local typographic card was generated */
  isSyntheticFallback?: boolean;
  /** Paragraph snippet around the highlighted word */
  contextSnippet?: string;
  /** URLs already attempted so regeneration fetches fresh articles */
  triedUrls: string[];
  framing: FramingAdjustment;
  /** Optional override for this clip duration in seconds (text/BPM mode) */
  durationOverrideSec?: number;
  /** Exact vocal start time in seconds relative to trimmed audio 0.0s (audio sync mode) */
  startTimeSec?: number;
  /** Exact vocal end time in seconds relative to trimmed audio 0.0s (audio sync mode) */
  endTimeSec?: number;
  /** Tracks how many times Auto-Split has subdivided this phrase */
  autoSplitDepth?: number;
  capturedAt?: string;
}

export interface AudioTrackConfig {
  sourceFilename: string;
  sourceUrl: string;
  originalName?: string;
  originalDurationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  trimmedFilename?: string;
  trimmedUrl?: string;
  trimmedDurationSec?: number;
  transcriptionProvider?: "groq" | "openai" | "whisper-cpp" | "lrclib-sync";
  language?: string;
  referenceLyrics?: string;
  /** Visual lead-in anticipation for the Stabilo stroke in ms (50-100ms recommended) */
  highlightAnticipationMs: number;
  /** Global vocal timing nudge in ms (-300 to +300ms) for frame-accurate beat lock */
  syncOffsetMs?: number;
  /** Behavior during instrumental gaps/silences: "fade" breathes to dark paper texture, "hold" keeps previous cut */
  silenceMode?: "fade" | "hold";
  /** Minimum vocal gap duration (seconds) treated as an instrumental silence/pause (default 0.45s) */
  silenceThresholdSec?: number;
  /** Audio track volume (0..1) */
  volume: number;
  /** Smooth fade-in at the start of the clip in seconds (0 - 2s) for clean TikTok loops */
  fadeInSec?: number;
  /** Smooth fade-out at the end of the clip in seconds (0 - 2.5s) for clean TikTok loops */
  fadeOutSec?: number;
}

export interface SyncedWordItem {
  id: string;
  word: string;
  /** Start timestamp in seconds relative to trimmed clip 0.0s */
  start: number;
  /** End timestamp in seconds relative to trimmed clip 0.0s */
  end: number;
  /** Whether this word is selected for web scraping & match-cut timeline */
  selected: boolean;
  /** Original Whisper token before lyrics matching or manual edit */
  rawTranscript?: string;
  /** Optional AI-generated thematic press search query for this cut */
  searchQuery?: string;
  /** Associated Playwright capture & DOM bounding box once scraped */
  screenshotData?: WordCapture;
}

export interface ProjectSettings {
  format: VideoFormat;
  /** Output framerate: 60fps (ultra-fluid) or 30fps (2x faster MP4 export) */
  fps?: VideoFps;
  /** Cuts per minute (45 - 160 BPM; e.g. 85 BPM = 0.71s per word) */
  bpm: number;
  /** Hex color for the Stabilo highlighter */
  highlighterColor: string;
  /** Opacity for highlighter overlay (0.35 - 0.95) */
  highlighterOpacity: number;
  /** Enable subtle animated documentary paper grain texture */
  paperGrain: boolean;
  /** Enable marker highlight + shutter click sound design */
  soundDesign: boolean;
  /** Display subtle documentary source domain/URL credit */
  showSourceBadge: boolean;
  /** Camera zoom + 3D parallax intensity (0 - 1) */
  cameraIntensity: number;
  /** Camera & highlighter choreography preset */
  animationStyle?: AnimationStyle;
  /** Short cut-entry visual transition between press shots */
  transitionStyle?: TransitionStyle;
  tokenMode: TokenMode;
  /** Optional editorial theme (e.g. "société économie") to keep press captures cohesive */
  editorialTheme?: string;
  /** Automatically split a multi-word group on its exact timestamps if no verbatim capture is found */
  autoSplitOnFail?: boolean;
  /** Color grading / paper treatment applied to press cutouts while keeping Stabilo highlight vivid */
  paperLook?: PaperLook;
  /** In 9:16 vertical mode, place focal point slightly higher (44%) to clear TikTok's bottom caption zone */
  tiktokFraming?: boolean;
  /** Optional editorial title card during instrumental intros + subtle top track credit */
  introTitle?: IntroTitleConfig;
}

export interface RenderJob {
  status: "idle" | "bundling" | "rendering" | "done" | "error";
  progress: number;
  quality?: ExportQuality;
  outputFilename?: string;
  downloadName?: string;
  outputUrl?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface ActivityLogEntry {
  id: string;
  at: string;
  kind: "info" | "ai" | "split" | "success" | "error";
  message: string;
}

export interface AiPlanSummary {
  engine: "gemini" | "groq" | "openai" | "local-ai";
  ranAt: string;
  inputWordCount: number;
  outputCutCount: number;
  theme: string;
  usedReferenceLyrics: boolean;
  steps: string[];
}

export interface ProjectData {
  id: string;
  mode?: ProjectMode;
  inputText: string;
  settings: ProjectSettings;
  words: WordCapture[];
  audio?: AudioTrackConfig;
  syncedWords?: SyncedWordItem[];
  /** Original ungrouped Whisper word list so users can reset grouping anytime */
  rawSyncedWords?: SyncedWordItem[];
  /** Last Mini IA planning report so the UI clearly confirms what ran */
  aiPlan?: AiPlanSummary;
  /** Live human-readable activity log (transcription, Mini IA, Auto-Split, captures) */
  activityLog?: ActivityLogEntry[];
  status: "idle" | "processing" | "ready" | "partial" | "error";
  render: RenderJob;
  createdAt: string;
  updatedAt: string;
}

export type MatchCutCompositionProps = {
  words: WordCapture[];
  settings: ProjectSettings;
  mode?: ProjectMode;
  audio?: AudioTrackConfig;
  /** Optional base URL (used during server-side Remotion rendering) */
  assetBaseUrl?: string;
  /** Optional focal crosshair overlay for alignment debugging in Studio */
  showCrosshair?: boolean;
  /** Preview-only TikTok 9:16 safe-zone overlay (never enabled during MP4 render) */
  showTiktokSafeZone?: boolean;
};

export const VIDEO_FPS = 60;

export const VIDEO_DIMENSIONS: Record<
  VideoFormat,
  { width: number; height: number }
> = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
};

export const HIGHLIGHTER_PRESETS = [
  { name: "Jaune Stabilo", hex: "#FFE838" },
  { name: "Rose Néon", hex: "#FF52A8" },
  { name: "Cyan Presse", hex: "#3EE8FF" },
  { name: "Vert Acide", hex: "#A8FF3E" },
  { name: "Orange Docu", hex: "#FF8C38" },
] as const;

export const DEFAULT_FRAMING: FramingAdjustment = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  bboxPadX: 8,
  bboxPadY: 4,
};

export const DEFAULT_SETTINGS: ProjectSettings = {
  format: "16:9",
  fps: 60,
  bpm: 85,
  highlighterColor: "#FFE838",
  highlighterOpacity: 0.78,
  paperGrain: true,
  soundDesign: true,
  showSourceBadge: true,
  cameraIntensity: 0.75,
  animationStyle: "varied",
  transitionStyle: "flash",
  tokenMode: "smart",
  editorialTheme: "",
  autoSplitOnFail: true,
  paperLook: "original",
  tiktokFraming: true,
};

export function getProjectFps(
  settings?: Partial<ProjectSettings> | null
): VideoFps {
  return settings?.fps === 30 ? 30 : 60;
}

export function getWordDurationInFrames(
  bpm: number,
  overrideSec?: number,
  fps: VideoFps = VIDEO_FPS
): number {
  const sec =
    overrideSec && overrideSec > 0.15
      ? overrideSec
      : Math.max(0.28, Math.min(2.5, 60 / Math.max(30, bpm)));
  return Math.max(Math.round(fps * 0.3), Math.round(sec * fps));
}

export function getTotalDurationInFrames(
  words: WordCapture[],
  settings: ProjectSettings,
  mode: ProjectMode = "text",
  audio?: AudioTrackConfig
): number {
  const fps = getProjectFps(settings);
  if (mode === "audio" && audio?.trimmedDurationSec && audio.trimmedDurationSec > 0.2) {
    return Math.max(fps, Math.ceil(audio.trimmedDurationSec * fps));
  }
  const readyWords = words.filter((w) => w.status === "ready" && w.imageUrl && w.bbox);
  if (readyWords.length === 0) {
    return fps * 3;
  }
  return readyWords.reduce(
    (sum, word) =>
      sum + getWordDurationInFrames(settings.bpm, word.durationOverrideSec, fps),
    0
  );
}
