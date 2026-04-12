"use client";

import { useEffect, useState } from "react";
import { getLatestSensors } from "@/lib/api";
import type { SensorReading } from "@/lib/types";

const PATIENT_ID = "demo_patient_001";
const POLL_INTERVAL = 5000;

interface Props {
  compact?: boolean;
}

export default function SensorWidget({ compact }: Props) {
  const [data, setData] = useState<SensorReading | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      if (cancelled) return;
      try {
        const reading = await getLatestSensors(PATIENT_ID);
        if (!cancelled) {
          setData(reading);
          setError(false);
        }
      } catch {
        if (!cancelled) setError(true);
      }
    }

    poll();
    const id = setInterval(poll, POLL_INTERVAL);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const motionConfig = {
    Moving: { label: "Moving", color: "#2563EB", bg: "#EFF6FF" },
    Still: { label: "Still", color: "#6B6860", bg: "#F3F4F6" },
    Alert: { label: "ALERT", color: "#fff", bg: "#D85A30" },
  };

  const motionStatus = data?.motion_status ?? "Still";
  const mc = motionConfig[motionStatus] ?? motionConfig.Still;

  if (compact) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {data?.alert_active && (
          <div
            style={{
              padding: "8px 12px",
              background: "#D85A30",
              color: "#fff",
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 700,
              textAlign: "center",
              animation: "pulse-banner 1s ease-in-out infinite",
            }}
          >
            SENSOR ALERT ACTIVE
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <span style={{ fontSize: 32, fontWeight: 700, color: "var(--teal-mid)", fontFamily: "'DM Serif Display', serif" }}>
              {data?.heart_rate ?? "--"}
            </span>
            <span style={{ fontSize: 14, color: "var(--text2)", marginLeft: 4 }}>BPM</span>
          </div>
          <div
            style={{
              padding: "5px 12px",
              borderRadius: 20,
              background: mc.bg,
              color: mc.color,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {mc.label}
          </div>
        </div>
        {error && <div style={{ fontSize: 11, color: "var(--text2)" }}>Sensor offline</div>}
      </div>
    );
  }

  return (
    <div
      style={{
        background: "var(--surface2)",
        borderRadius: 12,
        border: "1.5px solid #E2DED8",
        overflow: "hidden",
      }}
    >
      {/* Alert banner */}
      {data?.alert_active && (
        <div
          style={{
            padding: "10px 16px",
            background: "#D85A30",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            gap: 8,
            animation: "pulse-banner 1s ease-in-out infinite",
          }}
        >
          <div
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: "#fff",
              animation: "pulse-dot 0.8s ease-in-out infinite",
            }}
          />
          <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: "0.06em" }}>
            ALERT ACTIVE
          </span>
        </div>
      )}

      <div style={{ padding: "14px 16px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "var(--text2)",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            Live Sensors
          </span>
          <div
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: error ? "#9E9B94" : "#1D9E75",
              animation: error ? "none" : "pulse-dot 2s ease-in-out infinite",
            }}
          />
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", gap: 4, marginBottom: 12 }}>
          <span
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: 44,
              lineHeight: 1,
              color: data?.alert_active ? "var(--coral)" : "var(--teal-mid)",
              fontWeight: 400,
              transition: "color 0.3s",
            }}
          >
            {data?.heart_rate ?? "--"}
          </span>
          <span
            style={{
              fontSize: 15,
              color: "var(--text2)",
              marginBottom: 4,
              fontWeight: 600,
            }}
          >
            BPM
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12, color: "var(--text2)" }}>Motion:</span>
          <span
            style={{
              padding: "3px 10px",
              borderRadius: 20,
              background: mc.bg,
              color: mc.color,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {mc.label}
          </span>
        </div>

        {error && (
          <div style={{ marginTop: 8, fontSize: 11, color: "var(--text2)" }}>
            Unable to reach sensor endpoint
          </div>
        )}
      </div>
    </div>
  );
}
