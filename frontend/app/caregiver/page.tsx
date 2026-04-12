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

function hrStatusColor(hr: number) {
  return hr > 100 || hr < 50 ? "var(--cc-coral)" : "var(--cc-emerald)";
}
function hrStatusLabel(hr: number) {
  if (hr > 100) return "Elevated — monitor closely";
  if (hr < 50)  return "Low — check on patient";
  return "Normal range";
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
  const medProgress = meds.length > 0 ? (takenCount / meds.length) * 100 : 0;

  const NAV_ITEMS = [
    { id: "vitals", icon: "bi-heart-pulse-fill",   label: "Vitals"  },
    { id: "meds",   icon: "bi-capsule-pill",        label: "Meds"    },
    { id: "plan",   icon: "bi-clipboard2-pulse-fill", label: "Plan"  },
  ] as const;

  return (
    <div style={{
      minHeight: "100vh",
      background: "var(--cc-bg)",
      display: "flex",
      flexDirection: "column",
      maxWidth: 430,
      margin: "0 auto",
      fontFamily: "'Instrument Sans', sans-serif",
      position: "relative",
    }}>

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div style={{
        background: "linear-gradient(160deg, #061F1A 0%, #0A3D35 60%, #0D5244 100%)",
        padding: "0 0 0",
        position: "sticky",
        top: 0,
        zIndex: 50,
      }}>
        {/* Top row */}
        <div style={{ padding: "18px 20px 14px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 17, color: "#fff", letterSpacing: "-0.02em" }}>
              Continuum<span style={{ color: "#1D9E75" }}>Care</span>
            </div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", marginTop: 1, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              Caregiver View
            </div>
          </div>

          <div style={{ textAlign: "right" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end", marginBottom: 2 }}>
              <div style={{
                width: 8, height: 8, borderRadius: "50%",
                background: alertActive ? "#F87171" : "#34D399",
                animation: "pulse-dot 1.8s ease-in-out infinite",
                flexShrink: 0,
              }} />
              <span style={{
                fontSize: 12, fontWeight: 700,
                color: alertActive ? "#F87171" : "#34D399",
                letterSpacing: "0.04em",
              }}>
                {alertActive ? "ALERT ACTIVE" : "STABLE"}
              </span>
            </div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>{patientName}</div>
          </div>
        </div>

        {/* Tab bar */}
        <div style={{ display: "flex", paddingBottom: 0 }}>
          {NAV_ITEMS.map(({ id, label }) => (
            <button key={id} onClick={() => setTab(id)} style={{
              flex: 1,
              padding: "10px 4px",
              border: "none",
              borderBottom: tab === id ? "3px solid #1D9E75" : "3px solid transparent",
              background: "transparent",
              color: tab === id ? "#fff" : "rgba(255,255,255,0.45)",
              fontSize: 12,
              fontWeight: tab === id ? 700 : 500,
              cursor: "pointer",
              fontFamily: "'Instrument Sans', sans-serif",
              letterSpacing: "0.02em",
              transition: "all 0.2s",
            }}>{label}</button>
          ))}
        </div>
      </div>

      {/* ── Alert banner ───────────────────────────────────────────────────── */}
      {alertActive && (
        <div style={{
          background: "#DC2626",
          color: "#fff",
          padding: "13px 20px",
          display: "flex",
          alignItems: "center",
          gap: 12,
          animation: "pulse-banner 1.2s ease-in-out infinite",
        }}>
          <i className="bi bi-exclamation-triangle-fill" style={{ fontSize: 18, flexShrink: 0 }} />
          <div>
            <div style={{ fontWeight: 800, fontSize: 13, letterSpacing: "0.04em", textTransform: "uppercase" }}>
              Patient Alert
            </div>
            <div style={{ fontSize: 12, opacity: 0.9, marginTop: 1 }}>
              {sensors?.motion_status === "fall_detected"
                ? "Fall detected — check on patient immediately"
                : "Abnormal reading detected"}
            </div>
          </div>
        </div>
      )}

      {/* ── Clinician Approval Gate ────────────────────────────────────────── */}
      {pendingApproval && !approvalDone && (
        <div style={{ margin: "12px 16px 0", borderRadius: 16, overflow: "hidden", border: "2px solid #D97706", boxShadow: "0 4px 20px rgba(217,119,6,0.20)" }}>
          <div style={{
            background: "linear-gradient(90deg, #92400E 0%, #B45309 100%)",
            padding: "12px 16px",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}>
            <div style={{
              width: 9, height: 9, borderRadius: "50%",
              background: "#FCD34D",
              animation: "pulse-dot 0.9s ease-in-out infinite",
              flexShrink: 0,
            }} />
            <span style={{ fontSize: 11, fontWeight: 800, color: "#FEF3C7", textTransform: "uppercase", letterSpacing: "0.1em" }}>
              Clinician Approval Required
            </span>
          </div>
          <div style={{ background: "#fff", padding: "16px" }}>
            <p style={{ fontSize: 14, color: "var(--cc-text)", lineHeight: 1.65, marginBottom: 16 }}>
              {pendingApproval.recommendation}
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                onClick={() => handleApprove("approve")}
                disabled={approvalLoading}
                className="btn-cc btn-cc-primary"
                style={{ flex: 1, padding: "12px", fontSize: 14, borderRadius: 12 }}
              >
                <i className="bi bi-check-lg" style={{ fontSize: 15 }} />
                Approve
              </button>
              <button
                onClick={() => handleApprove("reject")}
                disabled={approvalLoading}
                className="btn-cc btn-cc-danger"
                style={{ flex: 1, padding: "12px", fontSize: 14, borderRadius: 12, fontWeight: 700 }}
              >
                <i className="bi bi-x-lg" style={{ fontSize: 14 }} />
                Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {approvalDone && (
        <div className="cc-alert cc-alert-green animate-slide-up" style={{ margin: "12px 16px 0" }}>
          <i className="bi bi-check-circle-fill" style={{ fontSize: 16 }} />
          Decision recorded successfully
        </div>
      )}

      {/* ── Tab Content ────────────────────────────────────────────────────── */}
      <div style={{ flex: 1, padding: "16px 16px 100px", display: "flex", flexDirection: "column", gap: 12 }}>

        {/* ══ VITALS TAB ══════════════════════════════════════════════════════ */}
        {tab === "vitals" && (
          <>
            {/* Large HR card */}
            <div className="cc-card animate-fade-in" style={{
              padding: "28px 24px",
              textAlign: "center",
              border: alertActive ? "2px solid #DC2626" : "1px solid var(--cc-border)",
              position: "relative",
              overflow: "hidden",
            }}>
              {alertActive && (
                <div style={{
                  position: "absolute", top: 0, left: 0, right: 0,
                  height: 3,
                  background: "linear-gradient(90deg, #DC2626, #EF4444)",
                }} />
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 10 }}>
                <i className="bi bi-heart-pulse-fill" style={{
                  fontSize: 14,
                  color: hr ? hrStatusColor(hr) : "var(--cc-text-3)",
                  animation: hr ? "pulse-dot 1.6s ease-in-out infinite" : undefined,
                }} />
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--cc-text-3)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                  Heart Rate
                </span>
              </div>

              <div style={{
                fontFamily: "'DM Serif Display', serif",
                fontSize: 88,
                lineHeight: 1,
                color: hr ? hrStatusColor(hr) : "var(--cc-text-3)",
                letterSpacing: "-0.03em",
                transition: "color 0.4s",
              }}>
                {hr ?? "--"}
              </div>
              <div style={{ fontSize: 18, color: "var(--cc-text-2)", marginTop: 6, fontWeight: 500 }}>BPM</div>

              {hr != null && (
                <div style={{
                  marginTop: 14,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 14px",
                  borderRadius: 99,
                  background: hr > 100 || hr < 50 ? "var(--cc-coral-light)" : "var(--cc-mint)",
                  fontSize: 12,
                  fontWeight: 700,
                  color: hr > 100 || hr < 50 ? "#991B1B" : "var(--cc-forest)",
                }}>
                  <div className={`cc-dot ${hr > 100 || hr < 50 ? "cc-dot-red" : "cc-dot-green"}`} />
                  {hrStatusLabel(hr)}
                </div>
              )}
            </div>

            {/* Vitals grid */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[
                {
                  label: "SpO₂",
                  value: sensors?.spo2 != null ? `${sensors.spo2}%` : "--",
                  icon: "bi-lungs-fill",
                  alert: sensors?.spo2 != null && sensors.spo2 < 94,
                  sub: sensors?.spo2 != null && sensors.spo2 < 94 ? "Low oxygen" : "Normal",
                },
                {
                  label: "Steps Today",
                  value: sensors?.steps != null ? `${sensors.steps.toLocaleString()}` : "--",
                  icon: "bi-person-walking",
                  alert: false,
                  sub: "Activity count",
                },
                {
                  label: "Motion",
                  value: sensors?.motion_status === "fall_detected" ? "Fall!"
                    : sensors?.motion_status === "wandering" ? "Wand."
                    : sensors?.motion_status === "normal" ? "Normal"
                    : "--",
                  icon: "bi-activity",
                  alert: sensors?.motion_status === "fall_detected" || sensors?.motion_status === "wandering",
                  sub: sensors?.motion_status === "fall_detected" ? "Immediate attention"
                    : sensors?.motion_status === "wandering" ? "Monitor"
                    : "Sensor status",
                },
                {
                  label: "Fall Risk",
                  value: sensors?.alert_active ? "High" : "Low",
                  icon: "bi-shield-exclamation",
                  alert: sensors?.alert_active ?? false,
                  sub: "Based on sensors",
                },
              ].map((item) => (
                <div key={item.label} className="cc-vital-card animate-fade-in" style={{
                  border: item.alert ? "1.5px solid rgba(220,38,38,0.4)" : "1px solid var(--cc-border)",
                  background: item.alert ? "#FFF5F5" : "var(--cc-card)",
                  padding: "18px 16px",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, justifyContent: "center" }}>
                    <i className={`bi ${item.icon}`} style={{ fontSize: 12, color: item.alert ? "#DC2626" : "var(--cc-emerald)" }} />
                    <span className="cc-vital-label" style={{ color: item.alert ? "#991B1B" : undefined }}>
                      {item.label}
                    </span>
                  </div>
                  <div className={`cc-vital-value ${item.alert ? "alert" : ""}`} style={{ fontSize: 28 }}>
                    {item.value}
                  </div>
                  <div style={{ fontSize: 11, color: item.alert ? "#DC2626" : "var(--cc-text-3)", marginTop: 6, fontWeight: 500 }}>
                    {item.sub}
                  </div>
                </div>
              ))}
            </div>

            {/* Live sensor indicator */}
            <div className="cc-card-flat animate-fade-in" style={{ padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div className="cc-dot cc-dot-live" />
                <span style={{ fontSize: 12, fontWeight: 600, color: "var(--cc-text-2)" }}>Sensor Hub Active</span>
              </div>
              <span style={{ fontSize: 11, color: "var(--cc-text-3)" }}>Polling every 5s</span>
            </div>
          </>
        )}

        {/* ══ MEDICATIONS TAB ════════════════════════════════════════════════ */}
        {tab === "meds" && (
          <>
            {/* Header card with progress */}
            <div className="cc-card animate-fade-in" style={{ padding: "20px 20px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--cc-text)", marginBottom: 3 }}>
                    Today&apos;s Medications
                  </div>
                  <div style={{ fontSize: 12, color: "var(--cc-text-2)" }}>
                    {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
                  </div>
                </div>
                <div style={{
                  padding: "4px 12px",
                  borderRadius: 99,
                  background: takenCount === meds.length && meds.length > 0 ? "var(--cc-mint)" : "var(--cc-amber-light)",
                  fontSize: 13,
                  fontWeight: 800,
                  color: takenCount === meds.length && meds.length > 0 ? "var(--cc-forest)" : "#92400E",
                }}>
                  {takenCount}/{meds.length}
                </div>
              </div>

              {/* Progress bar */}
              <div className="cc-progress">
                <div className="cc-progress-bar" style={{ width: `${medProgress}%` }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
                <span style={{ fontSize: 11, color: "var(--cc-text-3)" }}>
                  {takenCount === 0 ? "No medications taken yet" : `${takenCount} of ${meds.length} taken`}
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--cc-emerald)" }}>
                  {Math.round(medProgress)}%
                </span>
              </div>
            </div>

            {meds.length === 0 ? (
              <div className="cc-card animate-fade-in" style={{ padding: "32px 20px", textAlign: "center" }}>
                <i className="bi bi-capsule" style={{ fontSize: 32, color: "var(--cc-text-3)", marginBottom: 12, display: "block" }} />
                <div style={{ fontSize: 14, color: "var(--cc-text-2)", lineHeight: 1.6 }}>
                  No care plan yet. Run the pipeline from the doctor dashboard first.
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {meds.map((med) => {
                  const taken = medChecks[med] ?? false;
                  return (
                    <button
                      key={med}
                      onClick={() => toggleMed(med)}
                      className="animate-fade-in"
                      style={{
                        background: taken ? "var(--cc-mint)" : "var(--cc-card)",
                        borderRadius: 14,
                        padding: "16px",
                        border: taken ? "1.5px solid rgba(29,158,117,0.35)" : "1.5px solid var(--cc-border)",
                        display: "flex",
                        alignItems: "center",
                        gap: 14,
                        cursor: "pointer",
                        textAlign: "left",
                        width: "100%",
                        fontFamily: "'Instrument Sans', sans-serif",
                        transition: "all 0.2s var(--cc-ease)",
                        boxShadow: taken ? "none" : "var(--cc-shadow-xs)",
                      }}
                    >
                      {/* Checkbox */}
                      <div style={{
                        width: 28, height: 28,
                        borderRadius: 9,
                        background: taken ? "var(--cc-forest)" : "#F3F4F6",
                        border: taken ? "none" : "2px solid #D1D5DB",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        transition: "all 0.2s",
                      }}>
                        {taken && <i className="bi bi-check-lg" style={{ fontSize: 14, color: "#fff" }} />}
                      </div>

                      <div style={{ flex: 1 }}>
                        <div style={{
                          fontSize: 14, fontWeight: 700,
                          color: taken ? "var(--cc-forest)" : "var(--cc-text)",
                          textDecoration: taken ? "line-through" : "none",
                          marginBottom: 2,
                        }}>
                          {med}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--cc-text-3)" }}>
                          {taken ? "Marked as taken" : "Tap to mark as taken"}
                        </div>
                      </div>

                      <i className={`bi ${taken ? "bi-check-circle-fill" : "bi-circle"}`} style={{
                        fontSize: 18,
                        color: taken ? "var(--cc-emerald)" : "var(--cc-text-3)",
                        flexShrink: 0,
                      }} />
                    </button>
                  );
                })}
              </div>
            )}

            {meds.length > 0 && takenCount === meds.length && (
              <div className="cc-alert cc-alert-green animate-slide-up" style={{ borderRadius: 14 }}>
                <i className="bi bi-award-fill" style={{ fontSize: 18 }} />
                <div>
                  <div style={{ fontWeight: 800 }}>All done for today!</div>
                  <div style={{ fontSize: 12, opacity: 0.85 }}>All medications have been taken.</div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ══ CARE PLAN TAB ══════════════════════════════════════════════════ */}
        {tab === "plan" && (
          <>
            {!carePlan ? (
              <div className="cc-card animate-fade-in" style={{ padding: "40px 20px", textAlign: "center" }}>
                <i className="bi bi-clipboard2-pulse" style={{ fontSize: 36, color: "var(--cc-text-3)", marginBottom: 14, display: "block" }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: "var(--cc-text)", marginBottom: 6 }}>No Care Plan Yet</div>
                <div style={{ fontSize: 13, color: "var(--cc-text-2)", lineHeight: 1.6 }}>
                  Launch the AI pipeline from the doctor dashboard to generate a care plan.
                </div>
              </div>
            ) : (
              <>
                {/* Clinical summary */}
                <div className="cc-card animate-fade-in" style={{ padding: "20px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                    <div style={{ width: 32, height: 32, borderRadius: 9, background: "var(--cc-mint)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <i className="bi bi-stethoscope" style={{ fontSize: 15, color: "var(--cc-forest)" }} />
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 800, color: "var(--cc-text)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                      Clinical Summary
                    </span>
                  </div>
                  <p style={{ fontSize: 14, color: "var(--cc-text)", lineHeight: 1.7, margin: 0 }}>
                    {carePlan.clinical_summary}
                  </p>
                </div>

                {/* Sections */}
                {(
                  [
                    { label: "Warning Signs",          items: carePlan.warning_signs,          accent: "#DC2626", bg: "#FEF2F2", iconBg: "#FEE2E2", icon: "bi-exclamation-triangle-fill", iconColor: "#DC2626" },
                    { label: "Activity Restrictions",  items: carePlan.activity_restrictions,  accent: "#D97706", bg: "#FFFBEB", iconBg: "#FEF3C7", icon: "bi-lightning-fill",           iconColor: "#D97706" },
                    { label: "Dietary Guidelines",     items: carePlan.dietary_guidelines,     accent: "#059669", bg: "#F0FDF4", iconBg: "#DCFCE7", icon: "bi-egg-fried",               iconColor: "#059669" },
                    { label: "Follow-up Appointments", items: carePlan.followup,               accent: "#2563EB", bg: "#EFF6FF", iconBg: "#DBEAFE", icon: "bi-calendar-check-fill",     iconColor: "#2563EB" },
                  ] as Array<{ label: string; items: string[]; accent: string; bg: string; iconBg: string; icon: string; iconColor: string }>
                ).filter((s) => s.items?.length > 0).map((section) => (
                  <div key={section.label} className="cc-card animate-fade-in" style={{ overflow: "hidden", padding: 0 }}>
                    <div style={{
                      padding: "12px 16px",
                      background: section.bg,
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      borderBottom: `1px solid ${section.accent}22`,
                    }}>
                      <div style={{
                        width: 28, height: 28, borderRadius: 8,
                        background: section.iconBg,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0,
                      }}>
                        <i className={`bi ${section.icon}`} style={{ fontSize: 13, color: section.iconColor }} />
                      </div>
                      <span style={{ fontSize: 12, fontWeight: 800, color: section.accent, textTransform: "uppercase", letterSpacing: "0.07em" }}>
                        {section.label}
                      </span>
                    </div>
                    <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
                      {section.items.map((item, i) => (
                        <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                          <div style={{
                            width: 6, height: 6, borderRadius: "50%",
                            background: section.accent,
                            flexShrink: 0, marginTop: 7,
                          }} />
                          <span style={{ fontSize: 13, color: "var(--cc-text)", lineHeight: 1.65 }}>{item}</span>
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

      {/* ── Bottom Navigation ──────────────────────────────────────────────── */}
      <nav className="cc-bottom-nav" style={{ maxWidth: 430, left: "50%", transform: "translateX(-50%)", right: "auto" }}>
        {NAV_ITEMS.map(({ id, icon, label }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`cc-bottom-nav-item ${tab === id ? "active" : ""}`}
          >
            <i className={`bi ${tab === id ? icon : icon.replace("-fill", "")}`} />
            {label}
          </button>
        ))}
      </nav>

    </div>
  );
}
