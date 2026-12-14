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
    <div className="rounded-xl border border-[#efe9de]/[0.08] bg-[#1c1a18] px-4 py-2">
      <button
        type="button"
        onClick={onToggle}
        className="flex h-7 w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Activity
            className="h-4 w-4 shrink-0 text-[#8a847a]"
            strokeWidth={1.5}
          />
          <span className="truncate text-[#aaa398]">{entries[0].message}</span>
        </div>
        <span className="shrink-0 text-[#8a847a]">
          {expanded ? (
            <ChevronUp className="h-4 w-4" strokeWidth={1.5} />
          ) : (
            <ChevronDown className="h-4 w-4" strokeWidth={1.5} />
          )}
        </span>
      </button>

      {expanded && (
        <ul className="mt-2 space-y-1.5 border-t border-[#efe9de]/[0.08] pt-2 font-mono text-xs tabular-nums">
          {entries.slice(0, 10).map((entry) => (
            <li
              key={entry.id}
              className={`flex items-start gap-3 ${
                entry.kind === "success"
                  ? "text-[#4cc38a]"
                  : entry.kind === "error"
                    ? "text-[#e5484d]"
                    : "text-[#aaa398]"
              }`}
            >
              <span className="shrink-0 text-[#8a847a]">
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
