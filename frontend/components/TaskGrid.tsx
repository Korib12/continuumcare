"use client";

import { useEffect, useState } from "react";
import type { Task } from "@/lib/types";

interface Props {
  tasks: Task[];
}

export default function TaskGrid({ tasks }: Props) {
  if (tasks.length === 0) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: 200,
          color: "var(--text2)",
          fontSize: 14,
        }}
      >
        Waiting for routing...
      </div>
    );
  }

  const displayed = tasks.slice(0, 4);
  while (displayed.length < 4) {
    displayed.push(null as unknown as Task);
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 16,
        padding: "4px 0",
      }}
    >
      {displayed.map((task, i) =>
        task ? (
          <TaskCard key={task.id} task={task} delay={i * 80} />
        ) : (
          <div
            key={`empty-${i}`}
            style={{
              borderRadius: 12,
              background: "#F0EDE7",
              minHeight: 120,
              border: "1.5px dashed #D8D4CE",
            }}
          />
        )
      )}
    </div>
  );
}

function TaskCard({ task, delay }: { task: Task; delay: number }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (task.status !== "running") {
      setProgress(task.status === "done" ? 100 : 0);
      return;
    }
    setProgress(0);
    const start = Date.now();
    const duration = 3000;
    const raf = requestAnimationFrame(function tick() {
      const elapsed = Date.now() - start;
      const p = Math.min((elapsed / duration) * 100, 100);
      setProgress(p);
      if (p < 100) requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [task.status]);

  const statusConfig = {
    pending: { label: "Pending", color: "#9E9B94", bg: "#F0EDE7" },
    running: { label: "Running", color: "#D97706", bg: "#FEF3C7" },
    done: { label: "Done", color: "#1D9E75", bg: "#E1F5EE" },
  }[task.status];

  return (
    <div
      style={{
        borderRadius: 12,
        background: "var(--surface2)",
        border: "1.5px solid #E2DED8",
        padding: "16px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        animation: `fade-in 0.3s ease ${delay}ms both`,
        boxShadow: task.status === "running"
          ? `0 0 0 2px ${task.assignedAgentColor}33`
          : "none",
        transition: "box-shadow 0.3s",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: "var(--text)",
            lineHeight: 1.3,
            flex: 1,
          }}
        >
          {task.name}
        </div>
        <div
          style={{
            padding: "3px 9px",
            borderRadius: 20,
            background: statusConfig.bg,
            color: statusConfig.color,
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.04em",
            whiteSpace: "nowrap",
          }}
        >
          {statusConfig.label}
        </div>
      </div>

      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 10px",
          borderRadius: 20,
          background: `${task.assignedAgentColor}15`,
          border: `1px solid ${task.assignedAgentColor}30`,
          alignSelf: "flex-start",
        }}
      >
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: task.assignedAgentColor,
          }}
        />
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: task.assignedAgentColor,
          }}
        >
          {task.assignedAgent}
        </span>
      </div>

      {/* Progress bar */}
      <div
        style={{
          height: 4,
          background: "#EDE9E3",
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${progress}%`,
            background:
              task.status === "done"
                ? "#1D9E75"
                : task.assignedAgentColor,
            borderRadius: 2,
            transition: "width 0.1s linear",
          }}
        />
      </div>
    </div>
  );
}
