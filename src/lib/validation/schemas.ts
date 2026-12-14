import { z } from "zod";

export const BPM_MIN = 45;
export const BPM_MAX = 160;
export const MAX_SYNCED_WORDS = 300;

export const PartialProjectSettingsSchema = z.object({
  format: z.enum(["16:9", "9:16"]).optional(),
  fps: z.union([z.literal(30), z.literal(60)]).optional(),
  bpm: z.number().min(BPM_MIN).max(BPM_MAX).optional(),
  highlighterColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  highlighterOpacity: z.number().min(0.25).max(1).optional(),
  paperGrain: z.boolean().optional(),
  soundDesign: z.boolean().optional(),
  showSourceBadge: z.boolean().optional(),
  cameraIntensity: z.number().min(0).max(1).optional(),
  animationStyle: z
    .enum(["varied", "smooth", "stop-motion", "classic"])
    .optional(),
  transitionStyle: z
    .enum(["cut", "flash", "punch", "shake", "whip"])
    .optional(),
  tokenMode: z.enum(["smart", "words", "lines"]).optional(),
  editorialTheme: z.string().max(160).optional(),
  autoSplitOnFail: z.boolean().optional(),
  paperLook: z.enum(["original", "bw-editorial", "archive", "night"]).optional(),
  tiktokFraming: z.boolean().optional(),
  introTitle: z
    .object({
      enabled: z.boolean(),
      artist: z.string().max(80),
      trackTitle: z.string().max(120),
      showTopCredit: z.boolean(),
    })
    .optional(),
});

export const SyncedWordItemSchema = z
  .object({
    id: z.string().min(1).max(120),
    word: z.string().min(1).max(160),
    start: z.number().min(0).max(600),
    end: z.number().min(0).max(600),
    selected: z.boolean(),
    rawTranscript: z.string().max(240).optional(),
    searchQuery: z.string().max(240).optional(),
  })
  .refine((item) => item.end >= item.start, {
    message: "Le timestamp de fin doit être supérieur ou égal au début.",
  });
