import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import {
  BPM_MAX,
  BPM_MIN,
  MAX_SYNCED_WORDS,
  PartialProjectSettingsSchema,
  SyncedWordItemSchema,
} from "./schemas";

test("PartialProjectSettingsSchema enforces consistent BPM 45-160 and valid hex colors", () => {
  assert.equal(PartialProjectSettingsSchema.safeParse({ bpm: BPM_MIN }).success, true);
  assert.equal(PartialProjectSettingsSchema.safeParse({ bpm: BPM_MAX }).success, true);
  assert.equal(PartialProjectSettingsSchema.safeParse({ bpm: 30 }).success, false);
  assert.equal(PartialProjectSettingsSchema.safeParse({ bpm: 200 }).success, false);
  assert.equal(
    PartialProjectSettingsSchema.safeParse({ highlighterColor: "#FFE838", fps: 30 }).success,
    true
  );
  assert.equal(
    PartialProjectSettingsSchema.safeParse({ highlighterColor: "red" }).success,
    false
  );
  assert.equal(
    PartialProjectSettingsSchema.safeParse({
      paperLook: "bw-editorial",
      transitionStyle: "punch",
      tiktokFraming: true,
      introTitle: {
        enabled: true,
        artist: "RnBoi",
        trackTitle: "J'assume",
        showTopCredit: true,
      },
    }).success,
    true
  );
  assert.equal(
    PartialProjectSettingsSchema.safeParse({ paperLook: "neon-glow" }).success,
    false
  );
  assert.equal(
    PartialProjectSettingsSchema.safeParse({ transitionStyle: "spin-3d" }).success,
    false
  );
});

test("SyncedWordItemSchema rejects end < start and enforces max length", () => {
  assert.equal(
    SyncedWordItemSchema.safeParse({
      id: "w1",
      word: "monde",
      start: 2.5,
      end: 1.2,
      selected: true,
    }).success,
    false
  );

  assert.equal(
    SyncedWordItemSchema.safeParse({
      id: "w1",
      word: "monde",
      start: 1.2,
      end: 2.5,
      selected: true,
    }).success,
    true
  );

  const listSchema = z.array(SyncedWordItemSchema).max(MAX_SYNCED_WORDS);
  const oversized = Array.from({ length: MAX_SYNCED_WORDS + 1 }, (_, i) => ({
    id: `w_${i}`,
    word: "mot",
    start: i * 0.1,
    end: i * 0.1 + 0.05,
    selected: true,
  }));
  assert.equal(listSchema.safeParse(oversized).success, false);
});
