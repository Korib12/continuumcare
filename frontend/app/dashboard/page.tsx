"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AgentRoster, { AGENTS } from "@/components/AgentRoster";
import AgentLog from "@/components/AgentLog";
import ApprovalGate from "@/components/ApprovalGate";
import CarePlanOutput from "@/components/CarePlanOutput";
import SensorWidget from "@/components/SensorWidget";
import TaskGrid from "@/components/TaskGrid";
import { runPipeline, subscribeToStream } from "@/lib/api";
import type {
  AgentStatusValue,
  ApprovalPayload,
  CarePlan,
  LogEntry,
  PipelinePhase,
  Task,
} from "@/lib/types";

const PATIENT_ID = "demo_patient_001";
const PHASES: { id: PipelinePhase; label: string }[] = [
  { id: "input", label: "Input" },
  { id: "routing", label: "Routing" },
  { id: "agents", label: "Agents Working" },
  { id: "approval", label: "Approval Gate" },
  { id: "careplan", label: "Care Plan" },
  { id: "ongoing", label: "Ongoing Care" },
];

const QUICK_LOAD = {
  "Post-Surgical": `72-year-old female, post right hip replacement surgery day 3. History of hypertension, type 2 diabetes. On warfarin for prior DVT. Presenting with surgical site swelling, pain 7/10, and mild confusion. Current medications: warfarin 5mg, metformin 500mg, lisinopril 10mg, oxycodone 5mg PRN. Family reports patient fell trying to get to bathroom unassisted last night.`,
  DementiaOS: `81-year-old male with moderate Alzheimer's dementia, lives with adult daughter. Recent MMSE 16/30. History of atrial fibrillation, hypertension. On rivastigmine patch, apixaban, amlodipine. Daughter reports increased agitation at night, refusing medications twice this week, and one episode of wandering outside at 2am. No acute physical complaints but weight loss of 8 lbs over 2 months.`,
};

let logIdCounter = 0;

function makeLogId() {
  return `log-${++logIdCounter}`;
}

function timestamp() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function DashboardPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<PipelinePhase>("input");
  const [agentStatuses, setAgentStatuses] = useState<Record<string, AgentStatusValue>>(() =>
    Object.fromEntries(AGENTS.map((a) => [a.id, "idle"]))
  );
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [approvalPayload, setApprovalPayload] = useState<ApprovalPayload | null>(null);
  const [carePlan, setCarePlan] = useState<CarePlan | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [conflictResolved, setConflictResolved] = useState(false);
  const [scenario, setScenario] = useState("");
  const [patientInfo, setPatientInfo] = useState<{
    name: string;
    age: string;
    diagnoses: string;
    medications: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);

  const closeStreamRef = useRef<(() => void) | null>(null);

  // Load patient info from session
  useEffect(() => {
    const raw = sessionStorage.getItem("cc_patient");
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        setPatientInfo(parsed);
        setScenario(parsed.scenario ?? "");
      } catch {}
    }
  }, []);

  // Start SSE stream automatically if coming from landing page
  useEffect(() => {
    const raw = sessionStorage.getItem("cc_patient");
    console.log("[dashboard] cc_patient raw:", raw);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const input_text = parsed.input_text;
        console.log("[dashboard] input_text:", input_text);
        if (input_text) {
          setPhase("routing");
          addLog("system", "System", "Connecting to pipeline stream...", "info");
          const close = subscribeToStream(PATIENT_ID, {
            ...makeCallbacks(),
            onConnected: async () => {
              try {
                await runPipeline({ patient_id: PATIENT_ID, input_text, roster: "medical" });
                addLog("system", "System", "Pipeline started", "info");
              } catch {
                addLog("system", "System", "Failed to start pipeline", "error");
              }
            },
          });
          closeStreamRef.current = close;
        }
      } catch {}
    }
    return () => {
      closeStreamRef.current?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addLog(
    agentId: string,
    agentName: string,
    message: string,
    type: LogEntry["type"] = "info"
  ) {
    setLogEntries((prev) => [
      ...prev,
      { id: makeLogId(), timestamp: timestamp(), agentId, agentName, message, type },
    ]);
  }

  function makeCallbacks() {
    return {
      onRouting: (incoming: Task[]) => {
        setTasks(incoming);
        setPhase("routing");
        addLog("orchestrator", "Orchestrator", `Routing: ${incoming.length} tasks decomposed`, "info");
        setTimeout(() => {
          setPhase("agents");
          setTasks((t) =>
            t.map((task) => ({ ...task, status: "running" as const }))
          );
        }, 1200);
      },
      onAgentUpdate: (agentId: string, status: string, message: string) => {
        setAgentStatuses((prev) => ({
          ...prev,
          [agentId]: (status as AgentStatusValue) ?? "thinking",
        }));
        const agent = AGENTS.find((a) => a.id === agentId);
        addLog(agentId, agent?.name ?? agentId, message, "info");
        if (status === "done") {
          setTasks((prev) =>
            prev.map((t) =>
              t.assignedAgent.toLowerCase().includes(agentId.toLowerCase())
                ? { ...t, status: "done" as const }
                : t
            )
          );
        }
      },
      onConflict: (message: string) => {
        setConflictMsg(message);
        setConflictResolved(false);
        setAgentStatuses((prev) => ({ ...prev, safety: "flagged" }));
        addLog("safety", "Safety Monitor", message, "conflict");
      },
      onConflictResolved: (message: string) => {
        setConflictResolved(true);
        setConflictMsg(null);
        setAgentStatuses((prev) => ({ ...prev, safety: "done" }));
        addLog("safety", "Safety Monitor", message, "conflict_resolved");
      },
      onApprovalRequired: (payload: ApprovalPayload) => {
        setApprovalPayload(payload);
        setPhase("approval");
        addLog(
          "orchestrator",
          "Orchestrator",
          "Pipeline paused — awaiting clinician approval",
          "info"
        );
      },
      onOutputReady: (plan: CarePlan) => {
        setCarePlan(plan);
        setPhase("careplan");
        setAgentStatuses(Object.fromEntries(AGENTS.map((a) => [a.id, "done"])));
        addLog("orchestrator", "Orchestrator", "Care plan generated successfully", "approved");
      },
      onSensorAlert: (message: string) => {
        addLog("safety", "Safety Monitor", `SENSOR ALERT: ${message}`, "conflict");
      },
      onError: () => {
        addLog("system", "System", "Stream connection lost", "error");
      },
    };
  }

  async function handleRunFromDashboard() {
    if (!scenario.trim()) return;
    setLoading(true);
    setInputError(null);
    closeStreamRef.current?.();

    // Reset state
    setPhase("routing");
    setTasks([]);
    setCarePlan(null);
    setApprovalPayload(null);
    setConflictMsg(null);
    setConflictResolved(false);
    setAgentStatuses(Object.fromEntries(AGENTS.map((a) => [a.id, "idle"])));

    const input_text = [
      patientInfo?.name ? `Patient: ${patientInfo.name}` : "",
      patientInfo?.age ? `Age: ${patientInfo.age}` : "",
      patientInfo?.diagnoses ? `Diagnoses: ${patientInfo.diagnoses}` : "",
      patientInfo?.medications ? `Medications: ${patientInfo.medications}` : "",
      `Clinical Scenario: ${scenario}`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const close = subscribeToStream(PATIENT_ID, {
        ...makeCallbacks(),
        onConnected: async () => {
          try {
            await runPipeline({ patient_id: PATIENT_ID, input_text, roster: "medical" });
            addLog("system", "System", "Pipeline started", "info");
          } catch (err) {
            setInputError(err instanceof Error ? err.message : "Failed to start");
            setPhase("input");
          } finally {
            setLoading(false);
          }
        },
      });
      closeStreamRef.current = close;
    } catch (err) {
      setInputError(err instanceof Error ? err.message : "Failed to start");
      setPhase("input");
      setLoading(false);
    }
  }

  function handleQuickLoad(key: keyof typeof QUICK_LOAD) {
    setScenario(QUICK_LOAD[key]);
  }

  const patientInitials = patientInfo?.name
    ? patientInfo.name
        .split(" ")
        .map((w) => w[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "PT";

  const diagnosisTags = patientInfo?.diagnoses
    ? patientInfo.diagnoses.split(",").map((d) => d.trim()).filter(Boolean)
    : [];

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden", background: "var(--surface)" }}>
      {/* ── LEFT SIDEBAR ── */}
      <aside
        style={{
          width: 260,
          background: "var(--teal)",
          display: "flex",
          flexDirection: "column",
          overflowY: "auto",
          flexShrink: 0,
        }}
      >
        {/* Logo */}
        <div
          style={{
            padding: "20px 16px 14px",
            borderBottom: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: 20,
              color: "#fff",
              letterSpacing: "-0.02em",
            }}
          >
            Continuum<span style={{ color: "#1D9E75" }}>Care</span>
          </div>
          <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", marginTop: 2 }}>
            Multi-Agent Clinical AI
          </div>
        </div>

        {/* Patient Card */}
        <div
          style={{
            margin: "14px 12px",
            padding: "14px",
            background: "rgba(255,255,255,0.08)",
            borderRadius: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: "50%",
                background: "#1D9E75",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: "'DM Serif Display', serif",
                fontSize: 16,
                color: "#fff",
                flexShrink: 0,
              }}
            >
              {patientInitials}
            </div>
            <div>
              <div
                style={{
                  fontFamily: "'DM Serif Display', serif",
                  fontSize: 15,
                  color: "#fff",
                }}
              >
                {patientInfo?.name || "Demo Patient"}
              </div>
              {patientInfo?.age && (
                <div style={{ fontSize: 12, color: "rgba(255,255,255,0.55)" }}>
                  Age {patientInfo.age}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {diagnosisTags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                style={{
                  padding: "2px 8px",
                  background: "rgba(29,158,117,0.25)",
                  color: "#7FE5C0",
                  borderRadius: 20,
                  fontSize: 10,
                  fontWeight: 600,
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* Quick load */}
        <div style={{ padding: "0 12px", marginBottom: 12 }}>
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "rgba(255,255,255,0.4)",
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              marginBottom: 6,
            }}
          >
            Quick Load
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {(Object.keys(QUICK_LOAD) as (keyof typeof QUICK_LOAD)[]).map((key) => (
              <button
                key={key}
                onClick={() => handleQuickLoad(key)}
                style={{
                  padding: "7px 12px",
                  background: "rgba(255,255,255,0.08)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  borderRadius: 6,
                  color: "rgba(255,255,255,0.8)",
                  fontSize: 12,
                  fontWeight: 500,
                  fontFamily: "'Instrument Sans', sans-serif",
                  cursor: "pointer",
                  textAlign: "left",
                  transition: "background 0.15s",
                }}
              >
                {key}
              </button>
            ))}
          </div>
        </div>

        {/* Agent Roster */}
        <div style={{ padding: "0 12px", flex: 1 }}>
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "rgba(255,255,255,0.4)",
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              marginBottom: 8,
            }}
          >
            Agent Roster
          </div>
          <AgentRoster statuses={agentStatuses} />
        </div>

        {/* Nav to caregiver */}
        <div style={{ padding: "12px", borderTop: "1px solid rgba(255,255,255,0.1)", display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            onClick={() => router.push("/caregiver")}
            style={{ width: "100%", padding: "9px 12px", background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8, color: "rgba(255,255,255,0.75)", fontSize: 12, fontWeight: 600, fontFamily: "'Instrument Sans', sans-serif", cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
          >
            <span>👩‍⚕️</span> Caregiver View
          </button>
          <button
            onClick={() => router.push("/patient")}
            style={{ width: "100%", padding: "9px 12px", background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 8, color: "rgba(255,255,255,0.75)", fontSize: 12, fontWeight: 600, fontFamily: "'Instrument Sans', sans-serif", cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
          >
            <span>🧓</span> Patient View
          </button>
        </div>
      </aside>

      {/* ── CENTER MAIN ── */}
      <main style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Phase tab bar */}
        <div
          style={{
            display: "flex",
            gap: 2,
            padding: "12px 20px 0",
            borderBottom: "1px solid #E2DED8",
            background: "var(--surface2)",
            overflowX: "auto",
            flexShrink: 0,
          }}
        >
          {PHASES.map(({ id, label }) => {
            const active = phase === id;
            return (
              <button
                key={id}
                onClick={() => setPhase(id)}
                style={{
                  padding: "8px 16px",
                  border: "none",
                  borderBottom: active ? "3px solid var(--teal-mid)" : "3px solid transparent",
                  background: "transparent",
                  color: active ? "var(--teal)" : "var(--text2)",
                  fontSize: 13,
                  fontWeight: active ? 700 : 500,
                  fontFamily: "'Instrument Sans', sans-serif",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  transition: "all 0.15s",
                  marginBottom: -1,
                }}
              >
                {id === "approval" && approvalPayload ? (
                  <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: "var(--amber)",
                        display: "inline-block",
                        animation: "pulse-dot 1s infinite",
                      }}
                    />
                    {label}
                  </span>
                ) : (
                  label
                )}
              </button>
            );
          })}
        </div>

        {/* Conflict banners */}
        {conflictMsg && !conflictResolved && (
          <div
            style={{
              margin: "0 20px",
              marginTop: 12,
              padding: "10px 16px",
              background: "#FEF2F2",
              border: "1.5px solid #FECACA",
              borderRadius: 8,
              color: "#B91C1C",
              fontSize: 13,
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: 8,
              animation: "fade-in 0.3s ease forwards",
            }}
          >
            <span>⚠</span> CONFLICT DETECTED: {conflictMsg}
          </div>
        )}
        {conflictResolved && (
          <div
            style={{
              margin: "0 20px",
              marginTop: 12,
              padding: "10px 16px",
              background: "#F0FDF4",
              border: "1.5px solid #BBF7D0",
              borderRadius: 8,
              color: "#166534",
              fontSize: 13,
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: 8,
              animation: "fade-in 0.3s ease forwards",
            }}
          >
            <span>✓</span> Conflict resolved by Safety Monitor
          </div>
        )}

        {/* Phase content */}
        <div style={{ flex: 1, overflowY: "auto", padding: "20px" }}>
          {phase === "input" && (
            <InputPhase
              scenario={scenario}
              setScenario={setScenario}
              onRun={handleRunFromDashboard}
              loading={loading}
              error={inputError}
            />
          )}

          {(phase === "routing" || phase === "agents") && (
            <div>
              <div style={{ marginBottom: 16 }}>
                <h2
                  style={{
                    fontFamily: "'DM Serif Display', serif",
                    fontSize: 22,
                    color: "var(--text)",
                    marginBottom: 4,
                  }}
                >
                  {phase === "routing" ? "Task Decomposition" : "Agents Working"}
                </h2>
                <p style={{ fontSize: 13, color: "var(--text2)" }}>
                  {phase === "routing"
                    ? "Orchestrator is routing the clinical scenario to specialist agents."
                    : "Agents are analyzing in parallel. Watch their progress in real time."}
                </p>
              </div>
              <TaskGrid tasks={tasks} />
            </div>
          )}

          {phase === "approval" && approvalPayload && (
            <div>
              <ApprovalGate
                payload={approvalPayload}
                onDecision={() => {
                  setApprovalPayload(null);
                  setPhase("careplan");
                }}
              />
            </div>
          )}

          {phase === "approval" && !approvalPayload && (
            <div style={{ textAlign: "center", padding: "48px 24px", color: "var(--text2)" }}>
              No pending approval.
            </div>
          )}

          {phase === "careplan" && carePlan && (
            <div>
              <div style={{ marginBottom: 16 }}>
                <h2
                  style={{
                    fontFamily: "'DM Serif Display', serif",
                    fontSize: 22,
                    color: "var(--text)",
                    marginBottom: 4,
                  }}
                >
                  Generated Care Plan
                </h2>
                <p style={{ fontSize: 13, color: "var(--text2)" }}>
                  Approved and finalized by the clinical pipeline.
                </p>
              </div>
              <CarePlanOutput carePlan={carePlan} />
            </div>
          )}

          {phase === "careplan" && !carePlan && (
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
              Waiting for care plan output...
            </div>
          )}

          {phase === "ongoing" && (
            <OngoingPhase agentStatuses={agentStatuses} />
          )}
        </div>
      </main>

      {/* ── RIGHT PANEL ── */}
      <aside
        style={{
          width: 280,
          borderLeft: "1px solid #E2DED8",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          background: "var(--surface2)",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            padding: "14px 16px",
            borderBottom: "1px solid #E2DED8",
            fontWeight: 700,
            fontSize: 13,
            color: "var(--text)",
          }}
        >
          Agent Communication Log
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "8px 8px" }}>
          <AgentLog entries={logEntries} />
        </div>
        <div style={{ padding: "12px", borderTop: "1px solid #E2DED8", flexShrink: 0 }}>
          <SensorWidget />
        </div>
      </aside>
    </div>
  );
}

function InputPhase({
  scenario,
  setScenario,
  onRun,
  loading,
  error,
}: {
  scenario: string;
  setScenario: (v: string) => void;
  onRun: () => void;
  loading: boolean;
  error: string | null;
}) {
  return (
    <div style={{ maxWidth: 620 }}>
      <h2
        style={{
          fontFamily: "'DM Serif Display', serif",
          fontSize: 22,
          color: "var(--text)",
          marginBottom: 4,
        }}
      >
        Re-run Pipeline
      </h2>
      <p style={{ fontSize: 13, color: "var(--text2)", marginBottom: 20 }}>
        Modify the clinical scenario and re-run the agent pipeline.
      </p>
      <textarea
        value={scenario}
        onChange={(e) => setScenario(e.target.value)}
        rows={8}
        placeholder="Describe the clinical scenario..."
        style={{
          width: "100%",
          padding: "14px",
          border: "1.5px solid #E2DED8",
          borderRadius: 10,
          fontSize: 14,
          fontFamily: "'Instrument Sans', sans-serif",
          color: "var(--text)",
          background: "var(--surface2)",
          resize: "vertical",
          outline: "none",
          marginBottom: 14,
        }}
      />
      {error && (
        <div
          style={{
            padding: "10px 14px",
            background: "#FEE2E2",
            borderRadius: 8,
            color: "#B91C1C",
            fontSize: 13,
            marginBottom: 14,
          }}
        >
          {error}
        </div>
      )}
      <button
        onClick={onRun}
        disabled={loading || !scenario.trim()}
        style={{
          padding: "13px 28px",
          background: loading || !scenario.trim() ? "#9E9B94" : "var(--teal)",
          color: "#fff",
          border: "none",
          borderRadius: 8,
          fontSize: 14,
          fontWeight: 700,
          fontFamily: "'Instrument Sans', sans-serif",
          cursor: loading || !scenario.trim() ? "not-allowed" : "pointer",
        }}
      >
        {loading ? "Starting..." : "Run Pipeline"}
      </button>
    </div>
  );
}

function OngoingPhase({ agentStatuses }: { agentStatuses: Record<string, AgentStatusValue> }) {
  const [sensors, setSensors] = useState<{ heart_rate: number | null; motion_status: string; alert_active: boolean; spo2: number | null; steps: number | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      if (cancelled) return;
      try {
        const { getLatestSensors } = await import("@/lib/api");
        const data = await getLatestSensors("demo_patient_001");
        if (!cancelled) setSensors(data as typeof sensors);
      } catch {}
    }
    poll();
    const id = setInterval(poll, 5000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  const hr = sensors?.heart_rate;
  const motionStatus = sensors?.motion_status ?? "unknown";
  const alertActive = sensors?.alert_active ?? false;
  const fallRisk = alertActive || motionStatus === "fall_detected" ? "ELEVATED" : motionStatus === "wandering" ? "Wandering detected" : "Low risk";
  const fallAlert = fallRisk !== "Low risk";

  const cards = [
    {
      id: "vitals",
      label: "Heart Rate",
      sub: "Live sensor reading",
      value: hr != null ? `${hr} bpm` : "No signal",
      alert: hr != null && (hr > 100 || hr < 50),
      color: "#D85A30",
    },
    {
      id: "spo2",
      label: "Blood Oxygen (SpO₂)",
      sub: "Live sensor reading",
      value: sensors?.spo2 != null ? `${sensors.spo2}%` : "No signal",
      alert: sensors?.spo2 != null && sensors.spo2 < 94,
      color: "#2563EB",
    },
    {
      id: "fall",
      label: "Fall & Motion Risk",
      sub: "Based on motion sensor",
      value: fallRisk,
      alert: fallAlert,
      color: "#D85A30",
    },
    {
      id: "steps",
      label: "Activity Today",
      sub: "Step count from sensor",
      value: sensors?.steps != null ? `${sensors.steps} steps` : "No signal",
      alert: false,
      color: "#1D9E75",
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 22, color: "var(--text)", marginBottom: 4 }}>
          Ongoing Care Monitoring
        </h2>
        <p style={{ fontSize: 13, color: "var(--text2)" }}>
          Live sensor data from patient device. Updates every 5 seconds.
        </p>
      </div>

      {alertActive && (
        <div style={{ marginBottom: 16, padding: "12px 16px", background: "#FEF2F2", border: "1.5px solid #FECACA", borderRadius: 10, color: "#B91C1C", fontWeight: 700, fontSize: 14, display: "flex", gap: 8 }}>
          ⚠ Active alert — patient may need immediate attention
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {cards.map((c) => (
          <div
            key={c.id}
            style={{
              background: "var(--surface2)",
              border: `1.5px solid ${c.alert ? c.color : "#E2DED8"}`,
              borderRadius: 12,
              padding: "18px",
              transition: "border-color 0.3s",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>{c.label}</div>
                <div style={{ fontSize: 11, color: "var(--text2)", marginTop: 2 }}>{c.sub}</div>
              </div>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: c.alert ? c.color : "#1D9E75", animation: "pulse-dot 2s ease-in-out infinite", flexShrink: 0, marginTop: 3 }} />
            </div>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 22, color: c.alert ? c.color : "var(--teal-mid)", transition: "color 0.3s" }}>
              {c.value}
            </div>
          </div>
        ))}
      </div>

      <div style={{ marginTop: 16, padding: "14px 16px", background: "var(--surface2)", borderRadius: 12, border: "1.5px solid #E2DED8" }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text2)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Medication Adherence</div>
        <div style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.6 }}>
          Medication tracking requires the patient to check in via the patient app or caregiver to confirm. Connect the patient view to enable reminders and check-offs.
        </div>
      </div>
    </div>
  );
}
