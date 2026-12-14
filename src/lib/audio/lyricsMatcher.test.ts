import assert from "node:assert/strict";
import test from "node:test";
import type { SyncedWordItem } from "@/types/project";
import {
  alignAndGroupByLyricsLines,
  alignLyricsToTimestamps,
  parseArtistAndTitleFromFilename,
} from "./lyricsMatcher";

function mkWords(list: Array<[string, number, number]>): SyncedWordItem[] {
  return list.map(([word, start, end], i) => ({
    id: `w_${i}`,
    word,
    start,
    end,
    selected: true,
    rawTranscript: word,
  }));
}

test("alignLyricsToTimestamps preserves 100% of reference words and drops Whisper hallucinations", () => {
  const whisper = mkWords([
    ["un", 7.65, 7.79],
    ["rigole", 7.79, 8.09],
    ["spain", 8.09, 8.37],
    ["sous", 8.37, 8.47],
    ["de", 8.47, 8.63],
    ["pression", 8.63, 9.01],
    ["si", 9.01, 9.09],
    ["de", 9.09, 9.15],
    ["la", 9.15, 9.29],
    ["flotte", 9.29, 9.63],
    ["des", 9.63, 9.81],
    ["plus", 9.81, 9.93],
    ["on", 9.93, 10.05],
    ["te", 10.05, 10.19],
    ["tient", 10.19, 10.41],
    ["par", 10.41, 10.59],
    ["Les", 10.59, 10.73],
    ["jambes", 10.73, 11.15],
  ]);

  const ref = [
    "On rigole, c'est pas un coup d'pression si d'la plus haute des tours, on te tient par les jambes (sale, sale, sale)",
    "Ligne suivante hors extrait qui ne doit pas être incluse",
  ].join("\n");

  const aligned = alignLyricsToTimestamps(whisper, ref);
  const text = aligned.map((w) => w.word).join(" ");

  assert.equal(
    text,
    "On rigole c'est pas un coup d'pression si d'la plus haute des tours on te tient par les jambes"
  );
  assert.ok(!text.includes("flotte"));
  assert.ok(!text.includes("sale"));
  assert.ok(!text.includes("Ligne"));

  // Timestamps must remain strictly monotonic and end >= start
  for (let i = 0; i < aligned.length; i++) {
    assert.ok(aligned[i].end > aligned[i].start);
    if (i > 0) {
      assert.ok(aligned[i].start >= aligned[i - 1].end);
    }
  }
});

test("alignAndGroupByLyricsLines produces readable chunks without losing any words", () => {
  const whisper = mkWords([
    ["On", 4.17, 4.35],
    ["fait", 4.35, 4.47],
    ["tu", 4.47, 4.67],
    ["rap", 4.67, 4.87],
    ["d'arabes", 4.87, 5.43],
    ["c'est", 5.43, 5.59],
    ["pour", 5.59, 5.73],
    ["ça", 5.73, 5.89],
    ["que", 5.89, 6.07],
    ["est", 6.07, 6.19],
    ["dise", 6.19, 6.65],
    ["par", 6.65, 6.85],
    ["plus", 6.85, 7.05],
    ["gens", 7.05, 7.65],
  ]);

  const ref =
    "On fait du rap d'arabe (c'est sale), c'est pour ça qu'on est détestés par les gens (rah)";
  const groups = alignAndGroupByLyricsLines(whisper, ref, 4);

  assert.ok(groups.length >= 3 && groups.length <= 6);
  assert.equal(
    groups.map((g) => g.word).join(" "),
    "On fait du rap d'arabe c'est pour ça qu'on est détestés par les gens"
  );
});

test("parseArtistAndTitleFromFilename cleans downloader prefixes and official clip tags", () => {
  assert.deepEqual(
    parseArtistAndTitleFromFilename("RnBoi - J'assume (Clip Officiel).mp3"),
    { artist: "RnBoi", trackTitle: "J'assume" }
  );
  assert.deepEqual(
    parseArtistAndTitleFromFilename("SpotiDownloader.com - Tiakola - Cléopâtre.mp3"),
    { artist: "Tiakola", trackTitle: "Cléopâtre" }
  );
});
