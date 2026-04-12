"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const AGENTS = [
  { icon: "⬡", label: "Orchestrator",  color: "#7C3AED", bg: "rgba(124,58,237,0.15)" },
  { icon: "◎", label: "Clarifier",     color: "#2563EB", bg: "rgba(37,99,235,0.15)" },
  { icon: "✦", label: "Clinical",      color: "#1D9E75", bg: "rgba(29,158,117,0.15)" },
  { icon: "✐", label: "Content",       color: "#D97706", bg: "rgba(217,119,6,0.15)" },
  { icon: "⚑", label: "Safety",        color: "#DC2626", bg: "rgba(220,38,38,0.15)" },
];

const STATS = [
  { value: "1 in 5",    desc: "patients readmitted within 30 days" },
  { value: "47 hrs",    desc: "avg weekly unpaid caregiver burden" },
  { value: "5 Agents",  desc: "collaborating in real-time" },
];

export default function LandingPage() {
  const router = useRouter();
  const [patientName, setPatientName] = useState("");
  const [age, setAge] = useState("");
  const [diagnoses, setDiagnoses] = useState("");
  const [medications, setMedications] = useState("");
  const [scenario, setScenario] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!scenario.trim()) return;
    setLoading(true);
    setError(null);

    const contextParts: string[] = [];
    if (patientName) contextParts.push(`Patient: ${patientName}`);
    if (age)         contextParts.push(`Age: ${age}`);
    if (diagnoses)   contextParts.push(`Diagnoses: ${diagnoses}`);
    if (medications) contextParts.push(`Medications: ${medications}`);
    contextParts.push(`Clinical Scenario: ${scenario}`);

    sessionStorage.setItem(
      "cc_patient",
      JSON.stringify({ name: patientName, age, diagnoses, medications, scenario, input_text: contextParts.join("\n") })
    );
    router.push("/dashboard");
  }

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "var(--cc-bg)" }}>

      {/* ── LEFT — Hero ────────────────────────────────────────────────────── */}
      <div style={{
        flex: 1,
        background: "linear-gradient(160deg, #061F1A 0%, #0A3D35 55%, #0D5244 100%)",
        color: "#fff",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: "64px 56px",
        position: "relative",
        overflow: "hidden",
      }}>

        {/* Decorative glow */}
        <div style={{
          position: "absolute", bottom: -120, left: -80,
          width: 500, height: 500, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(29,158,117,0.18) 0%, transparent 70%)",
          pointerEvents: "none",
        }} />
        <div style={{
          position: "absolute", top: -60, right: -60,
          width: 300, height: 300, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(29,158,117,0.08) 0%, transparent 70%)",
          pointerEvents: "none",
        }} />

        <div style={{ maxWidth: 500, position: "relative" }}>

          {/* Live badge */}
          <div style={{
            display: "inline-flex", alignItems: "center", gap: 8,
            background: "rgba(29,158,117,0.18)",
            border: "1px solid rgba(29,158,117,0.3)",
            borderRadius: 99, padding: "6px 16px",
            marginBottom: 32, fontSize: 11, fontWeight: 700,
            letterSpacing: "0.12em", textTransform: "uppercase",
            color: "#6EDBB5",
          }}>
            <span style={{
              width: 7, height: 7, borderRadius: "50%",
              background: "#1D9E75", display: "inline-block",
              animation: "pulse-dot 1.8s ease-in-out infinite",
            }} />
            Multi-Agent AI Platform
          </div>

          {/* Headline */}
          <h1 style={{
            fontFamily: "'DM Serif Display', serif",
            fontSize: "clamp(42px, 5vw, 68px)",
            fontWeight: 400,
            lineHeight: 1.05,
            letterSpacing: "-0.03em",
            marginBottom: 20,
          }}>
            Continuum
            <br />
            <span style={{ color: "#1D9E75" }}>Care</span>
          </h1>

          <p style={{
            fontSize: 19,
            color: "rgba(255,255,255,0.65)",
            marginBottom: 52,
            fontWeight: 400,
            lineHeight: 1.5,
          }}>
            The care system that never sleeps.<br />
            <span style={{ fontSize: 15, color: "rgba(255,255,255,0.45)" }}>
              AI-powered. Clinician-approved. Patient-safe.
            </span>
          </p>

          {/* Stats row */}
          <div style={{ display: "flex", gap: 0, marginBottom: 48 }}>
            {STATS.map(({ value, desc }, i) => (
              <div key={value} style={{
                flex: 1,
                paddingRight: i < STATS.length - 1 ? 24 : 0,
                borderRight: i < STATS.length - 1 ? "1px solid rgba(255,255,255,0.10)" : "none",
                marginRight: i < STATS.length - 1 ? 24 : 0,
              }}>
                <div style={{
                  fontFamily: "'DM Serif Display', serif",
                  fontSize: 28,
                  color: "#fff",
                  letterSpacing: "-0.02em",
                  lineHeight: 1.1,
                  marginBottom: 4,
                }}>{value}</div>
                <div style={{ fontSize: 12, color: "rgba(255,255,255,0.50)", lineHeight: 1.4 }}>{desc}</div>
              </div>
            ))}
          </div>

          {/* Agent pipeline visualization */}
          <div style={{ marginBottom: 40 }}>
            <div style={{
              fontSize: 11, fontWeight: 700, letterSpacing: "0.1em",
              color: "rgba(255,255,255,0.35)", textTransform: "uppercase",
              marginBottom: 14,
            }}>Agent Pipeline</div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              {AGENTS.map((a, i) => (
                <div key={a.label} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <div style={{
                    display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                  }}>
                    <div style={{
                      width: 38, height: 38, borderRadius: 10,
                      background: a.bg,
                      border: `1px solid ${a.color}40`,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 15, color: a.color,
                    }}>{a.icon}</div>
                    <span style={{ fontSize: 9, color: "rgba(255,255,255,0.40)", fontWeight: 600, letterSpacing: "0.06em" }}>
                      {a.label.toUpperCase().slice(0, 4)}
                    </span>
                  </div>
                  {i < AGENTS.length - 1 && (
                    <div style={{
                      width: 18, height: 1,
                      background: "linear-gradient(90deg, rgba(29,158,117,0.5), rgba(29,158,117,0.2))",
                      marginBottom: 14,
                    }} />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Approval gate note */}
          <div style={{
            padding: "14px 18px",
            background: "rgba(29,158,117,0.12)",
            borderRadius: 12,
            borderLeft: "3px solid #1D9E75",
          }}>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.75)", lineHeight: 1.6 }}>
              Every care plan passes through a mandatory clinician approval gate before reaching any patient.
            </div>
          </div>
        </div>
      </div>

      {/* ── RIGHT — Intake Form ─────────────────────────────────────────────── */}
      <div style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "48px 40px",
        overflowY: "auto",
        background: "var(--cc-bg)",
      }}>
        <div style={{ width: "100%", maxWidth: 520 }}>

          {/* Header */}
          <div style={{ marginBottom: 36 }}>
            <div style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              background: "var(--cc-mint)", color: "var(--cc-forest)",
              borderRadius: 99, padding: "4px 12px",
              fontSize: 11, fontWeight: 700, letterSpacing: "0.08em",
              textTransform: "uppercase", marginBottom: 14,
            }}>
              <i className="bi bi-shield-check" style={{ fontSize: 11 }} />
              New Patient Intake
            </div>
            <h2 style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: 32,
              color: "var(--cc-text)",
              marginBottom: 8,
              letterSpacing: "-0.02em",
            }}>
              Begin Care Planning
            </h2>
            <p style={{ color: "var(--cc-text-2)", fontSize: 14, lineHeight: 1.6 }}>
              Describe the clinical scenario to launch the AI-assisted pipeline. All fields except the scenario are optional.
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>

            {/* Name + Age row */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Patient Name" icon="bi-person">
                <input
                  className="cc-input"
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Jane Doe"
                />
              </Field>
              <Field label="Age" icon="bi-calendar3">
                <input
                  className="cc-input"
                  type="number"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="72"
                  min={0} max={120}
                />
              </Field>
            </div>

            <Field label="Diagnoses" icon="bi-clipboard2-pulse">
              <input
                className="cc-input"
                type="text"
                value={diagnoses}
                onChange={(e) => setDiagnoses(e.target.value)}
                placeholder="e.g. Type 2 Diabetes, Hypertension, CKD Stage 3"
              />
            </Field>

            <Field label="Current Medications" icon="bi-capsule">
              <input
                className="cc-input"
                type="text"
                value={medications}
                onChange={(e) => setMedications(e.target.value)}
                placeholder="e.g. Metformin 500mg, Lisinopril 10mg"
              />
            </Field>

            <Field label="Clinical Scenario" icon="bi-file-medical" required>
              <textarea
                className="cc-input"
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
                required
                placeholder="Describe the clinical situation, recent changes, concerns, or care goals. The AI pipeline will analyze this and generate a comprehensive care plan."
                rows={6}
                style={{ resize: "vertical", minHeight: 140 }}
              />
            </Field>

            {error && (
              <div className="cc-alert cc-alert-red">
                <i className="bi bi-exclamation-triangle-fill" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !scenario.trim()}
              className="btn-cc btn-cc-primary"
              style={{ width: "100%", fontSize: 16, padding: "16px 28px", borderRadius: 14 }}
            >
              {loading ? (
                <>
                  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" style={{ animation: "spin 0.8s linear infinite" }}>
                    <circle cx="9" cy="9" r="7" stroke="rgba(255,255,255,0.3)" strokeWidth="2.5" />
                    <path d="M9 2a7 7 0 0 1 7 7" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                  Starting AI Pipeline...
                </>
              ) : (
                <>
                  Launch Care Pipeline
                  <i className="bi bi-arrow-right" style={{ fontSize: 16 }} />
                </>
              )}
            </button>
          </form>

          {/* Trust note */}
          <div style={{
            marginTop: 20,
            padding: "14px 18px",
            background: "var(--cc-mint)",
            borderRadius: 12,
            fontSize: 13,
            color: "var(--cc-forest)",
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
          }}>
            <i className="bi bi-info-circle-fill" style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              The pipeline will pause at a mandatory clinician approval gate before any plan is delivered to the patient.
            </span>
          </div>

          {/* Quick links */}
          <div style={{
            marginTop: 24,
            display: "flex",
            gap: 16,
            justifyContent: "center",
            paddingTop: 20,
            borderTop: "1px solid var(--cc-border)",
          }}>
            {[
              { href: "/dashboard", icon: "bi-grid-1x2", label: "Dashboard" },
              { href: "/patient",   icon: "bi-heart-pulse", label: "Patient View" },
              { href: "/caregiver", icon: "bi-people",     label: "Caregiver" },
            ].map(({ href, icon, label }) => (
              <a key={href} href={href} style={{
                display: "flex", alignItems: "center", gap: 6,
                fontSize: 12, fontWeight: 600, color: "var(--cc-text-2)",
                textDecoration: "none",
                padding: "6px 12px",
                borderRadius: 8,
                border: "1px solid var(--cc-border)",
                background: "#fff",
                transition: "var(--cc-t)",
              }}
              onMouseOver={e => (e.currentTarget.style.color = "var(--cc-forest)")}
              onMouseOut={e  => (e.currentTarget.style.color = "var(--cc-text-2)")}
              >
                <i className={`bi ${icon}`} style={{ fontSize: 13 }} />
                {label}
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, icon, required, children }: {
  label: string; icon?: string; required?: boolean; children: React.ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label style={{
        fontSize: 12, fontWeight: 700, color: "var(--cc-text)",
        letterSpacing: "0.04em", textTransform: "uppercase",
        display: "flex", alignItems: "center", gap: 6,
      }}>
        {icon && <i className={`bi ${icon}`} style={{ color: "var(--cc-emerald)", fontSize: 13 }} />}
        {label}
        {required && <span style={{ color: "var(--cc-emerald)", fontSize: 14 }}>*</span>}
      </label>
      {children}
    </div>
  );
}
