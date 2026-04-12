"use client";

import { useEffect, useRef } from "react";
import type { LogEntry } from "@/lib/types";

const AGENT_COLORS: Record<string, string> = {
  orchestrator: "#7C3AED",
  clarifier: "#2563EB",
  clinical: "#1D9E75",
  content: "#D97706",
  safety: "#D85A30",
  system: "#6B6860",
};

const TYPE_COLORS: Record<string, string> = {
  conflict: "#D85A30",
  conflict_resolved: "#1D9E75",
  approved: "#1D9E75",
  error: "#D85A30",
};

interface Props {
  entries: LogEntry[];
}

export default function AgentLog({ entries }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries]);

  if (entries.length === 0) {
    return (
      <div
        style={{
          padding: "24px 16px",
          textAlign: "center",
          color: "var(--text2)",
          fontSize: 13,
        }}
      >
        Pipeline activity will appear here...
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        overflowY: "auto",
        flex: 1,
      }}
    >
      {entries.slice(-100).map((entry) => {
        const agentColor =
          TYPE_COLORS[entry.type] ??
          AGENT_COLORS[entry.agentId] ??
          "#6B6860";

        return (
          <div
            key={entry.id}
            style={{
              padding: "8px 12px",
              borderRadius: 6,
              background: entry.type === "conflict"
                ? "#FEF2F2"
                : entry.type === "conflict_resolved" || entry.type === "approved"
                ? "#F0FDF4"
                : "transparent",
              borderLeft: `3px solid ${agentColor}`,
              animation: "slide-in 0.2s ease forwards",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                marginBottom: 3,
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: agentColor,
                  flexShrink: 0,
                  display: "inline-block",
                }}
              />
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: agentColor,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                {entry.agentName}
              </span>
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: 10,
                  color: "var(--text2)",
                  flexShrink: 0,
                }}
              >
                {entry.timestamp}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: "var(--text)", lineHeight: 1.5 }}>
              {entry.message}
            </div>
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
