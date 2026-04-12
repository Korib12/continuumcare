"use client";

import type { AgentStatusValue } from "@/lib/types";

export interface RosterAgent {
  id: string;
  name: string;
  role: string;
  color: string;
  icon: string;
}

export const AGENTS: RosterAgent[] = [
  { id: "orchestrator", name: "Orchestrator", role: "Task routing & coordination", color: "#7C3AED", icon: "⬡" },
  { id: "clarifier", name: "Groq Clarifier", role: "Rapid clinical disambiguation", color: "#2563EB", icon: "◎" },
  { id: "clinical", name: "Mistral Clinical", role: "Evidence-based reasoning", color: "#1D9E75", icon: "✦" },
  { id: "content", name: "Content Agent", role: "Patient-safe communication", color: "#D97706", icon: "✐" },
  { id: "safety", name: "Safety Monitor", role: "Conflict & risk detection", color: "#D85A30", icon: "⚑" },
];

interface Props {
  statuses: Record<string, AgentStatusValue>;
}

export default function AgentRoster({ statuses }: Props) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {AGENTS.map((agent) => {
        const status = statuses[agent.id] ?? "idle";
        return (
          <AgentRow key={agent.id} agent={agent} status={status} />
        );
      })}
    </div>
  );
}

function AgentRow({
  agent,
  status,
}: {
  agent: RosterAgent;
  status: AgentStatusValue;
}) {
  const statusColor = getStatusColor(status);
  const isPulsing = status === "thinking" || status === "flagged";

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px",
        borderRadius: 8,
        background: "rgba(255,255,255,0.07)",
        transition: "background 0.2s",
      }}
    >
      {/* Icon badge */}
      <div
        style={{
          width: 32,
          height: 32,
          borderRadius: 8,
          background: `${agent.color}22`,
          border: `1.5px solid ${agent.color}44`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 14,
          color: agent.color,
          flexShrink: 0,
        }}
      >
        {agent.icon}
      </div>

      {/* Info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "#fff",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {agent.name}
        </div>
        <div
          style={{
            fontSize: 11,
            color: "rgba(255,255,255,0.5)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {agent.role}
        </div>
      </div>

      {/* Status dot */}
      <div style={{ position: "relative", flexShrink: 0 }}>
        {isPulsing && (
          <div
            style={{
              position: "absolute",
              inset: -3,
              borderRadius: "50%",
              border: `2px solid ${statusColor}`,
              animation: "pulse-ring 1.5s ease-out infinite",
              color: statusColor,
            }}
          />
        )}
        <div
          style={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: statusColor,
            animation: isPulsing ? "pulse-dot 1.5s ease-in-out infinite" : "none",
          }}
        />
      </div>
    </div>
  );
}

function getStatusColor(status: AgentStatusValue): string {
  switch (status) {
    case "thinking":
      return "var(--agent-thinking)";
    case "done":
      return "var(--agent-done)";
    case "flagged":
      return "var(--agent-flagged)";
    default:
      return "var(--agent-idle)";
  }
}
