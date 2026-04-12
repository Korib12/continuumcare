"use client";

import { useEffect, useState } from "react";
import { getLatestSensors, approve, subscribeToStream, getLatestCarePlan, recordMedCheck, getMedChecks } from "@/lib/api";
import type { ApprovalPayload, CarePlan } from "@/lib/types";

const PATIENT_ID = "demo_patient_001";
const TODAY = new Date().toISOString().split("T")[0];

function getPatientInfo() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem("cc_patient");
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function parseMedNames(medsString: string): string[] {
  if (!medsString) return [];
  return medsString.split(",").map((m) => m.trim()).filter(Boolean);
}

export default function CaregiverPage() {
  const [sensors, setSensors] = useState<{ heart_rate: number | null; motion_status: string; alert_active: boolean; spo2: number | null; steps: number | null } | null>(null);
  const [carePlan, setCarePlan] = useState<CarePlan | null>(null);
  const [medChecks, setMedChecks] = useState<Record<string, boolean>>({});
  const [pendingApproval, setPendingApproval] = useState<ApprovalPayload | null>(null);
  const [approvalLoading, setApprovalLoading] = useState(false);
  const [approvalDone, setApprovalDone] = useState(false);
  const [tab, setTab] = useState<"vitals" | "meds" | "plan">("vitals");
  const patientInfo = typeof window !== "undefined" ? getPatientInfo() : null;
  const patientName = patientInfo?.name || "Patient";
  const medNames = parseMedNames(patientInfo?.medications || "");

  // Sensor polling
  useEffect(() => {
    let cancelled = false;
    async function poll() {
      if (cancelled) return;
      try {
        const data = await getLatestSensors(PATIENT_ID);
        if (!cancelled) setSensors(data as typeof sensors);
      } catch {}
    }
    poll();
    const id = setInterval(poll, 5000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  // Load care plan
  useEffect(() => {
    getLatestCarePlan(PATIENT_ID).then((r) => { if (r.care_plan) setCarePlan(r.care_plan); }).catch(() => {});
  }, []);

  // Load med checks for today
  useEffect(() => {
    getMedChecks(PATIENT_ID, TODAY).then((r) => {
      const map: Record<string, boolean> = {};
      for (const c of r.checks) map[c.medication] = c.taken;
      setMedChecks(map);
    }).catch(() => {});
  }, []);

  // SSE for approvals
  useEffect(() => {
    const close = subscribeToStream(PATIENT_ID, {
      onApprovalRequired: (payload) => { setPendingApproval(payload); setApprovalDone(false); },
      onOutputReady: () => {
        getLatestCarePlan(PATIENT_ID).then((r) => { if (r.care_plan) setCarePlan(r.care_plan); }).catch(() => {});
      },
    });
    return close;
  }, []);

  async function handleApprove(action: "approve" | "reject") {
    if (!pendingApproval) return;
    setApprovalLoading(true);
    try {
      await approve({ patient_id: PATIENT_ID, run_id: pendingApproval.run_id, action });
      setApprovalDone(true);
      setPendingApproval(null);
    } catch {} finally { setApprovalLoading(false); }
  }

  async function toggleMed(med: string) {
    const next = !medChecks[med];
    setMedChecks((prev) => ({ ...prev, [med]: next }));
    await recordMedCheck(PATIENT_ID, med, TODAY, next).catch(() => {});
  }

  const hr = sensors?.heart_rate;
  const alertActive = sensors?.alert_active ?? false;
  const meds = medNames.length > 0 ? medNames : (carePlan?.medications ?? []);
  const takenCount = meds.filter((m) => medChecks[m]).length;

  return (
    <div style={{ minHeight: "100vh", background: "#F8F7F4", display: "flex", flexDirection: "column", maxWidth: 430, margin: "0 auto", fontFamily: "'Instrument Sans', sans-serif" }}>

      {/* Header */}
      <div style={{ background: "#1A4A42", padding: "16px 20px 12px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <div>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 18, color: "#fff" }}>
              Continuum<span style={{ color: "#1D9E75" }}>Care</span>
            </div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", marginTop: 1 }}>Caregiver View</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#fff" }}>{patientName}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, justifyContent: "flex-end", marginTop: 3 }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: alertActive ? "#F87171" : "#34D399", animation: "pulse-dot 2s infinite" }} />
              <span style={{ fontSize: 11, color: alertActive ? "#F87171" : "#34D399", fontWeight: 600 }}>
                {alertActive ? "Alert active" : "Stable"}
              </span>
            </div>
          </div>
        </div>

        {/* Tab bar */}
        <div style={{ display: "flex", gap: 4 }}>
          {([["vitals", "Vitals"], ["meds", "Medications"], ["plan", "Care Plan"]] as const).map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} style={{
              flex: 1, padding: "7px 4px", border: "none", borderRadius: 8,
              background: tab === id ? "rgba(255,255,255,0.15)" : "transparent",
              color: tab === id ? "#fff" : "rgba(255,255,255,0.5)",
              fontSize: 12, fontWeight: tab === id ? 700 : 500, cursor: "pointer",
              fontFamily: "'Instrument Sans', sans-serif",
            }}>{label}</button>
          ))}
        </div>
      </div>

      {/* Alert banner */}
      {alertActive && (
        <div style={{ background: "#DC2626", color: "#fff", padding: "12px 20px", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#fff", animation: "pulse-dot 0.6s infinite" }} />
          <div>
            <div style={{ fontWeight: 800, fontSize: 14 }}>PATIENT ALERT</div>
            <div style={{ fontSize: 12, opacity: 0.9 }}>
              {sensors?.motion_status === "fall_detected" ? "Fall detected — check on patient immediately" : "Abnormal reading detected"}
            </div>
          </div>
        </div>
      )}

      {/* Approval gate */}
      {pendingApproval && !approvalDone && (
        <div style={{ margin: "12px 16px 0", background: "#fff", borderRadius: 12, border: "2px solid #F59E0B", overflow: "hidden" }}>
          <div style={{ background: "#FFFBEB", padding: "10px 14px", borderBottom: "1px solid #FDE68A", display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#F59E0B", animation: "pulse-dot 1s infinite" }} />
            <span style={{ fontSize: 12, fontWeight: 800, color: "#92400E" }}>CLINICIAN APPROVAL REQUIRED</span>
          </div>
          <div style={{ padding: "12px 14px" }}>
            <p style={{ fontSize: 13, color: "#1A1A1A", lineHeight: 1.6, marginBottom: 12 }}>{pendingApproval.recommendation}</p>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => handleApprove("approve")} disabled={approvalLoading} style={{ flex: 1, padding: "10px", background: "#1A4A42", color: "#fff", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>
                ✓ Approve
              </button>
              <button onClick={() => handleApprove("reject")} disabled={approvalLoading} style={{ flex: 1, padding: "10px", background: "#fff", color: "#DC2626", border: "2px solid #DC2626", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>
                ✕ Reject
              </button>
            </div>
          </div>
        </div>
      )}
      {approvalDone && (
        <div style={{ margin: "12px 16px 0", padding: "10px 14px", background: "#F0FDF4", borderRadius: 10, color: "#166534", fontSize: 13, fontWeight: 600, textAlign: "center" }}>
          ✓ Decision recorded
        </div>
      )}

      <div style={{ flex: 1, padding: "16px", display: "flex", flexDirection: "column", gap: 12 }}>

        {/* VITALS TAB */}
        {tab === "vitals" && (
          <>
            <div style={{ background: "#fff", borderRadius: 16, padding: "24px", textAlign: "center", border: alertActive ? "2px solid #DC2626" : "1.5px solid #E5E2DC", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#6B6860", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>Heart Rate</div>
              <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 80, lineHeight: 1, color: alertActive ? "#DC2626" : "#1A4A42" }}>
                {hr ?? "--"}
              </div>
              <div style={{ fontSize: 18, color: "#6B6860", marginTop: 4 }}>BPM</div>
              {hr && (
                <div style={{ marginTop: 12, fontSize: 13, color: hr > 100 || hr < 50 ? "#DC2626" : "#166534", fontWeight: 600 }}>
                  {hr > 100 ? "Elevated — monitor closely" : hr < 50 ? "Low — check on patient" : "Normal range"}
                </div>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[
                { label: "SpO₂", value: sensors?.spo2 != null ? `${sensors.spo2}%` : "--", alert: sensors?.spo2 != null && sensors.spo2 < 94, sub: sensors?.spo2 != null && sensors.spo2 < 94 ? "Low oxygen" : "Normal" },
                { label: "Steps Today", value: sensors?.steps != null ? `${sensors.steps}` : "--", alert: false, sub: "Activity count" },
                { label: "Motion", value: sensors?.motion_status === "fall_detected" ? "Fall!" : sensors?.motion_status === "wandering" ? "Wandering" : sensors?.motion_status === "normal" ? "Normal" : "Unknown", alert: sensors?.motion_status === "fall_detected" || sensors?.motion_status === "wandering", sub: "Sensor status" },
                { label: "Fall Risk", value: sensors?.alert_active ? "Elevated" : "Low", alert: sensors?.alert_active ?? false, sub: "Based on sensors" },
              ].map((item) => (
                <div key={item.label} style={{ background: "#fff", borderRadius: 12, padding: "14px", border: item.alert ? "1.5px solid #DC2626" : "1.5px solid #E5E2DC" }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#6B6860", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>{item.label}</div>
                  <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 24, color: item.alert ? "#DC2626" : "#1A4A42" }}>{item.value}</div>
                  <div style={{ fontSize: 11, color: item.alert ? "#DC2626" : "#6B6860", marginTop: 4 }}>{item.sub}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* MEDICATIONS TAB */}
        {tab === "meds" && (
          <>
            <div style={{ background: "#fff", borderRadius: 12, padding: "14px 16px", border: "1.5px solid #E5E2DC", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#1A1A1A" }}>Today&apos;s Medications</div>
                <div style={{ fontSize: 12, color: "#6B6860", marginTop: 2 }}>{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</div>
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, color: takenCount === meds.length && meds.length > 0 ? "#166534" : "#92400E" }}>
                {takenCount}/{meds.length} taken
              </div>
            </div>

            {meds.length === 0 ? (
              <div style={{ background: "#fff", borderRadius: 12, padding: "24px", textAlign: "center", color: "#6B6860", fontSize: 13, border: "1.5px solid #E5E2DC" }}>
                No care plan yet. Run the pipeline from the doctor dashboard first.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {meds.map((med) => {
                  const taken = medChecks[med] ?? false;
                  return (
                    <button key={med} onClick={() => toggleMed(med)} style={{ background: "#fff", borderRadius: 12, padding: "14px 16px", border: `1.5px solid ${taken ? "#BBF7D0" : "#E5E2DC"}`, display: "flex", alignItems: "center", gap: 14, cursor: "pointer", textAlign: "left", width: "100%", fontFamily: "'Instrument Sans', sans-serif", transition: "all 0.15s" }}>
                      <div style={{ width: 26, height: 26, borderRadius: 8, background: taken ? "#1A4A42" : "#F3F4F6", border: taken ? "none" : "2px solid #D1D5DB", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "all 0.15s" }}>
                        {taken && <span style={{ color: "#fff", fontSize: 14 }}>✓</span>}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: taken ? "#166534" : "#1A1A1A", textDecoration: taken ? "line-through" : "none" }}>{med}</div>
                        <div style={{ fontSize: 12, color: "#6B6860", marginTop: 2 }}>{taken ? "Marked as taken" : "Tap to mark as taken"}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {meds.length > 0 && takenCount === meds.length && (
              <div style={{ padding: "14px", background: "#F0FDF4", borderRadius: 12, border: "1.5px solid #BBF7D0", color: "#166534", fontWeight: 700, fontSize: 14, textAlign: "center" }}>
                All medications taken for today
              </div>
            )}
          </>
        )}

        {/* CARE PLAN TAB */}
        {tab === "plan" && (
          <>
            {!carePlan ? (
              <div style={{ background: "#fff", borderRadius: 12, padding: "24px", textAlign: "center", color: "#6B6860", fontSize: 13, border: "1.5px solid #E5E2DC" }}>
                No care plan generated yet.
              </div>
            ) : (
              <>
                <div style={{ background: "#fff", borderRadius: 12, padding: "14px 16px", border: "1.5px solid #E5E2DC" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#6B6860", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Clinical Summary</div>
                  <div style={{ fontSize: 14, color: "#1A1A1A", lineHeight: 1.65 }}>{carePlan.clinical_summary}</div>
                </div>

                {[
                  { label: "Warning Signs", items: carePlan.warning_signs, accent: "#DC2626", bg: "#FEF2F2" },
                  { label: "Activity Restrictions", items: carePlan.activity_restrictions, accent: "#D97706", bg: "#FFFBEB" },
                  { label: "Dietary Guidelines", items: carePlan.dietary_guidelines, accent: "#059669", bg: "#F0FDF4" },
                  { label: "Follow-up Appointments", items: carePlan.followup, accent: "#2563EB", bg: "#EFF6FF" },
                ].filter((s) => s.items?.length > 0).map((section) => (
                  <div key={section.label} style={{ background: "#fff", borderRadius: 12, overflow: "hidden", border: "1.5px solid #E5E2DC" }}>
                    <div style={{ padding: "10px 14px", background: section.bg, borderBottom: "1px solid #E5E2DC" }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: section.accent, textTransform: "uppercase", letterSpacing: "0.06em" }}>{section.label}</span>
                    </div>
                    <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
                      {section.items.map((item, i) => (
                        <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                          <div style={{ width: 6, height: 6, borderRadius: "50%", background: section.accent, flexShrink: 0, marginTop: 6 }} />
                          <span style={{ fontSize: 13, color: "#1A1A1A", lineHeight: 1.6 }}>{item}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
