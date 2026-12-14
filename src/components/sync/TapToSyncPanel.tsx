"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  Undo2,
  X,
} from "lucide-react";
import type { SyncedWordItem } from "@/types/project";

interface TapMark {
  id: string;
  start: number;
  end?: number;
}

interface TapToSyncPanelProps {
  audioUrl: string;
  clipDurationSec: number;
  items: SyncedWordItem[];
  highlighterColor: string;
  onApply: (updatedItems: SyncedWordItem[]) => void;
  onClose: () => void;
}

export function TapToSyncPanel({
  audioUrl,
  clipDurationSec,
  items,
  highlighterColor,
  onApply,
  onClose,
}: TapToSyncPanelProps) {
  const targetItems = useMemo(
    () => items.filter((it) => it.selected),
    [items]
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [marks, setMarks] = useState<TapMark[]>([]);

  const nextIndex = marks.length;
  const isFinished = targetItems.length > 0 && nextIndex >= targetItems.length;

  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  }, []);

  useEffect(() => {
    const audio = new Audio(audioUrl);
    audio.preload = "auto";
    audioRef.current = audio;

    const handleEnded = () => {
      setIsPlaying(false);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    audio.addEventListener("ended", handleEnded);

    return () => {
      audio.removeEventListener("ended", handleEnded);
      audio.pause();
      audioRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [audioUrl]);

  const startLoop = useCallback(() => {
    const tick = () => {
      if (audioRef.current) {
        setCurrentTime(audioRef.current.currentTime);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const handleStartOrRestart = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setMarks([]);
    audio.currentTime = 0;
    setCurrentTime(0);
    setIsPlaying(true);
    void audio.play().catch(() => setIsPlaying(false));
    startLoop();
  }, [startLoop]);

  const handleTogglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      stopPlayback();
    } else {
      if (isFinished) {
        handleStartOrRestart();
        return;
      }
      setIsPlaying(true);
      void audio.play().catch(() => setIsPlaying(false));
      startLoop();
    }
  }, [isPlaying, isFinished, stopPlayback, handleStartOrRestart, startLoop]);

  const handleTapNext = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || targetItems.length === 0) return;

    if (!isPlaying && marks.length === 0) {
      // Pressing Space immediately starts playback and records tap #1 if desired? Better: start from 0.0s first
      handleStartOrRestart();
      return;
    }

    const nowSec = Math.max(
      0,
      Math.round(audio.currentTime * 1000) / 1000
    );

    setMarks((prev) => {
      if (prev.length >= targetItems.length) return prev;
      const updated = prev.map((m) => ({ ...m }));
      if (updated.length > 0) {
        const last = updated[updated.length - 1];
        if (last.end === undefined) {
          last.end = Math.max(last.start + 0.12, nowSec);
        }
      }
      const nextTarget = targetItems[updated.length];
      const safeStart =
        updated.length > 0
          ? Math.max(updated[updated.length - 1].start + 0.12, nowSec)
          : nowSec;
      updated.push({ id: nextTarget.id, start: safeStart });
      return updated;
    });
  }, [isPlaying, marks.length, targetItems, handleStartOrRestart]);

  const handleMarkSilence = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const nowSec = Math.max(0, Math.round(audio.currentTime * 1000) / 1000);
    setMarks((prev) => {
      if (prev.length === 0) return prev;
      const updated = prev.map((m) => ({ ...m }));
      const last = updated[updated.length - 1];
      last.end = Math.max(last.start + 0.12, nowSec);
      return updated;
    });
  }, []);

  const handleUndoLast = useCallback(() => {
    setMarks((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.slice(0, -1);
      if (next.length > 0) {
        next[next.length - 1] = {
          ...next[next.length - 1],
          end: undefined,
        };
      }
      return next;
    });
  }, []);

  // Keyboard listener: Space = tap next line, P = mark silence/end, Backspace = undo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.repeat) return;

      if (e.code === "Space") {
        e.preventDefault();
        handleTapNext();
      } else if (e.code === "KeyP" && isPlaying) {
        e.preventDefault();
        handleMarkSilence();
      } else if (e.code === "Backspace" && marks.length > 0) {
        e.preventDefault();
        handleUndoLast();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleTapNext, handleMarkSilence, handleUndoLast, isPlaying, marks.length]);

  const handleApplyMarks = () => {
    stopPlayback();
    if (marks.length === 0) return;

    const maxSec = Math.max(
      clipDurationSec,
      marks[marks.length - 1].start + 0.6
    );
    const markMap = new Map<string, { start: number; end: number }>();

    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      const nextMark = marks[i + 1];
      const fallbackEnd = nextMark
        ? nextMark.start
        : Math.min(maxSec, m.start + 1.15);
      const end = Math.max(
        m.start + 0.12,
        Math.round((m.end ?? fallbackEnd) * 1000) / 1000
      );
      markMap.set(m.id, {
        start: Math.round(m.start * 1000) / 1000,
        end,
      });
    }

    const updated = items.map((it) => {
      const m = markMap.get(it.id);
      if (!m) return it;
      return { ...it, start: m.start, end: m.end };
    });

    onApply(updated);
    onClose();
  };

  const prevTarget = nextIndex > 0 ? targetItems[nextIndex - 1] : null;
  const currentTarget = !isFinished ? targetItems[nextIndex] : null;
  const upcomingTarget =
    nextIndex + 1 < targetItems.length ? targetItems[nextIndex + 1] : null;

  return (
    <div className="space-y-3 rounded-xl border border-[#efe9de]/[0.14] bg-[#161513] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-[#aaa398]" strokeWidth={1.5} />
          <span className="text-sm font-medium text-[#efe9de]">
            Caleur au clavier
          </span>
          <span className="font-mono text-xs text-[#8a847a] tabular-nums">
            {marks.length}/{targetItems.length}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-[#efe9de] tabular-nums">
            {currentTime.toFixed(2)} s / {clipDurationSec.toFixed(1)} s
          </span>
          <button
            type="button"
            onClick={() => {
              stopPlayback();
              onClose();
            }}
            aria-label="Fermer le caleur au clavier"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] text-[#8a847a] transition-colors hover:text-[#efe9de]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <p className="text-xs text-[#8a847a]">
        Lancez l&apos;audio puis appuyez sur{" "}
        <kbd className="rounded border border-[#efe9de]/[0.16] bg-[#262421] px-1.5 py-0.5 font-mono text-[11px] text-[#efe9de]">
          Espace
        </kbd>{" "}
        à l&apos;instant précis où chaque phrase démarre. Touche{" "}
        <kbd className="rounded border border-[#efe9de]/[0.16] bg-[#262421] px-1.5 py-0.5 font-mono text-[11px] text-[#efe9de]">
          P
        </kbd>{" "}
        pour marquer une pause instrumentale.
      </p>

      {/* Cue teleprompter */}
      <div className="space-y-2 rounded-xl border border-[#efe9de]/[0.08] bg-[#12110f] p-4">
        {prevTarget && (
          <div className="flex items-center justify-between text-xs text-[#8a847a]">
            <span className="truncate">{prevTarget.word}</span>
            <span className="font-mono tabular-nums text-[#4cc38a]">
              {marks[marks.length - 1]?.start.toFixed(2)} s
              {marks[marks.length - 1]?.end !== undefined
                ? ` → ${marks[marks.length - 1]?.end?.toFixed(2)} s`
                : ""}
            </span>
          </div>
        )}

        {currentTarget ? (
          <div
            className="flex items-center justify-between gap-3 rounded-lg bg-[#1c1a18] px-4 py-3"
            style={{ borderLeft: `3px solid ${highlighterColor}` }}
          >
            <div>
              <span className="block font-mono text-[11px] text-[#8a847a]">
                Prochaine phrase #{nextIndex + 1}
              </span>
              <span className="mt-0.5 block text-lg font-semibold text-[#efe9de]">
                {currentTarget.word}
              </span>
            </div>
            <button
              type="button"
              onClick={handleTapNext}
              className="h-10 shrink-0 rounded-lg px-4 text-xs font-semibold text-[#12110f] transition-opacity hover:opacity-90"
              style={{ backgroundColor: highlighterColor }}
            >
              Taper (Espace)
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-lg border border-[#4cc38a]/30 bg-[#4cc38a]/10 px-4 py-3 text-sm text-[#efe9de]">
            <span>Toutes les phrases ont été calées.</span>
            <button
              type="button"
              onClick={handleApplyMarks}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#efe9de] px-3.5 text-xs font-semibold text-[#12110f] transition-opacity hover:opacity-90"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
              Appliquer le calage
            </button>
          </div>
        )}

        {upcomingTarget && (
          <div className="flex items-center justify-between text-xs text-[#8a847a]/70">
            <span className="truncate">Ensuite : {upcomingTarget.word}</span>
            <span className="font-mono tabular-nums">#{nextIndex + 2}</span>
          </div>
        )}
      </div>

      {/* Transport controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#efe9de]/[0.14] bg-[#262421] px-3 text-xs font-medium text-[#efe9de] transition-colors hover:border-[#efe9de]/[0.24]"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" strokeWidth={1.5} />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
                {marks.length > 0 && !isFinished ? "Reprendre" : "Démarrer"}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleStartOrRestart}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2.5 text-xs text-[#aaa398] transition-colors hover:text-[#efe9de]"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
            Recommencer
          </button>

          <button
            type="button"
            disabled={!isPlaying || marks.length === 0}
            onClick={handleMarkSilence}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2.5 text-xs text-[#aaa398] transition-colors hover:text-[#efe9de] disabled:opacity-35"
          >
            Fin de phrase (P)
          </button>

          <button
            type="button"
            disabled={marks.length === 0}
            onClick={handleUndoLast}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] px-2.5 text-xs text-[#aaa398] transition-colors hover:text-[#efe9de] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            Annuler
          </button>
        </div>

        {marks.length > 0 && !isFinished && (
          <button
            type="button"
            onClick={handleApplyMarks}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#efe9de] px-3 text-xs font-semibold text-[#12110f] transition-opacity hover:opacity-90"
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            Appliquer ({marks.length}/{targetItems.length})
          </button>
        )}
      </div>
    </div>
  );
}
