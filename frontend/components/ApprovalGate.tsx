"use client";

import { useState } from "react";
import { approve } from "@/lib/api";
import type { ApprovalPayload } from "@/lib/types";

const PATIENT_ID = "demo_patient_001";

interface Props {
  payload: ApprovalPayload;
  onDecision: () => void;
}

export default function ApprovalGate({ payload, onDecision }: Props) {
  const [loading, setLoading] = useState(false);
  const [decided, setDecided] = useState(false);
  const [modifying, setModifying] = useState(false);
  const [modifiedText, setModifiedText] = useState(payload.recommendation);
  const [error, setError] = useState<string | null>(null);

  async function handleAction(action: "approve" | "reject" | "modify") {
    setLoading(true);
    setError(null);
    try {
      await approve({
        patient_id: PATIENT_ID,
        run_id: payload.run_id,
        action,
        modified_text: action === "modify" ? modifiedText : undefined,
      });
      setDecided(true);
      onDecision();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
      setLoading(false);
    }
  }

  if (decided) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "40px 24px",
          animation: "fade-in 0.4s ease forwards",
        }}
      >
        <div
          style={{
            textAlign: "center",
            padding: "32px 40px",
            background: "var(--teal-light)",
            borderRadius: 16,
            border: "1.5px solid #1D9E75",
            maxWidth: 480,
          }}
        >
          <div style={{ fontSize: 32, marginBottom: 12 }}>✓</div>
          <div
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: 22,
              color: "var(--teal)",
              marginBottom: 8,
            }}
          >
            Clinician decision recorded
          </div>
          <div style={{ fontSize: 14, color: "#2D6A55" }}>
            Pipeline continuing — generating care plan...
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: "8px 0",
        animation: "fade-in 0.3s ease forwards",
      }}
    >
      {/* Header banner */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "14px 20px",
          background: "var(--amber-light)",
          border: "2px solid var(--amber)",
          borderRadius: "12px 12px 0 0",
          animation: "pulse-banner 2s ease-in-out infinite",
        }}
      >
        <div
          style={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: "var(--amber)",
            animation: "pulse-dot 1s ease-in-out infinite",
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontSize: 13,
            fontWeight: 800,
            color: "#92400E",
            letterSpacing: "0.1em",
          }}
        >
          ACTION REQUIRED — CLINICAL APPROVAL GATE
        </span>
      </div>

      {/* Card body */}
      <div
        style={{
          border: "2px solid var(--amber)",
          borderTop: "none",
          borderRadius: "0 0 12px 12px",
          padding: "24px",
          background: "var(--surface2)",
          display: "flex",
          flexDirection: "column",
          gap: 20,
        }}
      >
        {/* Reason */}
        <div>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "var(--text2)",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              marginBottom: 6,
            }}
          >
            Why approval is required
          </div>
          <p style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.6 }}>
            {payload.reason}
          </p>
        </div>

        {/* Recommendation */}
        <div>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "var(--text2)",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              marginBottom: 8,
            }}
          >
            AI Recommendation
          </div>
          {modifying ? (
            <textarea
              value={modifiedText}
              onChange={(e) => setModifiedText(e.target.value)}
              rows={6}
              style={{
                width: "100%",
                padding: "14px 16px",
                background: "#FFFBEB",
                border: "1.5px solid var(--amber)",
                borderRadius: 8,
                fontSize: 14,
                fontFamily: "'Instrument Sans', sans-serif",
                color: "var(--text)",
                resize: "vertical",
                outline: "none",
              }}
            />
          ) : (
            <div
              style={{
                padding: "16px",
                background: "var(--amber-light)",
                borderRadius: 8,
                border: "1px solid #FDE68A",
                fontSize: 14,
                color: "var(--text)",
                lineHeight: 1.7,
              }}
            >
              {payload.recommendation}
            </div>
          )}
        </div>

        {/* Error */}
        {error && (
          <div
            style={{
              padding: "10px 14px",
              background: "#FEE2E2",
              borderRadius: 8,
              color: "#B91C1C",
              fontSize: 13,
            }}
          >
            {error}
          </div>
        )}

        {/* Actions */}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <button
            onClick={() => handleAction("approve")}
            disabled={loading}
            style={{
              flex: 1,
              minWidth: 120,
              padding: "13px 20px",
              background: "var(--teal)",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 700,
              fontFamily: "'Instrument Sans', sans-serif",
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.7 : 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <span>✓</span> Approve
          </button>

          {modifying ? (
            <button
              onClick={() => handleAction("modify")}
              disabled={loading || !modifiedText.trim()}
              style={{
                flex: 1,
                minWidth: 120,
                padding: "13px 20px",
                background: "var(--amber)",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 700,
                fontFamily: "'Instrument Sans', sans-serif",
                cursor: loading ? "not-allowed" : "pointer",
                opacity: loading ? 0.7 : 1,
              }}
            >
              Submit Modification
            </button>
          ) : (
            <button
              onClick={() => setModifying(true)}
              disabled={loading}
              style={{
                flex: 1,
                minWidth: 120,
                padding: "13px 20px",
                background: "transparent",
                color: "var(--amber)",
                border: "2px solid var(--amber)",
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 700,
                fontFamily: "'Instrument Sans', sans-serif",
                cursor: loading ? "not-allowed" : "pointer",
              }}
            >
              ✎ Modify
            </button>
          )}

          <button
            onClick={() => handleAction("reject")}
            disabled={loading}
            style={{
              flex: 1,
              minWidth: 120,
              padding: "13px 20px",
              background: "transparent",
              color: "var(--coral)",
              border: "2px solid var(--coral)",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 700,
              fontFamily: "'Instrument Sans', sans-serif",
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.7 : 1,
            }}
          >
            ✕ Reject
          </button>
        </div>

        <div
          style={{
            fontSize: 12,
            color: "var(--text2)",
            textAlign: "center",
            paddingTop: 4,
          }}
        >
          Pipeline is paused. All AI agent activity halted until you decide.
        </div>
      </div>
    </div>
  );
}
