"use client";

import React, { useEffect, useState, useRef } from "react";
import {
  getLatestSensors, getLatestCarePlan, recordMedCheck,
  getMedChecks, getHealthBrief, subscribeToStream, speak,
} from "@/lib/api";
import type { CarePlan } from "@/lib/types";

const PATIENT_ID = "demo_patient_001";
const TODAY = new Date().toISOString().split("T")[0];

// Solana devnet — Memo program for immutable medication logging
const SOLANA_RPC = "https://api.devnet.solana.com";
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

async function logMedOnSolana(
  medication: string,
  taken: boolean,
  patientId: string,
  date: string
): Promise<string | null> {
  try {
    const {
      Connection,
      Keypair,
      Transaction,
      TransactionInstruction,
      PublicKey,
      sendAndConfirmTransaction,
      LAMPORTS_PER_SOL,
    } = await import("@solana/web3.js");

    // Load or create patient keypair from localStorage
    let keypair: InstanceType<typeof Keypair>;
    const stored = localStorage.getItem("cc_solana_sk");
    if (stored) {
      keypair = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored)));
    } else {
      keypair = Keypair.generate();
      localStorage.setItem(
        "cc_solana_sk",
        JSON.stringify(Array.from(keypair.secretKey))
      );
    }

    const connection = new Connection(SOLANA_RPC, "confirmed");

    // Airdrop if balance too low (devnet only)
    const balance = await connection.getBalance(keypair.publicKey);
    if (balance < 0.005 * LAMPORTS_PER_SOL) {
      const sig = await connection.requestAirdrop(
        keypair.publicKey,
        LAMPORTS_PER_SOL
      );
      await connection.confirmTransaction(sig, "confirmed");
    }

    const memo = JSON.stringify({
      app: "continuumcare",
      patient_id: patientId,
      medication,
      taken,
      date,
      ts: new Date().toISOString(),
    });

    const instruction = new TransactionInstruction({
      keys: [{ pubkey: keypair.publicKey, isSigner: true, isWritable: false }],
      programId: new PublicKey(MEMO_PROGRAM),
      data: Buffer.from(memo, "utf-8"),
    });

    const tx = new Transaction().add(instruction);
    const txSig = await sendAndConfirmTransaction(connection, tx, [keypair]);
    return txSig;
  } catch (e) {
    console.warn("[Solana] log failed:", e);
    return null;
  }
}

function getPatientInfo() {
  if (typeof window === "undefined") return null;
  try { return JSON.parse(sessionStorage.getItem("cc_patient") || "null"); } catch { return null; }
}

function parseMedNames(s: string): string[] {
  if (!s) return [];
  return s.split(",").map((m) => m.trim()).filter(Boolean);
}

function getGreeting(h: number) {
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  if (h >= 17 && h < 21) return "Good evening";
  return "Good night";
}

function hrColor(hr: number) {
  if (hr > 100 || hr < 50) return "#DC2626";
  return "#1A4A42";
}
function hrLabel(hr: number) {
  if (hr > 100) return "A little fast — rest and breathe slowly";
  if (hr < 50) return "A little slow — contact your care team";
  return "Your heart is beating normally";
}

function renderPatientText(text: string) {
  const lines = text.split("\n").filter((l) => l.trim());
  const nodes: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    nodes.push(
      <ul key={`ul${nodes.length}`} style={{ listStyle: "none", margin: "10px 0", padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        {bullets.map((b, i) => (
          <li key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <span style={{ color: "#1A4A42", fontSize: 20, flexShrink: 0, lineHeight: 1.4 }}>•</span>
            <span style={{ fontSize: 17, color: "#1A1A1A", lineHeight: 1.7 }}>{inline(b)}</span>
          </li>
        ))}
      </ul>
    );
    bullets = [];
  };
  for (const line of lines) {
    if (/^[•\-\*]\s/.test(line)) { bullets.push(line.replace(/^[•\-\*]\s/, "")); continue; }
    flush();
    const isSectionHead = /^\*\*(.+)\*\*$/.test(line.trim());
    if (isSectionHead) {
      nodes.push(<div key={nodes.length} style={{ fontSize: 18, fontWeight: 800, color: "#1A4A42", margin: "14px 0 4px" }}>{line.replace(/\*\*/g, "")}</div>);
    } else {
      nodes.push(<p key={nodes.length} style={{ fontSize: 17, color: "#1A1A1A", lineHeight: 1.75, margin: "6px 0" }}>{inline(line)}</p>);
    }
  }
  flush();
  return <div>{nodes}</div>;
}

function inline(t: string): React.ReactNode {
  return t.split(/\*\*(.*?)\*\*/g).map((p, i) => i % 2 === 1 ? <strong key={i}>{p}</strong> : p);
}

function scheduleReminder(med: string, time: string) {
  const r = JSON.parse(localStorage.getItem("cc_reminders") || "{}");
  r[med] = time;
  localStorage.setItem("cc_reminders", JSON.stringify(r));
}
function getReminders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(localStorage.getItem("cc_reminders") || "{}"); } catch { return {}; }
}

// Health score 0-100 based on vitals + med adherence
function calcHealthScore(hr: number | null, spo2: number | null, takenRatio: number): number {
  let score = 70;
  if (hr != null) { if (hr >= 55 && hr <= 95) score += 10; else score -= 10; }
  if (spo2 != null) { if (spo2 >= 95) score += 10; else if (spo2 < 90) score -= 15; }
  score += Math.round(takenRatio * 10);
  return Math.max(0, Math.min(100, score));
}

function ScoreRing({ score }: { score: number }) {
  const r = 44;
  const circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  const color = score >= 75 ? "#1D9E75" : score >= 50 ? "#D97706" : "#DC2626";
  return (
    <svg width={110} height={110} viewBox="0 0 110 110">
      <circle cx={55} cy={55} r={r} fill="none" stroke="#E5E2DC" strokeWidth={10} />
      <circle cx={55} cy={55} r={r} fill="none" stroke={color} strokeWidth={10}
        strokeDasharray={circ} strokeDashoffset={offset}
        strokeLinecap="round" transform="rotate(-90 55 55)"
        style={{ transition: "stroke-dashoffset 1s ease" }} />
      <text x={55} y={52} textAnchor="middle" fontSize={22} fontWeight={700} fill={color} fontFamily="DM Serif Display, serif">{score}</text>
      <text x={55} y={68} textAnchor="middle" fontSize={11} fill="#6B6860" fontFamily="Instrument Sans, sans-serif">/100</text>
    </svg>
  );
}

export default function PatientPage() {
  const [sensors, setSensors] = useState<{ heart_rate: number | null; spo2: number | null; steps: number | null; motion_status: string; alert_active: boolean } | null>(null);
  const [carePlan, setCarePlan] = useState<CarePlan | null>(null);
  const [medChecks, setMedChecks] = useState<Record<string, boolean>>({});
  const [reminders, setReminders] = useState<Record<string, string>>({});
  const [reminderTarget, setReminderTarget] = useState<string | null>(null);
  const [reminderTime, setReminderTime] = useState("08:00");
  const [healthBrief, setHealthBrief] = useState<string | null>(null);
  const [briefLoading, setBriefLoading] = useState(true);
  const [playingVoice, setPlayingVoice] = useState(false);
  const [carePlanUpdated, setCarePlanUpdated] = useState(false);
  const [tab, setTab] = useState<"home" | "meds" | "plan">("home");
  const [solanaLinks, setSolanaLinks] = useState<Record<string, string>>({});
  const [solanaPending, setSolanaPending] = useState<Record<string, boolean>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const patientInfo = typeof window !== "undefined" ? getPatientInfo() : null;
  const firstName = patientInfo?.name?.split(" ")[0] || "there";
  const medNames = parseMedNames(patientInfo?.medications || "");
  const h = new Date().getHours();
  const greeting = getGreeting(h);

  const takenCount = medNames.filter((m) => medChecks[m]).length;
  const allTaken = medNames.length > 0 && takenCount === medNames.length;
  const hr = sensors?.heart_rate ?? null;
  const healthScore = calcHealthScore(hr, sensors?.spo2 ?? null, medNames.length ? takenCount / medNames.length : 0);

  // Sensors
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      try { const d = await getLatestSensors(PATIENT_ID); if (!cancelled) setSensors(d as typeof sensors); } catch {}
    };
    poll(); const id = setInterval(poll, 5000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  // Care plan
  useEffect(() => {
    getLatestCarePlan(PATIENT_ID).then((r) => { if (r.care_plan) setCarePlan(r.care_plan); }).catch(() => {});
  }, []);

  // Medication checks
  useEffect(() => {
    if (!medNames.length) return;
    getMedChecks(PATIENT_ID, TODAY).then((r) => {
      const map: Record<string, boolean> = {};
      for (const c of r.checks) map[c.medication] = c.taken;
      setMedChecks(map);
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientInfo?.medications]);

  // Reminders + notification permission
  useEffect(() => {
    setReminders(getReminders());
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    const id = setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
      const r = getReminders();
      for (const [med, time] of Object.entries(r)) {
        if (time === hhmm && "Notification" in window && Notification.permission === "granted") {
          new Notification("Medication Reminder 💊", { body: `Time to take: ${med}` });
        }
      }
    }, 60000);
    return () => clearInterval(id);
  }, []);

  // AI health brief
  useEffect(() => {
    setBriefLoading(true);
    getHealthBrief(PATIENT_ID, firstName)
      .then((r) => setHealthBrief(r.brief))
      .catch(() => setHealthBrief(null))
      .finally(() => setBriefLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstName]);

  // SSE — real-time care plan updates from doctor
  useEffect(() => {
    const close = subscribeToStream(PATIENT_ID, {
      onOutputReady: () => {
        setCarePlanUpdated(true);
        getLatestCarePlan(PATIENT_ID).then((r) => { if (r.care_plan) { setCarePlan(r.care_plan); } }).catch(() => {});
        getHealthBrief(PATIENT_ID, firstName).then((r) => setHealthBrief(r.brief)).catch(() => {});
      },
    });
    return close;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstName]);

  async function playBrief() {
    if (!healthBrief || playingVoice) return;
    setPlayingVoice(true);
    try {
      const blob = await speak(healthBrief);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.play();
      audio.onended = () => { setPlayingVoice(false); URL.revokeObjectURL(url); };
    } catch { setPlayingVoice(false); }
  }

  function stopVoice() {
    audioRef.current?.pause();
    setPlayingVoice(false);
  }

  async function toggleMed(med: string) {
    const next = !medChecks[med];
    setMedChecks((prev) => ({ ...prev, [med]: next }));
    await recordMedCheck(PATIENT_ID, med, TODAY, next).catch(() => {});

    // Log medication check-off to Solana devnet when marked taken
    if (next) {
      setSolanaPending((prev) => ({ ...prev, [med]: true }));
      logMedOnSolana(med, true, PATIENT_ID, TODAY).then((sig) => {
        setSolanaPending((prev) => ({ ...prev, [med]: false }));
        if (sig) setSolanaLinks((prev) => ({ ...prev, [med]: sig }));
      });
    }
  }

  function saveReminder() {
    if (!reminderTarget) return;
    scheduleReminder(reminderTarget, reminderTime);
    setReminders(getReminders());
    setReminderTarget(null);
  }

  const scoreLabel = healthScore >= 80 ? "You're doing great today" : healthScore >= 60 ? "Doing well overall" : "Check in with your care team";
  const scoreColor = healthScore >= 80 ? "#166534" : healthScore >= 60 ? "#D97706" : "#DC2626";

  return (
    <div style={{ minHeight: "100vh", background: "#F0FDF8", display: "flex", flexDirection: "column", maxWidth: 480, margin: "0 auto", fontFamily: "'Instrument Sans', sans-serif" }}>

      {/* Reminder modal */}
      {reminderTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "flex-end", zIndex: 100 }}>
          <div style={{ background: "#fff", borderRadius: "20px 20px 0 0", padding: "28px 24px", width: "100%" }}>
            <div style={{ fontSize: 19, fontWeight: 700, color: "#1A1A1A", marginBottom: 4 }}>Set Daily Reminder</div>
            <div style={{ fontSize: 16, color: "#6B6860", marginBottom: 20 }}>💊 {reminderTarget}</div>
            <input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)}
              style={{ width: "100%", padding: "16px", fontSize: 26, border: "2px solid #E5E2DC", borderRadius: 14, marginBottom: 16, textAlign: "center", outline: "none", fontFamily: "'DM Serif Display', serif" }} />
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setReminderTarget(null)} style={{ flex: 1, padding: "15px", background: "#F3F4F6", color: "#1A1A1A", border: "none", borderRadius: 12, fontSize: 16, fontWeight: 600, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>Cancel</button>
              <button onClick={saveReminder} style={{ flex: 2, padding: "15px", background: "#1A4A42", color: "#fff", border: "none", borderRadius: 12, fontSize: 16, fontWeight: 700, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>Save Reminder 🔔</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div style={{ background: "linear-gradient(135deg, #1A4A42 0%, #0D3329 100%)", padding: "28px 24px 20px" }}>
        {carePlanUpdated && (
          <div style={{ marginBottom: 12, padding: "8px 14px", background: "rgba(29,158,117,0.3)", borderRadius: 10, color: "#7FE5C0", fontSize: 13, fontWeight: 600 }}>
            Your doctor just updated your care plan
          </div>
        )}
        <div style={{ fontSize: 14, color: "rgba(255,255,255,0.5)", marginBottom: 6 }}>
          {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </div>
        <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 32, color: "#fff", lineHeight: 1.15, marginBottom: 20 }}>
          {greeting},<br />{firstName}
        </div>

        {/* AI Health Brief card */}
        <div style={{ background: "rgba(255,255,255,0.08)", borderRadius: 16, padding: "16px 18px", border: "1px solid rgba(255,255,255,0.12)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.5)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
              Your Daily Brief · AI
            </div>
            {healthBrief && (
              <button onClick={playingVoice ? stopVoice : playBrief} style={{ background: "rgba(255,255,255,0.15)", border: "none", borderRadius: 20, padding: "4px 12px", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif", display: "flex", alignItems: "center", gap: 5 }}>
                {playingVoice ? "⏹ Stop" : "🔊 Listen"}
              </button>
            )}
          </div>
          {briefLoading ? (
            <div style={{ fontSize: 15, color: "rgba(255,255,255,0.5)", fontStyle: "italic" }}>Preparing your health update...</div>
          ) : (
            <div style={{ fontSize: 16, color: "rgba(255,255,255,0.9)", lineHeight: 1.7 }}>{healthBrief ?? "Have a great day!"}</div>
          )}
        </div>

        {/* Tab bar */}
        <div style={{ display: "flex", gap: 4, marginTop: 16 }}>
          {([["home", "My Health"], ["meds", "Medications"], ["plan", "Care Plan"]] as const).map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} style={{ flex: 1, padding: "9px 4px", border: "none", borderRadius: 8, background: tab === id ? "rgba(255,255,255,0.18)" : "transparent", color: tab === id ? "#fff" : "rgba(255,255,255,0.45)", fontSize: 13, fontWeight: tab === id ? 700 : 500, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>{label}</button>
          ))}
        </div>
      </div>

      <div style={{ flex: 1, padding: "20px 16px", display: "flex", flexDirection: "column", gap: 14 }}>

        {/* HOME TAB */}
        {tab === "home" && (
          <>
            {/* Alert */}
            {sensors?.alert_active && (
              <div style={{ padding: "14px 18px", background: "#DC2626", borderRadius: 14, color: "#fff", fontWeight: 700, fontSize: 16, display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: 24 }}>🚨</span>
                <span>Your care team has been notified. Please stay still and rest.</span>
              </div>
            )}

            {/* Health score + HR */}
            <div style={{ background: "#fff", borderRadius: 20, padding: "22px", border: "1.5px solid #E5E2DC", display: "flex", alignItems: "center", gap: 20 }}>
              <ScoreRing score={healthScore} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 17, fontWeight: 700, color: scoreColor, marginBottom: 6 }}>{scoreLabel}</div>
                {hr != null && (
                  <div style={{ fontSize: 15, color: "#1A1A1A", marginBottom: 4 }}>
                    Heart rate: <strong style={{ color: hrColor(hr) }}>{hr} bpm</strong>
                  </div>
                )}
                <div style={{ fontSize: 14, color: "#6B6860", lineHeight: 1.5 }}>{hr != null ? hrLabel(hr) : "Waiting for sensor data"}</div>
              </div>
            </div>

            {/* Vitals grid */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div style={{ background: "#fff", borderRadius: 16, padding: "18px", border: `1.5px solid ${sensors?.spo2 != null && sensors.spo2 < 94 ? "#FCA5A5" : "#E5E2DC"}`, textAlign: "center" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#6B6860", marginBottom: 8 }}>Blood Oxygen</div>
                <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 42, color: sensors?.spo2 != null && sensors.spo2 < 94 ? "#DC2626" : "#1A4A42" }}>
                  {sensors?.spo2 ?? "--"}<span style={{ fontSize: 18 }}>%</span>
                </div>
                <div style={{ fontSize: 13, color: "#6B6860", marginTop: 5 }}>
                  {sensors?.spo2 != null ? (sensors.spo2 >= 94 ? "Normal" : "Low — rest") : "No signal"}
                </div>
              </div>
              <div style={{ background: "#fff", borderRadius: 16, padding: "18px", border: "1.5px solid #E5E2DC", textAlign: "center" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#6B6860", marginBottom: 8 }}>Steps Today</div>
                <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 42, color: "#1A4A42" }}>{sensors?.steps ?? "--"}</div>
                <div style={{ fontSize: 13, color: "#6B6860", marginTop: 5 }}>Keep moving!</div>
              </div>
            </div>

            {/* Medication snapshot */}
            {medNames.length > 0 && (
              <div style={{ background: allTaken ? "#F0FDF4" : "#fff", borderRadius: 16, padding: "18px 20px", border: `1.5px solid ${allTaken ? "#BBF7D0" : "#E5E2DC"}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                  <div style={{ fontSize: 17, fontWeight: 700, color: "#1A1A1A" }}>Medications Today</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: allTaken ? "#166534" : "#D97706" }}>{takenCount}/{medNames.length}</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                  {medNames.map((med) => (
                    <div key={med} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ width: 22, height: 22, borderRadius: 7, background: medChecks[med] ? "#1A4A42" : "#E5E7EB", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {medChecks[med] && <span style={{ color: "#fff", fontSize: 12 }}>✓</span>}
                      </div>
                      <span style={{ fontSize: 16, color: medChecks[med] ? "#6B6860" : "#1A1A1A", textDecoration: medChecks[med] ? "line-through" : "none", flex: 1 }}>{med}</span>
                      {reminders[med] && <span style={{ fontSize: 13, color: "#6B6860" }}>🔔 {reminders[med]}</span>}
                    </div>
                  ))}
                </div>
                <button onClick={() => setTab("meds")} style={{ width: "100%", padding: "13px", background: "#1A4A42", color: "#fff", border: "none", borderRadius: 12, fontSize: 16, fontWeight: 600, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>
                  Manage Medications →
                </button>
              </div>
            )}

            {/* Sensor Hub link */}
            <a href="/sensor" style={{ display: "flex", alignItems: "center", gap: 14, background: "#fff", borderRadius: 16, padding: "18px 20px", border: "1.5px solid #E5E2DC", textDecoration: "none" }}>
              <span style={{ fontSize: 28 }}>⌚</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#1A1A1A" }}>Connect Galaxy Watch</div>
                <div style={{ fontSize: 13, color: "#6B6860", marginTop: 2 }}>Stream heart rate &amp; fall detection live</div>
              </div>
              <span style={{ color: "#1A4A42", fontSize: 20 }}>→</span>
            </a>

            {/* Emergency */}
            <div style={{ background: "#fff", borderRadius: 16, padding: "20px", border: "1.5px solid #E5E2DC" }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: "#1A1A1A", marginBottom: 14 }}>Need Help?</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <a href="tel:911" style={{ display: "block", padding: "17px", background: "#DC2626", color: "#fff", borderRadius: 14, fontSize: 19, fontWeight: 800, textAlign: "center", textDecoration: "none", letterSpacing: "0.02em" }}>🚨 Call 911 — Emergency</a>
                <a href="tel:+1" style={{ display: "block", padding: "17px", background: "#1A4A42", color: "#fff", borderRadius: 14, fontSize: 19, fontWeight: 700, textAlign: "center", textDecoration: "none" }}>📞 Call My Doctor</a>
              </div>
            </div>
          </>
        )}

        {/* MEDICATIONS TAB */}
        {tab === "meds" && (
          <>
            <div style={{ background: "#fff", borderRadius: 14, padding: "18px 20px", border: "1.5px solid #E5E2DC" }}>
              <div style={{ fontSize: 19, fontWeight: 700, color: "#1A1A1A" }}>Today&apos;s Medications</div>
              <div style={{ fontSize: 15, color: "#6B6860", marginTop: 3 }}>
                {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
              </div>
              <div style={{ marginTop: 10, fontSize: 16, fontWeight: 700, color: allTaken ? "#166534" : "#D97706" }}>
                {takenCount} of {medNames.length} taken today
              </div>
            </div>

            {medNames.length === 0 ? (
              <div style={{ background: "#fff", borderRadius: 14, padding: "32px", textAlign: "center", color: "#6B6860", fontSize: 16, border: "1.5px solid #E5E2DC", lineHeight: 1.6 }}>
                Your medication list will appear here once your doctor creates your care plan.
              </div>
            ) : (
              medNames.map((med) => {
                const taken = medChecks[med] ?? false;
                return (
                  <div key={med} style={{ background: taken ? "#F0FDF4" : "#fff", borderRadius: 16, border: `2px solid ${taken ? "#86EFAC" : "#E5E2DC"}`, overflow: "hidden" }}>
                    <button onClick={() => toggleMed(med)} style={{ width: "100%", background: "transparent", border: "none", padding: "20px", display: "flex", alignItems: "center", gap: 16, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>
                      <div style={{ width: 44, height: 44, borderRadius: 14, background: taken ? "#1A4A42" : "#F3F4F6", border: taken ? "none" : "2px solid #D1D5DB", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 22 }}>
                        {taken ? <span style={{ color: "#fff" }}>✓</span> : "💊"}
                      </div>
                      <div style={{ flex: 1, textAlign: "left" }}>
                        <div style={{ fontSize: 19, fontWeight: 600, color: taken ? "#166534" : "#1A1A1A", textDecoration: taken ? "line-through" : "none" }}>{med}</div>
                        <div style={{ fontSize: 14, color: "#6B6860", marginTop: 4 }}>{taken ? "Taken today" : "Tap to mark as taken"}</div>
                        {solanaPending[med] && (
                          <div style={{ fontSize: 12, color: "#9945FF", marginTop: 3 }}>◎ Logging to Solana...</div>
                        )}
                        {solanaLinks[med] && !solanaPending[med] && (
                          <a href={`https://explorer.solana.com/tx/${solanaLinks[med]}?cluster=devnet`} target="_blank" rel="noopener noreferrer"
                            style={{ fontSize: 12, color: "#9945FF", textDecoration: "none", marginTop: 3, display: "block", fontWeight: 600 }}>
                            ◎ Logged on Solana ↗
                          </a>
                        )}
                      </div>
                    </button>
                    <div style={{ padding: "0 20px 16px", display: "flex", alignItems: "center", gap: 8 }}>
                      <button onClick={() => { setReminderTarget(med); setReminderTime(reminders[med] || "08:00"); }}
                        style={{ padding: "9px 16px", background: reminders[med] ? "#F0FDF4" : "#F3F4F6", color: reminders[med] ? "#166534" : "#6B6860", border: `1px solid ${reminders[med] ? "#BBF7D0" : "#E5E2DC"}`, borderRadius: 20, fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>
                        {reminders[med] ? `🔔 ${reminders[med]}` : "🔔 Set reminder"}
                      </button>
                      {reminders[med] && (
                        <button onClick={() => { const r = getReminders(); delete r[med]; localStorage.setItem("cc_reminders", JSON.stringify(r)); setReminders({ ...r }); }}
                          style={{ padding: "9px 12px", background: "transparent", color: "#DC2626", border: "none", fontSize: 14, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif" }}>Remove</button>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {allTaken && (
              <div style={{ padding: "22px", background: "#F0FDF4", borderRadius: 16, border: "2px solid #BBF7D0", color: "#166534", fontWeight: 700, fontSize: 19, textAlign: "center" }}>
                🎉 All medications taken today!
              </div>
            )}
          </>
        )}

        {/* CARE PLAN TAB */}
        {tab === "plan" && (
          <>
            {!carePlan ? (
              <div style={{ background: "#fff", borderRadius: 14, padding: "32px", textAlign: "center", color: "#6B6860", fontSize: 16, border: "1.5px solid #E5E2DC", lineHeight: 1.6 }}>
                Your care plan will appear here once your doctor creates one.
              </div>
            ) : (
              <>
                {/* Task checklist from follow-up */}
                {carePlan.followup?.length > 0 && (
                  <TaskChecklist items={carePlan.followup} />
                )}

                {/* Warning signs — compact, not overwhelming */}
                <div style={{ background: "#FFF5F5", borderRadius: 16, padding: "18px 20px", border: "2px solid #FECACA" }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#DC2626", marginBottom: 12 }}>🚨 Call 911 or your doctor if you have:</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {carePlan.warning_signs.slice(0, 4).map((w, i) => (
                      <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                        <span style={{ color: "#DC2626", fontWeight: 800, flexShrink: 0, fontSize: 16 }}>!</span>
                        <span style={{ fontSize: 16, color: "#1A1A1A", lineHeight: 1.6 }}>{w}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Eating & Diet — simple bullets, no wall of text */}
                {carePlan.dietary_guidelines?.length > 0 && (
                  <div style={{ background: "#F0FDF4", borderRadius: 16, padding: "18px 20px", border: "1.5px solid #BBF7D0" }}>
                    <div style={{ fontSize: 15, fontWeight: 800, color: "#166534", marginBottom: 12 }}>🥗 Eating Tips From Your Doctor</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {carePlan.dietary_guidelines.slice(0, 5).map((g, i) => (
                        <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                          <span style={{ color: "#166534", fontWeight: 800, flexShrink: 0, marginTop: 2 }}>•</span>
                          <span style={{ fontSize: 16, color: "#1A1A1A", lineHeight: 1.6 }}>{g}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─── Task Checklist component ───────────────────────────────────────────────

const BUCKET_ORDER = ["TODAY", "WITHIN 3 DAYS", "THIS WEEK", "THIS MONTH", "ONGOING"];
const BUCKET_COLORS: Record<string, { bg: string; border: string; label: string; dot: string }> = {
  "TODAY":         { bg: "#FFF1F2", border: "#FECDD3", label: "#BE123C", dot: "#BE123C" },
  "WITHIN 3 DAYS": { bg: "#FFFBEB", border: "#FDE68A", label: "#B45309", dot: "#D97706" },
  "THIS WEEK":     { bg: "#EFF6FF", border: "#BFDBFE", label: "#1D4ED8", dot: "#3B82F6" },
  "THIS MONTH":    { bg: "#F0FDF4", border: "#BBF7D0", label: "#166534", dot: "#22C55E" },
  "ONGOING":       { bg: "#F5F3FF", border: "#DDD6FE", label: "#6D28D9", dot: "#8B5CF6" },
};

function parseTaskBucket(item: string): { bucket: string; text: string } {
  const match = item.match(/^\[([^\]]+)\]\s*/);
  if (match) {
    const key = match[1].toUpperCase().trim();
    const canonical = BUCKET_ORDER.find((b) => key.includes(b.replace(" ", "")) || b.includes(key)) ?? "THIS WEEK";
    return { bucket: canonical, text: item.replace(match[0], "").trim() };
  }
  return { bucket: "THIS WEEK", text: item.trim() };
}

function TaskChecklist({ items }: { items: string[] }) {
  const [done, setDone] = React.useState<Record<number, boolean>>({});

  const grouped: Record<string, Array<{ text: string; idx: number }>> = {};
  items.forEach((item, idx) => {
    const { bucket, text } = parseTaskBucket(item);
    if (!grouped[bucket]) grouped[bucket] = [];
    grouped[bucket].push({ text, idx });
  });

  const totalDone = Object.values(done).filter(Boolean).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Progress bar */}
      <div style={{ background: "#fff", borderRadius: 14, padding: "16px 18px", border: "1.5px solid #E5E2DC" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#1A1A1A" }}>Doctor&apos;s To-Do List</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: totalDone === items.length && items.length > 0 ? "#166534" : "#D97706" }}>
            {totalDone}/{items.length} done
          </div>
        </div>
        <div style={{ height: 6, background: "#E5E7EB", borderRadius: 3, overflow: "hidden" }}>
          <div style={{ height: "100%", background: "#1A4A42", borderRadius: 3, width: `${items.length ? (totalDone / items.length) * 100 : 0}%`, transition: "width 0.4s ease" }} />
        </div>
      </div>

      {BUCKET_ORDER.filter((b) => grouped[b]?.length).map((bucket) => {
        const colors = BUCKET_COLORS[bucket];
        return (
          <div key={bucket} style={{ background: colors.bg, borderRadius: 16, border: `1.5px solid ${colors.border}`, overflow: "hidden" }}>
            <div style={{ padding: "12px 18px 8px", display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: colors.dot, flexShrink: 0 }} />
              <span style={{ fontSize: 12, fontWeight: 800, color: colors.label, textTransform: "uppercase", letterSpacing: "0.08em" }}>{bucket}</span>
            </div>
            <div style={{ padding: "0 18px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
              {grouped[bucket].map(({ text, idx }) => (
                <button
                  key={idx}
                  onClick={() => setDone((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                  style={{ display: "flex", alignItems: "flex-start", gap: 14, background: "transparent", border: "none", padding: 0, cursor: "pointer", textAlign: "left", width: "100%", fontFamily: "'Instrument Sans', sans-serif" }}
                >
                  <div style={{ width: 26, height: 26, borderRadius: 8, border: `2px solid ${done[idx] ? "#1A4A42" : colors.dot}`, background: done[idx] ? "#1A4A42" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>
                    {done[idx] && <span style={{ color: "#fff", fontSize: 14, fontWeight: 800 }}>✓</span>}
                  </div>
                  <span style={{ fontSize: 16, color: done[idx] ? "#9CA3AF" : "#1A1A1A", textDecoration: done[idx] ? "line-through" : "none", lineHeight: 1.6, flex: 1 }}>{text}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
