"use client";

import { useEffect, useState } from "react";
import { getLatestSensors, approve, subscribeToStream } from "@/lib/api";
import type { ApprovalPayload, LogEntry, SensorReading } from "@/lib/types";

const PATIENT_ID = "demo_patient_001";
const POLL_INTERVAL = 5000;

let logId = 0;
function mkId() { return `cl-${++logId}`; }
function ts() { return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }

export default function CaregiverPage() {
  const [sensors, setSensors] = useState<SensorReading | null>(null);
  const [sensorError, setSensorError] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<ApprovalPayload | null>(null);
  const [approvalLoading, setApprovalLoading] = useState(false);
  const [approvalDone, setApprovalDone] = useState(false);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [showInstallPrompt, setShowInstallPrompt] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<unknown>(null);

  // Sensor polling
  useEffect(() => {
    let cancelled = false;
    async function poll() {
      if (cancelled) return;
      try {
        const data = await getLatestSensors(PATIENT_ID);
        if (!cancelled) { setSensors(data); setSensorError(false); }
      } catch { if (!cancelled) setSensorError(true); }
    }
    poll();
    const id = setInterval(poll, POLL_INTERVAL);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  // SSE stream for approvals and logs
  useEffect(() => {
    const close = subscribeToStream(PATIENT_ID, {
      onApprovalRequired: (payload) => {
        setPendingApproval(payload);
        setApprovalDone(false);
        addLog("Orchestrator", "Clinician approval required", "info");
      },
      onAgentUpdate: (agentId, _status, message) => {
        addLog(agentId, message, "info");
      },
      onConflict: (message) => {
        addLog("Safety Monitor", `Conflict: ${message}`, "conflict");
      },
      onConflictResolved: (message) => {
        addLog("Safety Monitor", message, "conflict_resolved");
      },
      onOutputReady: () => {
        addLog("System", "Care plan ready", "approved");
      },
      onSensorAlert: (message) => {
        addLog("Sensors", message, "conflict");
      },
    });
    return close;
  }, []);

  // PWA install prompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      const dismissed = localStorage.getItem("cc_install_dismissed");
      if (!dismissed) setShowInstallPrompt(true);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  function addLog(agentName: string, message: string, type: LogEntry["type"]) {
    setLog((prev) =>
      [
        ...prev,
        { id: mkId(), timestamp: ts(), agentId: agentName.toLowerCase(), agentName, message, type },
      ].slice(-50)
    );
  }

  async function handleApprove(action: "approve" | "reject") {
    if (!pendingApproval) return;
    setApprovalLoading(true);
    try {
      await approve({ patient_id: PATIENT_ID, run_id: pendingApproval.run_id, action });
      setApprovalDone(true);
      setPendingApproval(null);
      addLog("Clinician", `Decision: ${action}`, "approved");
    } catch { /* ignore */ } finally {
      setApprovalLoading(false);
    }
  }

  async function handleInstallClick() {
    if (!deferredPrompt) return;
    const promptEvent = deferredPrompt as { prompt: () => void; userChoice: Promise<{ outcome: string }> };
    promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === "accepted") setShowInstallPrompt(false);
    setDeferredPrompt(null);
  }

  const motionConfig: Record<string, { label: string; color: string; bg: string }> = {
    Moving: { label: "Moving", color: "#2563EB", bg: "#DBEAFE" },
    Still: { label: "Still", color: "#6B6860", bg: "#F3F4F6" },
    Alert: { label: "ALERT", color: "#fff", bg: "#D85A30" },
  };
  const mc = motionConfig[sensors?.motion_status ?? "Still"] ?? motionConfig.Still;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--surface)",
        display: "flex",
        flexDirection: "column",
        maxWidth: 430,
        margin: "0 auto",
      }}
    >
      {/* Header */}
      <div
        style={{
          background: "var(--teal)",
          padding: "16px 20px 14px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div>
          <div
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: 20,
              color: "#fff",
              letterSpacing: "-0.01em",
            }}
          >
            Continuum<span style={{ color: "#1D9E75" }}>Care</span>
          </div>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.6)", marginTop: 1 }}>
            Caregiver View
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "5px 12px",
            background: "rgba(29,158,117,0.2)",
            borderRadius: 20,
          }}
        >
          <div
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: "#1D9E75",
              animation: "pulse-dot 1.5s ease-in-out infinite",
            }}
          />
          <span style={{ fontSize: 12, color: "#7FE5C0", fontWeight: 600 }}>Live</span>
        </div>
      </div>

      {/* Alert active banner */}
      {sensors?.alert_active && (
        <div
          style={{
            background: "#D85A30",
            color: "#fff",
            padding: "16px 20px",
            display: "flex",
            alignItems: "center",
            gap: 10,
            animation: "pulse-banner 0.8s ease-in-out infinite",
          }}
        >
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: "#fff",
              animation: "pulse-dot 0.6s ease-in-out infinite",
            }}
          />
          <div>
            <div style={{ fontWeight: 800, fontSize: 15, letterSpacing: "0.04em" }}>
              ALERT ACTIVE
            </div>
            <div style={{ fontSize: 12, opacity: 0.9 }}>Patient needs immediate attention</div>
          </div>
        </div>
      )}

      <div style={{ flex: 1, padding: "20px 16px", display: "flex", flexDirection: "column", gap: 16 }}>

        {/* BPM card */}
        <div
          style={{
            background: "var(--surface2)",
            borderRadius: 16,
            padding: "24px",
            textAlign: "center",
            border: sensors?.alert_active ? "2px solid var(--coral)" : "1.5px solid #E2DED8",
            boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>
            Heart Rate
          </div>
          <div
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: 72,
              lineHeight: 1,
              color: sensors?.alert_active ? "var(--coral)" : "var(--teal-mid)",
              transition: "color 0.3s",
            }}
          >
            {sensors?.heart_rate ?? "--"}
          </div>
          <div style={{ fontSize: 16, color: "var(--text2)", marginBottom: 16 }}>BPM</div>

          <div style={{ display: "flex", justifyContent: "center", gap: 12 }}>
            <div
              style={{
                padding: "6px 18px",
                borderRadius: 20,
                background: mc.bg,
                color: mc.color,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              {mc.label}
            </div>
          </div>

          {sensorError && (
            <div style={{ marginTop: 10, fontSize: 12, color: "var(--text2)" }}>
              Sensor connection lost
            </div>
          )}
        </div>

        {/* Pending approval card */}
        {pendingApproval && !approvalDone && (
          <div
            style={{
              background: "var(--surface2)",
              borderRadius: 12,
              border: "2px solid var(--amber)",
              overflow: "hidden",
              animation: "fade-in 0.3s ease forwards",
            }}
          >
            <div
              style={{
                background: "var(--amber-light)",
                padding: "12px 16px",
                borderBottom: "1px solid #FDE68A",
                display: "flex",
                alignItems: "center",
                gap: 8,
                animation: "pulse-banner 2s ease-in-out infinite",
              }}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: "var(--amber)",
                  animation: "pulse-dot 1s infinite",
                }}
              />
              <span style={{ fontSize: 13, fontWeight: 800, color: "#92400E" }}>
                PENDING APPROVAL
              </span>
            </div>
            <div style={{ padding: "14px 16px" }}>
              <p style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.6, marginBottom: 14 }}>
                {pendingApproval.recommendation}
              </p>
              <div style={{ display: "flex", gap: 10 }}>
                <button
                  onClick={() => handleApprove("approve")}
                  disabled={approvalLoading}
                  style={{
                    flex: 1,
                    padding: "11px",
                    background: "var(--teal)",
                    color: "#fff",
                    border: "none",
                    borderRadius: 8,
                    fontSize: 14,
                    fontWeight: 700,
                    fontFamily: "'Instrument Sans', sans-serif",
                    cursor: approvalLoading ? "not-allowed" : "pointer",
                  }}
                >
                  ✓ Approve
                </button>
                <button
                  onClick={() => handleApprove("reject")}
                  disabled={approvalLoading}
                  style={{
                    flex: 1,
                    padding: "11px",
                    background: "transparent",
                    color: "var(--coral)",
                    border: "2px solid var(--coral)",
                    borderRadius: 8,
                    fontSize: 14,
                    fontWeight: 700,
                    fontFamily: "'Instrument Sans', sans-serif",
                    cursor: approvalLoading ? "not-allowed" : "pointer",
                  }}
                >
                  ✕ Reject
                </button>
              </div>
            </div>
          </div>
        )}

        {approvalDone && (
          <div
            style={{
              padding: "12px 16px",
              background: "var(--teal-light)",
              borderRadius: 10,
              color: "var(--teal)",
              fontSize: 13,
              fontWeight: 600,
              textAlign: "center",
              animation: "fade-in 0.3s ease forwards",
            }}
          >
            ✓ Decision recorded
          </div>
        )}

        {/* Recent log */}
        <div
          style={{
            background: "var(--surface2)",
            borderRadius: 12,
            border: "1.5px solid #E2DED8",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "12px 16px",
              borderBottom: "1px solid #F0EDE7",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--text2)",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            Recent Activity
          </div>
          <div style={{ padding: "8px" }}>
            {log.length === 0 ? (
              <div style={{ padding: "12px", fontSize: 13, color: "var(--text2)", textAlign: "center" }}>
                No activity yet...
              </div>
            ) : (
              log
                .slice(-5)
                .reverse()
                .map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 6,
                      marginBottom: 4,
                      background:
                        entry.type === "conflict"
                          ? "#FEF2F2"
                          : entry.type === "approved" || entry.type === "conflict_resolved"
                          ? "#F0FDF4"
                          : "transparent",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 2 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text2)" }}>
                        {entry.agentName}
                      </span>
                      <span style={{ fontSize: 10, color: "var(--text2)" }}>{entry.timestamp}</span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text)", lineHeight: 1.5 }}>
                      {entry.message}
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>

      {/* Install prompt */}
      {showInstallPrompt && (
        <div
          style={{
            position: "fixed",
            bottom: 20,
            left: 16,
            right: 16,
            background: "var(--teal)",
            color: "#fff",
            borderRadius: 12,
            padding: "16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
            zIndex: 100,
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Add to Home Screen</div>
            <div style={{ fontSize: 12, opacity: 0.8, marginTop: 2 }}>Get instant caregiver alerts</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => {
                localStorage.setItem("cc_install_dismissed", "1");
                setShowInstallPrompt(false);
              }}
              style={{
                padding: "7px 12px",
                background: "rgba(255,255,255,0.15)",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                fontSize: 12,
                fontFamily: "'Instrument Sans', sans-serif",
                cursor: "pointer",
              }}
            >
              Later
            </button>
            <button
              onClick={handleInstallClick}
              style={{
                padding: "7px 14px",
                background: "#1D9E75",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 700,
                fontFamily: "'Instrument Sans', sans-serif",
                cursor: "pointer",
              }}
            >
              Install
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
