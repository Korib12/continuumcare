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
  AgentStatusValue, ApprovalPayload, CarePlan,
  LogEntry, PipelinePhase, Task,
} from "@/lib/types";

const PATIENT_ID = "demo_patient_001";
const PHASES: { id: PipelinePhase; label: string; icon: string }[] = [
  { id: "input",    label: "Input",      icon: "bi-pencil" },
  { id: "routing",  label: "Routing",    icon: "bi-diagram-3" },
  { id: "agents",   label: "Agents",     icon: "bi-cpu" },
  { id: "approval", label: "Approval",   icon: "bi-shield-check" },
  { id: "careplan", label: "Care Plan",  icon: "bi-file-medical" },
  { id: "ongoing",  label: "Monitoring", icon: "bi-activity" },
];

const QUICK_LOAD = {
  "Post-Surgical": `72-year-old female, post right hip replacement surgery day 3. History of hypertension, type 2 diabetes. On warfarin for prior DVT. Presenting with surgical site swelling, pain 7/10, and mild confusion. Current medications: warfarin 5mg, metformin 500mg, lisinopril 10mg, oxycodone 5mg PRN. Family reports patient fell trying to get to bathroom unassisted last night.`,
  "Dementia OS":   `81-year-old male with moderate Alzheimer's dementia, lives with adult daughter. Recent MMSE 16/30. History of atrial fibrillation, hypertension. On rivastigmine patch, apixaban, amlodipine. Daughter reports increased agitation at night, refusing medications twice this week, and one episode of wandering outside at 2am. No acute physical complaints but weight loss of 8 lbs over 2 months.`,
};

let logIdCounter = 0;
function makeLogId() { return `log-${++logIdCounter}`; }
function timestamp() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function DashboardPage() {
  const router = useRouter();
  const [phase, setPhase]                     = useState<PipelinePhase>("input");
  const [agentStatuses, setAgentStatuses]     = useState<Record<string, AgentStatusValue>>(
    () => Object.fromEntries(AGENTS.map((a) => [a.id, "idle"]))
  );
  const [logEntries, setLogEntries]           = useState<LogEntry[]>([]);
  const [tasks, setTasks]                     = useState<Task[]>([]);
  const [approvalPayload, setApprovalPayload] = useState<ApprovalPayload | null>(null);
  const [carePlan, setCarePlan]               = useState<CarePlan | null>(null);
  const [conflictMsg, setConflictMsg]         = useState<string | null>(null);
  const [conflictResolved, setConflictResolved] = useState(false);
  const [scenario, setScenario]               = useState("");
  const [patientInfo, setPatientInfo]         = useState<{ name: string; age: string; diagnoses: string; medications: string } | null>(null);
  const [loading, setLoading]                 = useState(false);
  const [inputError, setInputError]           = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen]         = useState(true);

  const closeStreamRef = useRef<(() => void) | null>(null);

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

  useEffect(() => {
    const raw = sessionStorage.getItem("cc_patient");
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const input_text = parsed.input_text;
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
    return () => { closeStreamRef.current?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addLog(agentId: string, agentName: string, message: string, type: LogEntry["type"] = "info") {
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
          setTasks((t) => t.map((task) => ({ ...task, status: "running" as const })));
        }, 1200);
      },
      onAgentUpdate: (agentId: string, status: string, message: string) => {
        setAgentStatuses((prev) => ({ ...prev, [agentId]: (status as AgentStatusValue) ?? "thinking" }));
        const agent = AGENTS.find((a) => a.id === agentId);
        addLog(agentId, agent?.name ?? agentId, message, "info");
        if (status === "done") {
          setTasks((prev) => prev.map((t) =>
            t.assignedAgent.toLowerCase().includes(agentId.toLowerCase())
              ? { ...t, status: "done" as const } : t
          ));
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
        addLog("orchestrator", "Orchestrator", "Pipeline paused — awaiting clinician approval", "info");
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
      onError: () => { addLog("system", "System", "Stream connection lost", "error"); },
    };
  }

  async function handleRunFromDashboard() {
    if (!scenario.trim()) return;
    setLoading(true);
    setInputError(null);
    closeStreamRef.current?.();
    setPhase("routing");
    setTasks([]);
    setCarePlan(null);
    setApprovalPayload(null);
    setConflictMsg(null);
    setConflictResolved(false);
    setAgentStatuses(Object.fromEntries(AGENTS.map((a) => [a.id, "idle"])));

    const input_text = [
      patientInfo?.name        ? `Patient: ${patientInfo.name}` : "",
      patientInfo?.age         ? `Age: ${patientInfo.age}` : "",
      patientInfo?.diagnoses   ? `Diagnoses: ${patientInfo.diagnoses}` : "",
      patientInfo?.medications ? `Medications: ${patientInfo.medications}` : "",
      `Clinical Scenario: ${scenario}`,
    ].filter(Boolean).join("\n");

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

  const patientInitials = patientInfo?.name
    ? patientInfo.name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2)
    : "PT";
  const diagnosisTags = patientInfo?.diagnoses
    ? patientInfo.diagnoses.split(",").map((d) => d.trim()).filter(Boolean)
    : [];

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden", background: "var(--cc-bg)" }}>

      {/* ── SIDEBAR ──────────────────────────────────────────────────────── */}
      <aside style={{
        width: sidebarOpen ? 268 : 0,
        background: "var(--cc-forest-deep)",
        display: "flex", flexDirection: "column",
        overflowY: "auto", overflowX: "hidden",
        flexShrink: 0,
        transition: "width 0.25s var(--cc-ease)",
      }}>

        {/* Logo */}
        <div style={{
          padding: "22px 18px 16px",
          borderBottom: "1px solid rgba(255,255,255,0.07)",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          minWidth: 268,
        }}>
          <div>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 20, color: "#fff" }}>
              Continuum<span style={{ color: "#1D9E75" }}>Care</span>
            </div>
            <div style={{ fontSize: 10, color: "rgba(255,255,255,0.30)", marginTop: 1, letterSpacing: "0.08em" }}>
              CLINICAL AI PLATFORM
            </div>
          </div>
          <div style={{
            width: 8, height: 8, borderRadius: "50%", background: "#1D9E75",
            animation: "pulse-dot 2s ease-in-out infinite",
          }} />
        </div>

        {/* Patient card */}
        <div style={{
          margin: "14px 12px", padding: "16px",
          background: "rgba(29,158,117,0.10)",
          border: "1px solid rgba(29,158,117,0.18)",
          borderRadius: 16, minWidth: 244,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
            <div style={{
              width: 44, height: 44, borderRadius: "50%",
              background: "linear-gradient(135deg, #1D9E75, #0A3D35)",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: "'DM Serif Display', serif", fontSize: 17, color: "#fff", flexShrink: 0,
            }}>{patientInitials}</div>
            <div>
              <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 15, color: "#fff" }}>
                {patientInfo?.name || "Demo Patient"}
              </div>
              {patientInfo?.age && (
                <div style={{ fontSize: 12, color: "rgba(255,255,255,0.45)", marginTop: 1 }}>Age {patientInfo.age}</div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {diagnosisTags.slice(0, 3).map((tag) => (
              <span key={tag} style={{
                padding: "2px 9px", background: "rgba(29,158,117,0.18)",
                color: "#6EDBB5", borderRadius: 20, fontSize: 10, fontWeight: 600,
              }}>{tag}</span>
            ))}
          </div>
        </div>

        {/* Quick load */}
        <div style={{ padding: "0 12px", marginBottom: 14, minWidth: 244 }}>
          <div style={{
            fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.30)",
            textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8,
          }}>Quick Load</div>
          {(Object.keys(QUICK_LOAD) as (keyof typeof QUICK_LOAD)[]).map((key) => (
            <button key={key} onClick={() => setScenario(QUICK_LOAD[key])} style={{
              width: "100%", marginBottom: 4,
              padding: "8px 12px",
              background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.09)",
              borderRadius: 8, color: "rgba(255,255,255,0.75)",
              fontSize: 12, fontWeight: 500,
              fontFamily: "'Instrument Sans', sans-serif",
              cursor: "pointer", textAlign: "left",
              display: "flex", alignItems: "center", gap: 7,
              transition: "background 0.15s",
            }}>
              <i className="bi bi-lightning-charge" style={{ color: "#1D9E75", fontSize: 11 }} />
              {key}
            </button>
          ))}
        </div>

        {/* Agent Roster */}
        <div style={{ padding: "0 12px", flex: 1, minWidth: 244 }}>
          <div style={{
            fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.30)",
            textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10,
          }}>Agent Roster</div>
          <AgentRoster statuses={agentStatuses} />
        </div>

        {/* Nav */}
        <div style={{ padding: "12px", borderTop: "1px solid rgba(255,255,255,0.07)", minWidth: 244 }}>
          {[
            { icon: "bi-person-heart",  label: "Patient View",   href: "/patient" },
            { icon: "bi-people-fill",   label: "Caregiver View", href: "/caregiver" },
            { icon: "bi-phone",         label: "Sensor Hub",     href: "/sensor" },
          ].map(({ icon, label, href }) => (
            <button key={href} onClick={() => router.push(href)} style={{
              width: "100%", marginBottom: 4, padding: "9px 12px",
              background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)",
              borderRadius: 10, color: "rgba(255,255,255,0.65)",
              fontSize: 12, fontWeight: 600,
              fontFamily: "'Instrument Sans', sans-serif",
              cursor: "pointer",
              display: "flex", alignItems: "center", gap: 8,
              transition: "background 0.15s",
            }}>
              <i className={`bi ${icon}`} style={{ color: "#1D9E75" }} />
              {label}
            </button>
          ))}
        </div>
      </aside>

      {/* ── CENTER ───────────────────────────────────────────────────────── */}
      <main style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 }}>

        {/* Top bar */}
        <div style={{
          display: "flex", alignItems: "center",
          padding: "0 20px", height: 56,
          background: "#fff", borderBottom: "1px solid var(--cc-border)",
          gap: 12, flexShrink: 0,
        }}>
          <button onClick={() => setSidebarOpen(!sidebarOpen)} style={{
            width: 32, height: 32, border: "1px solid var(--cc-border)",
            borderRadius: 8, background: "transparent", cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center",
            color: "var(--cc-text-2)", fontSize: 15, transition: "var(--cc-t)",
          }}>
            <i className="bi bi-layout-sidebar" />
          </button>

          <div style={{ display: "flex", gap: 2, flex: 1, overflowX: "auto" }}>
            {PHASES.map(({ id, label, icon }) => {
              const active  = phase === id;
              const isAlert = id === "approval" && !!approvalPayload;
              return (
                <button key={id} onClick={() => setPhase(id)} style={{
                  padding: "6px 14px", border: "none",
                  borderBottom: active ? "2.5px solid var(--cc-emerald)" : "2.5px solid transparent",
                  background: "transparent",
                  color: active ? "var(--cc-forest)" : "var(--cc-text-2)",
                  fontSize: 13, fontWeight: active ? 700 : 500,
                  fontFamily: "'Instrument Sans', sans-serif",
                  cursor: "pointer", whiteSpace: "nowrap",
                  display: "flex", alignItems: "center", gap: 6,
                  transition: "var(--cc-t)",
                }}>
                  {isAlert
                    ? <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--cc-amber)", display: "inline-block", animation: "pulse-dot 1s infinite" }} />
                    : <i className={`bi ${icon}`} style={{ fontSize: 12 }} />
                  }
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Conflict banners */}
        {conflictMsg && !conflictResolved && (
          <div className="cc-alert cc-alert-red animate-fade-in" style={{ margin: "12px 20px 0" }}>
            <i className="bi bi-exclamation-triangle-fill" />
            CONFLICT: {conflictMsg}
          </div>
        )}
        {conflictResolved && (
          <div className="cc-alert cc-alert-green animate-fade-in" style={{ margin: "12px 20px 0" }}>
            <i className="bi bi-check-circle-fill" />
            Conflict resolved by Safety Monitor
          </div>
        )}

        {/* Content */}
        <div style={{ flex: 1, overflowY: "auto", padding: "24px 20px" }}>
          {phase === "input" && (
            <InputPhase scenario={scenario} setScenario={setScenario} onRun={handleRunFromDashboard} loading={loading} error={inputError} />
          )}
          {(phase === "routing" || phase === "agents") && (
            <div>
              <PhaseHeader
                title={phase === "routing" ? "Task Decomposition" : "Agents Working"}
                subtitle={phase === "routing" ? "Orchestrator routing the clinical scenario to specialist agents." : "Agents analyzing in parallel. Watch progress in real time."}
                icon={phase === "routing" ? "bi-diagram-3" : "bi-cpu"}
              />
              <TaskGrid tasks={tasks} />
            </div>
          )}
          {phase === "approval" && approvalPayload && (
            <ApprovalGate payload={approvalPayload} onDecision={() => { setApprovalPayload(null); setPhase("careplan"); }} />
          )}
          {phase === "approval" && !approvalPayload && (
            <EmptyState icon="bi-shield-check" message="No pending approvals." />
          )}
          {phase === "careplan" && carePlan && (
            <div>
              <PhaseHeader title="Generated Care Plan" subtitle="Approved and finalized by the clinical pipeline." icon="bi-file-medical-fill" />
              <CarePlanOutput carePlan={carePlan} />
            </div>
          )}
          {phase === "careplan" && !carePlan && (
            <EmptyState icon="bi-file-medical" message="Waiting for care plan output..." />
          )}
          {phase === "ongoing" && <OngoingPhase agentStatuses={agentStatuses} />}
        </div>
      </main>

      {/* ── RIGHT PANEL ──────────────────────────────────────────────────── */}
      <aside style={{
        width: 284, borderLeft: "1px solid var(--cc-border)",
        display: "flex", flexDirection: "column",
        overflow: "hidden", background: "#fff", flexShrink: 0,
      }}>
        <div style={{
          padding: "16px 18px", borderBottom: "1px solid var(--cc-border)",
          display: "flex", alignItems: "center", justifyContent: "space-between",
        }}>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 15, color: "var(--cc-text)" }}>
            Agent Log
          </div>
          <span className="cc-badge cc-badge-teal" style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#1D9E75", animation: "pulse-dot 2s infinite", display: "inline-block" }} />
            Live
          </span>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "8px" }}>
          <AgentLog entries={logEntries} />
        </div>
        <div style={{ padding: "12px 14px", borderTop: "1px solid var(--cc-border)", flexShrink: 0 }}>
          <div style={{
            fontSize: 10, fontWeight: 700, letterSpacing: "0.08em",
            textTransform: "uppercase", color: "var(--cc-text-3)", marginBottom: 8,
          }}>Live Sensors</div>
          <SensorWidget compact />
        </div>
      </aside>
    </div>
  );
}

function PhaseHeader({ title, subtitle, icon }: { title: string; subtitle: string; icon: string }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <h2 style={{
        fontFamily: "'DM Serif Display', serif", fontSize: 26, color: "var(--cc-text)",
        marginBottom: 6, display: "flex", alignItems: "center", gap: 10,
      }}>
        <i className={`bi ${icon}`} style={{ fontSize: 22, color: "var(--cc-emerald)" }} />
        {title}
      </h2>
      <p style={{ fontSize: 14, color: "var(--cc-text-2)" }}>{subtitle}</p>
    </div>
  );
}

function EmptyState({ icon, message }: { icon: string; message: string }) {
  return (
    <div style={{
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      height: 240, color: "var(--cc-text-3)", gap: 12,
    }}>
      <i className={`bi ${icon}`} style={{ fontSize: 40, opacity: 0.3 }} />
      <span style={{ fontSize: 14 }}>{message}</span>
    </div>
  );
}

function InputPhase({ scenario, setScenario, onRun, loading, error }: {
  scenario: string; setScenario: (v: string) => void;
  onRun: () => void; loading: boolean; error: string | null;
}) {
  return (
    <div style={{ maxWidth: 640 }}>
      <PhaseHeader title="Re-run Pipeline" subtitle="Modify the scenario and re-run the agent pipeline." icon="bi-pencil-square" />
      <textarea
        value={scenario}
        onChange={(e) => setScenario(e.target.value)}
        rows={8} placeholder="Describe the clinical scenario..."
        className="cc-input"
        style={{ resize: "vertical", minHeight: 160, marginBottom: 14, fontSize: 14 }}
      />
      {error && (
        <div className="cc-alert cc-alert-red" style={{ marginBottom: 14 }}>
          <i className="bi bi-exclamation-triangle-fill" />{error}
        </div>
      )}
      <button onClick={onRun} disabled={loading || !scenario.trim()} className="btn-cc btn-cc-primary" style={{ padding: "13px 28px", fontSize: 14 }}>
        {loading
          ? <><svg width="16" height="16" viewBox="0 0 18 18" fill="none" style={{ animation: "spin 0.8s linear infinite" }}><circle cx="9" cy="9" r="7" stroke="rgba(255,255,255,0.3)" strokeWidth="2.5" /><path d="M9 2a7 7 0 0 1 7 7" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" /></svg>Running...</>
          : <><i className="bi bi-play-fill" />Run Pipeline</>
        }
      </button>
    </div>
  );
}

function OngoingPhase({ agentStatuses }: { agentStatuses: Record<string, AgentStatusValue> }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 3000);
    return () => clearInterval(id);
  }, []);

  const monitors = [
    { id: "vitals",    label: "Vitals Monitor",      icon: "bi-heart-pulse-fill",    color: "#DC2626", value: `${60 + (tick % 20)} bpm` },
    { id: "meds",      label: "Medication Adherence", icon: "bi-capsule-pill",        color: "#D97706", value: tick % 7 === 0 ? "MISSED DOSE" : "On schedule" },
    { id: "cognition", label: "Cognitive Tracking",   icon: "bi-brain",               color: "#1D9E75", value: tick % 11 === 0 ? "Anomaly detected" : "Normal range" },
    { id: "fall",      label: "Fall Risk",            icon: "bi-exclamation-triangle",color: "#DC2626", value: tick % 13 === 0 ? "ELEVATED" : "Low risk" },
  ];

  return (
    <div>
      <PhaseHeader title="Ongoing Care Monitoring" subtitle="Continuous real-time monitoring. Updates every 3 seconds." icon="bi-activity" />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {monitors.map((m) => {
          const isAlert = m.value.includes("MISSED") || m.value.includes("ELEVATED") || m.value.includes("Anomaly");
          return (
            <div key={m.id} className="cc-card" style={{
              padding: "20px",
              border: `1.5px solid ${isAlert ? m.color + "40" : "var(--cc-border)"}`,
              animation: isAlert ? "pulse-banner 1.5s ease-in-out infinite" : "none",
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                <i className={`bi ${m.icon}`} style={{ fontSize: 22, color: isAlert ? m.color : "var(--cc-text-3)" }} />
                <div style={{
                  width: 8, height: 8, borderRadius: "50%",
                  background: isAlert ? m.color : "#1D9E75",
                  animation: "pulse-dot 2s ease-in-out infinite",
                }} />
              </div>
              <div style={{
                fontFamily: "'DM Serif Display', serif", fontSize: 22,
                color: isAlert ? m.color : "var(--cc-emerald)",
                marginBottom: 4, transition: "color 0.3s",
              }}>{m.value}</div>
              <div style={{ fontSize: 12, color: "var(--cc-text-2)", fontWeight: 600 }}>{m.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
