"use client";

import React from "react";
import { Activity, ChevronDown, ChevronUp } from "lucide-react";
import type { ActivityLogEntry } from "@/types/project";

interface ActivityLogPanelProps {
  entries: ActivityLogEntry[];
  expanded: boolean;
  onToggle: () => void;
}

export function ActivityLogPanel({
  entries,
  expanded,
  onToggle,
}: ActivityLogPanelProps) {
  if (entries.length === 0) return null;

  return (
    <div className="rounded-xl border border-white/[0.06] bg-[#111114]/70 px-3.5 py-2">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex min-w-0 items-center gap-2 text-[11px]">
          <Activity className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <span className="truncate text-zinc-400">{entries[0].message}</span>
        </div>
        <span className="shrink-0 text-zinc-500">
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {expanded && (
        <ul className="mt-2 space-y-1 border-t border-white/[0.06] pt-2 font-mono text-[11px]">
          {entries.slice(0, 10).map((entry) => (
            <li
              key={entry.id}
              className={`flex items-start gap-2 ${
                entry.kind === "ai"
                  ? "text-amber-300"
                  : entry.kind === "split"
                    ? "text-sky-300"
                    : entry.kind === "success"
                      ? "text-emerald-300/85"
                      : entry.kind === "error"
                        ? "text-red-300"
                        : "text-zinc-400"
              }`}
            >
              <span className="shrink-0 text-zinc-600">
                {new Date(entry.at).toLocaleTimeString("fr-FR", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
              <span>{entry.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
