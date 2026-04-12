"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { runPipeline } from "@/lib/api";

const PATIENT_ID = "demo_patient_001";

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
    if (age) contextParts.push(`Age: ${age}`);
    if (diagnoses) contextParts.push(`Diagnoses: ${diagnoses}`);
    if (medications) contextParts.push(`Medications: ${medications}`);
    contextParts.push(`Clinical Scenario: ${scenario}`);

    const input_text = contextParts.join("\n");

    try {
      await runPipeline({ patient_id: PATIENT_ID, input_text, roster: "medical" });
      sessionStorage.setItem(
        "cc_patient",
        JSON.stringify({ name: patientName, age, diagnoses, medications, scenario })
      );
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start pipeline");
      setLoading(false);
    }
  }

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "var(--surface)" }}>
      {/* LEFT — hero */}
      <div
        style={{
          flex: 1,
          background: "var(--teal)",
          color: "#fff",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "64px 56px",
        }}
      >
        <div style={{ maxWidth: 480 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              background: "rgba(255,255,255,0.12)",
              borderRadius: 24,
              padding: "6px 16px",
              marginBottom: 28,
              fontSize: 13,
              fontWeight: 600,
              letterSpacing: "0.05em",
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: "#1D9E75",
                display: "inline-block",
                animation: "pulse-dot 1.5s ease-in-out infinite",
              }}
            />
            MULTI-AGENT AI PLATFORM
          </div>

          <h1
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: "clamp(36px, 5vw, 60px)",
              fontWeight: 400,
              lineHeight: 1.1,
              marginBottom: 20,
              letterSpacing: "-0.02em",
            }}
          >
            Continuum
            <br />
            <span style={{ color: "#1D9E75" }}>Care</span>
          </h1>

          <p
            style={{
              fontSize: 20,
              color: "rgba(255,255,255,0.75)",
              marginBottom: 48,
              fontWeight: 400,
            }}
          >
            The care system that never sleeps.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {[
              {
                stat: "1 in 5",
                desc: "patients readmitted within 30 days of discharge",
              },
              {
                stat: "47 hrs/week",
                desc: "average caregiver burden — unpaid, invisible, exhausting",
              },
              {
                stat: "Zero",
                desc: "AI systems with human approval gates — until now",
              },
            ].map(({ stat, desc }) => (
              <div key={stat} style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                <div
                  style={{
                    width: 4,
                    height: 40,
                    background: "#1D9E75",
                    borderRadius: 2,
                    flexShrink: 0,
                    marginTop: 2,
                  }}
                />
                <div>
                  <div
                    style={{
                      fontFamily: "'DM Serif Display', serif",
                      fontSize: 22,
                      color: "#fff",
                    }}
                  >
                    {stat}
                  </div>
                  <div style={{ fontSize: 14, color: "rgba(255,255,255,0.65)" }}>
                    {desc}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              marginTop: 56,
              padding: "16px 20px",
              background: "rgba(29,158,117,0.2)",
              borderRadius: 12,
              borderLeft: "3px solid #1D9E75",
            }}
          >
            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.8)", lineHeight: 1.6 }}>
              5 AI agents collaborate in real-time: orchestration, clinical reasoning,
              patient communication, safety monitoring — all with a mandatory clinician
              approval gate before any plan reaches a patient.
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT — intake form */}
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "48px 40px",
          overflowY: "auto",
        }}
      >
        <div style={{ width: "100%", maxWidth: 520 }}>
          <div style={{ marginBottom: 32 }}>
            <h2
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontSize: 28,
                color: "var(--text)",
                marginBottom: 6,
              }}
            >
              New Patient Intake
            </h2>
            <p style={{ color: "var(--text2)", fontSize: 14 }}>
              Describe the clinical scenario to begin AI-assisted care planning.
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <FormField label="Patient Name">
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Jane Doe"
                  style={inputStyle}
                />
              </FormField>
              <FormField label="Age">
                <input
                  type="number"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="72"
                  min={0}
                  max={120}
                  style={inputStyle}
                />
              </FormField>
            </div>

            <FormField label="Diagnoses">
              <input
                type="text"
                value={diagnoses}
                onChange={(e) => setDiagnoses(e.target.value)}
                placeholder="e.g. Type 2 Diabetes, Hypertension, CKD Stage 3"
                style={inputStyle}
              />
            </FormField>

            <FormField label="Current Medications">
              <input
                type="text"
                value={medications}
                onChange={(e) => setMedications(e.target.value)}
                placeholder="e.g. Metformin 500mg, Lisinopril 10mg"
                style={inputStyle}
              />
            </FormField>

            <FormField label="Clinical Scenario *">
              <textarea
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
                required
                placeholder="Describe the clinical situation, recent changes, concerns, or care goals in detail. The AI pipeline will analyze this and generate a comprehensive care plan."
                rows={6}
                style={{ ...inputStyle, resize: "vertical", minHeight: 140 }}
              />
            </FormField>

            {error && (
              <div
                style={{
                  padding: "12px 16px",
                  background: "#FEE2E2",
                  borderRadius: 8,
                  color: "#B91C1C",
                  fontSize: 14,
                  border: "1px solid #FECACA",
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !scenario.trim()}
              style={{
                background: loading || !scenario.trim() ? "#9E9B94" : "var(--teal)",
                color: "#fff",
                border: "none",
                borderRadius: 10,
                padding: "16px 24px",
                fontSize: 16,
                fontWeight: 600,
                fontFamily: "'Instrument Sans', sans-serif",
                cursor: loading || !scenario.trim() ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 10,
                transition: "background 0.2s",
              }}
            >
              {loading ? (
                <>
                  <Spinner />
                  Starting AI Pipeline...
                </>
              ) : (
                <>
                  <span>Launch Care Pipeline</span>
                  <span style={{ fontSize: 18 }}>→</span>
                </>
              )}
            </button>
          </form>

          <div
            style={{
              marginTop: 24,
              padding: "14px 16px",
              background: "var(--teal-light)",
              borderRadius: 8,
              fontSize: 13,
              color: "var(--teal)",
              display: "flex",
              gap: 8,
              alignItems: "flex-start",
            }}
          >
            <span style={{ flexShrink: 0, marginTop: 1 }}>ℹ</span>
            <span>
              The pipeline will pause at an approval gate before delivering any plan to the
              patient. You will review and approve or modify the AI recommendation.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label
        style={{
          fontSize: 13,
          fontWeight: 600,
          color: "var(--text)",
          letterSpacing: "0.02em",
        }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 14px",
  border: "1.5px solid #E2DED8",
  borderRadius: 8,
  fontSize: 14,
  fontFamily: "'Instrument Sans', sans-serif",
  color: "var(--text)",
  background: "var(--surface2)",
  outline: "none",
  transition: "border-color 0.15s",
};

function Spinner() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      style={{ animation: "spin 0.8s linear infinite" }}
    >
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <circle cx="9" cy="9" r="7" stroke="rgba(255,255,255,0.3)" strokeWidth="2.5" />
      <path
        d="M9 2a7 7 0 0 1 7 7"
        stroke="#fff"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
