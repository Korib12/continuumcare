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
        <p style={{ fontSize: 14, color: "var(--text)", lineHeight: 1.8 }}>
          {carePlan.patient_instructions}
        </p>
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
            {item}
          </span>
        </li>
      ))}
    </ul>
  );
}
