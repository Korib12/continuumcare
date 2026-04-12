"use client";

import VoiceButton from "./VoiceButton";
import type { CarePlan } from "@/lib/types";

interface Props {
  carePlan: CarePlan;
}

export default function CarePlanOutput({ carePlan }: Props) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 20,
        animation: "fade-in 0.4s ease forwards",
      }}
    >
      {/* Clinical Summary */}
      <Section
        title="Clinical Summary"
        badge={{ label: "MD View", color: "#7C3AED", bg: "#F5F3FF" }}
      >
        <p style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.8 }}>
          {carePlan.clinical_summary}
        </p>
      </Section>

      {/* Patient Instructions */}
      <Section
        title="Patient Instructions"
        badge={{ label: "Patient View", color: "#2563EB", bg: "#EFF6FF" }}
        action={<VoiceButton text={carePlan.patient_instructions} />}
      >
        <MarkdownBlock text={carePlan.patient_instructions} />
      </Section>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Medications */}
        <Section
          title="Medications"
          badge={{ label: "Rx", color: "#D97706", bg: "#FEF3C7" }}
        >
          <BulletList items={carePlan.medications} color="var(--teal-mid)" />
        </Section>

        {/* Dietary Guidelines */}
        <Section
          title="Dietary Guidelines"
          badge={{ label: "Nutrition", color: "#059669", bg: "#ECFDF5" }}
        >
          <BulletList items={carePlan.dietary_guidelines} color="var(--teal-mid)" />
        </Section>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Activity Restrictions */}
        <Section
          title="Activity Restrictions"
          badge={{ label: "Physical", color: "#D97706", bg: "#FEF3C7" }}
        >
          <BulletList items={carePlan.activity_restrictions} color="var(--teal-mid)" />
        </Section>

        {/* Follow-up Schedule */}
        <Section
          title="Follow-up Schedule"
          badge={{ label: "Appointments", color: "#2563EB", bg: "#EFF6FF" }}
        >
          <BulletList items={carePlan.followup} color="var(--teal-mid)" />
        </Section>
      </div>

      {/* Warning Signs — coral border */}
      <Section
        title="Warning Signs"
        badge={{ label: "URGENT", color: "var(--coral)", bg: "#FFF1EE" }}
        borderColor="var(--coral)"
      >
        <BulletList items={carePlan.warning_signs} color="var(--coral)" />
      </Section>

      {/* Ongoing Care Flags */}
      {carePlan.ongoing_care_flags?.length > 0 && (
        <Section
          title="Ongoing Care Flags"
          badge={{ label: "Monitoring", color: "#7C3AED", bg: "#F5F3FF" }}
        >
          <BulletList items={carePlan.ongoing_care_flags} color="var(--teal-mid)" />
        </Section>
      )}

      {/* DDI Alerts — CONTRAINDICATED or MAJOR only */}
      {carePlan.ddi_alerts && carePlan.ddi_alerts.length > 0 && (
        <Section
          title="Drug Interaction Alerts"
          badge={{ label: "Pharmacist · DDI", color: "#B91C1C", bg: "#FEF2F2" }}
          borderColor="#FCA5A5"
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {carePlan.ddi_alerts.map((alert, i) => (
              <div key={i} style={{ borderRadius: 8, padding: "10px 12px", background: alert.severity === "CONTRAINDICATED" ? "#FEF2F2" : "#FFFBEB", border: `1px solid ${alert.severity === "CONTRAINDICATED" ? "#FCA5A5" : "#FDE68A"}` }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: alert.severity === "CONTRAINDICATED" ? "#B91C1C" : "#D97706", letterSpacing: "0.05em" }}>{alert.severity}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>{alert.drugs}</span>
                </div>
                <p style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.6, margin: 0 }}>{alert.action}</p>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Monitoring Plan */}
      {carePlan.monitoring_plan && carePlan.monitoring_plan.length > 0 && (
        <Section
          title="Monitoring Plan"
          badge={{ label: "Pharmacist · Labs", color: "#0369A1", bg: "#E0F2FE" }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {carePlan.monitoring_plan.map((m, i) => (
              <div key={i} style={{ borderRadius: 8, padding: "10px 12px", background: "var(--surface)", border: "1px solid #E2DED8" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>{m.medication}</div>
                <div style={{ fontSize: 12, color: "var(--text2)", lineHeight: 1.6 }}>
                  <span style={{ color: "#0369A1" }}>Labs: </span>{Array.isArray(m.labs) ? m.labs.join(", ") : m.labs}
                  {m.frequency && <span> · <span style={{ color: "#0369A1" }}>When: </span>{m.frequency}</span>}
                  {m.threshold && <span> · <span style={{ color: "#DC2626" }}>Act if: </span>{m.threshold}</span>}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Deprescribing */}
      {carePlan.deprescribing && carePlan.deprescribing.length > 0 && (
        <Section
          title="Deprescribing Candidates"
          badge={{ label: "Pharmacist · Safety", color: "#7C3AED", bg: "#F5F3FF" }}
        >
          <p style={{ fontSize: 12, color: "var(--text2)", marginBottom: 10, lineHeight: 1.5 }}>
            These medications should be reviewed for discontinuation or dose reduction:
          </p>
          <BulletList items={carePlan.deprescribing} color="#7C3AED" />
        </Section>
      )}

      {/* Caregiver Instructions */}
      {carePlan.caregiver_instructions && carePlan.caregiver_instructions.length > 0 && (
        <Section
          title="Caregiver Instructions"
          badge={{ label: "Family · Support", color: "#059669", bg: "#ECFDF5" }}
        >
          <BulletList items={carePlan.caregiver_instructions} color="#059669" />
        </Section>
      )}

      {/* Gemini Search Grounding Sources */}
      {carePlan.sources && carePlan.sources.length > 0 && (
        <Section
          title="Evidence Sources"
          badge={{ label: "Gemini · Search Grounded", color: "#1A73E8", bg: "#E8F0FE" }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {carePlan.sources.map((src, i) => (
              <a
                key={i}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                  textDecoration: "none",
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: "var(--surface)",
                  border: "1px solid #E2DED8",
                }}
              >
                <span style={{ fontSize: 13, color: "#1A73E8", flexShrink: 0, marginTop: 1 }}>↗</span>
                <span style={{ fontSize: 13, color: "#1A73E8", lineHeight: 1.5, wordBreak: "break-word" }}>
                  {src.title || src.url}
                </span>
              </a>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function Section({
  title,
  badge,
  action,
  borderColor,
  children,
}: {
  title: string;
  badge: { label: string; color: string; bg: string };
  action?: React.ReactNode;
  borderColor?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        background: "var(--surface2)",
        borderRadius: 12,
        border: `1.5px solid ${borderColor ?? "#E2DED8"}`,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "12px 16px",
          borderBottom: "1px solid #F0EDE7",
        }}
      >
        <h3
          style={{
            fontFamily: "'DM Serif Display', serif",
            fontSize: 16,
            fontWeight: 400,
            color: "var(--text)",
            flex: 1,
          }}
        >
          {title}
        </h3>
        <div
          style={{
            padding: "3px 10px",
            borderRadius: 20,
            background: badge.bg,
            color: badge.color,
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.05em",
          }}
        >
          {badge.label}
        </div>
        {action}
      </div>
      <div style={{ padding: "14px 16px" }}>{children}</div>
    </div>
  );
}

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/\*\*(.*?)\*\*/g);
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i}>{part}</strong> : part
  );
}

function MarkdownBlock({ text }: { text: string }) {
  const lines = text.split("\n").filter((l) => l.trim());
  const nodes: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length) {
      nodes.push(
        <ul key={nodes.length} style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 6, margin: "8px 0" }}>
          {listItems.map((item, i) => (
            <li key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span style={{ color: "var(--teal-mid)", marginTop: 2, flexShrink: 0 }}>•</span>
              <span style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.65 }}>{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      listItems = [];
    }
  };

  for (const line of lines) {
    const isBullet = /^[•\-\*]\s/.test(line);
    if (isBullet) {
      listItems.push(line.replace(/^[•\-\*]\s/, ""));
    } else {
      flushList();
      nodes.push(
        <p key={nodes.length} style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.75, margin: "6px 0" }}>
          {renderInline(line)}
        </p>
      );
    }
  }
  flushList();
  return <div>{nodes}</div>;
}

function BulletList({ items, color }: { items: string[]; color: string }) {
  if (!items?.length) {
    return <p style={{ fontSize: 13, color: "var(--text2)" }}>None specified.</p>;
  }
  return (
    <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
      {items.map((item, i) => (
        <li key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
          <div
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: color,
              flexShrink: 0,
              marginTop: 6,
            }}
          />
          <span style={{ fontSize: 13.5, color: "var(--text)", lineHeight: 1.6 }}>
            {renderInline(item)}
          </span>
        </li>
      ))}
    </ul>
  );
}
