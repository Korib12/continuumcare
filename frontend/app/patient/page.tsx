"use client";

import React, { useEffect, useState, useRef } from "react";
import {
  getLatestSensors, getLatestCarePlan, recordMedCheck,
  getMedChecks, getHealthBrief, subscribeToStream, speak,
} from "@/lib/api";
import type { CarePlan } from "@/lib/types";

const PATIENT_ID = "demo_patient_001";
const TODAY = new Date().toISOString().split("T")[0];
const SOLANA_RPC  = "https://api.devnet.solana.com";
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

async function logMedOnSolana(medication: string, taken: boolean, patientId: string, date: string): Promise<string | null> {
  try {
    const { Connection, Keypair, Transaction, TransactionInstruction, PublicKey, sendAndConfirmTransaction, LAMPORTS_PER_SOL } = await import("@solana/web3.js");
    let keypair: InstanceType<typeof Keypair>;
    const stored = localStorage.getItem("cc_solana_sk");
    if (stored) { keypair = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(stored))); }
    else { keypair = Keypair.generate(); localStorage.setItem("cc_solana_sk", JSON.stringify(Array.from(keypair.secretKey))); }
    const connection = new Connection(SOLANA_RPC, "confirmed");
    const balance = await connection.getBalance(keypair.publicKey);
    if (balance < 0.005 * LAMPORTS_PER_SOL) {
      const sig = await connection.requestAirdrop(keypair.publicKey, LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, "confirmed");
    }
    const memo = JSON.stringify({ app: "continuumcare", patient_id: patientId, medication, taken, date, ts: new Date().toISOString() });
    const instruction = new TransactionInstruction({ keys: [{ pubkey: keypair.publicKey, isSigner: true, isWritable: false }], programId: new PublicKey(MEMO_PROGRAM), data: Buffer.from(memo, "utf-8") });
    const tx = new Transaction().add(instruction);
    return await sendAndConfirmTransaction(connection, tx, [keypair]);
  } catch (e) { console.warn("[Solana] log failed:", e); return null; }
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
function hrColor(hr: number) { return hr > 100 || hr < 50 ? "#DC2626" : "#1D9E75"; }
function hrLabel(hr: number) {
  if (hr > 100) return "A little fast — rest and breathe slowly";
  if (hr < 50)  return "A little slow — contact your care team";
  return "Your heart is beating normally";
}
function renderPatientText(text: string) {
  const lines = text.split("\n").filter((l) => l.trim());
  const nodes: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    nodes.push(<ul key={`ul${nodes.length}`} style={{ listStyle: "none", margin: "10px 0", padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>{bullets.map((b, i) => (<li key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}><span style={{ color: "#1D9E75", fontSize: 20, flexShrink: 0, lineHeight: 1.4 }}>•</span><span style={{ fontSize: 16, color: "#1A1A1A", lineHeight: 1.7 }}>{inline(b)}</span></li>))}</ul>);
    bullets = [];
  };
  for (const line of lines) {
    if (/^[•\-\*]\s/.test(line)) { bullets.push(line.replace(/^[•\-\*]\s/, "")); continue; }
    flush();
    const isSectionHead = /^\*\*(.+)\*\*$/.test(line.trim());
    if (isSectionHead) { nodes.push(<div key={nodes.length} style={{ fontSize: 17, fontWeight: 800, color: "#0A3D35", margin: "14px 0 4px" }}>{line.replace(/\*\*/g, "")}</div>); }
    else { nodes.push(<p key={nodes.length} style={{ fontSize: 16, color: "#1A1A1A", lineHeight: 1.75, margin: "6px 0" }}>{inline(line)}</p>); }
  }
  flush();
  return <div>{nodes}</div>;
}
function inline(t: string): React.ReactNode {
  return t.split(/\*\*(.*?)\*\*/g).map((p, i) => i % 2 === 1 ? <strong key={i}>{p}</strong> : p);
}
function scheduleReminder(med: string, time: string) {
  const r = JSON.parse(localStorage.getItem("cc_reminders") || "{}"); r[med] = time;
  localStorage.setItem("cc_reminders", JSON.stringify(r));
}
function getReminders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(localStorage.getItem("cc_reminders") || "{}"); } catch { return {}; }
}
function calcHealthScore(hr: number | null, spo2: number | null, takenRatio: number): number {
  let score = 70;
  if (hr != null) { if (hr >= 55 && hr <= 95) score += 10; else score -= 10; }
  if (spo2 != null) { if (spo2 >= 95) score += 10; else if (spo2 < 90) score -= 15; }
  score += Math.round(takenRatio * 10);
  return Math.max(0, Math.min(100, score));
}

function ScoreRing({ score }: { score: number }) {
  const r = 52, circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  const color = score >= 75 ? "#1D9E75" : score >= 50 ? "#D97706" : "#DC2626";
  return (
    <svg width={126} height={126} viewBox="0 0 126 126">
      <circle cx={63} cy={63} r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth={10} />
      <circle cx={63} cy={63} r={r} fill="none" stroke={color} strokeWidth={10}
        strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
        transform="rotate(-90 63 63)" style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(0.4,0,0.2,1)", filter: `drop-shadow(0 0 8px ${color}80)` }} />
      <text x={63} y={58} textAnchor="middle" fontSize={26} fontWeight={800} fill="#fff" fontFamily="DM Serif Display, serif">{score}</text>
      <text x={63} y={76} textAnchor="middle" fontSize={12} fill="rgba(255,255,255,0.6)" fontFamily="Instrument Sans, sans-serif">Health Score</text>
    </svg>
  );
}

export default function PatientPage() {
  const [sensors, setSensors]             = useState<{ heart_rate: number | null; spo2: number | null; steps: number | null; motion_status: string; alert_active: boolean } | null>(null);
  const [carePlan, setCarePlan]           = useState<CarePlan | null>(null);
  const [medChecks, setMedChecks]         = useState<Record<string, boolean>>({});
  const [reminders, setReminders]         = useState<Record<string, string>>({});
  const [reminderTarget, setReminderTarget] = useState<string | null>(null);
  const [reminderTime, setReminderTime]   = useState("08:00");
  const [healthBrief, setHealthBrief]     = useState<string | null>(null);
  const [briefLoading, setBriefLoading]   = useState(true);
  const [playingVoice, setPlayingVoice]   = useState(false);
  const [carePlanUpdated, setCarePlanUpdated] = useState(false);
  const [tab, setTab]                     = useState<"home" | "meds" | "plan">("home");
  const [solanaLinks, setSolanaLinks]     = useState<Record<string, string>>({});
  const [solanaPending, setSolanaPending] = useState<Record<string, boolean>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const patientInfo = typeof window !== "undefined" ? getPatientInfo() : null;
  const firstName   = patientInfo?.name?.split(" ")[0] || "there";
  const medNames    = parseMedNames(patientInfo?.medications || "");
  const greeting    = getGreeting(new Date().getHours());
  const takenCount  = medNames.filter((m) => medChecks[m]).length;
  const hr          = sensors?.heart_rate ?? null;
  const healthScore = calcHealthScore(hr, sensors?.spo2 ?? null, medNames.length ? takenCount / medNames.length : 0);
  const scoreLabel  = healthScore >= 80 ? "You're doing great today" : healthScore >= 60 ? "Doing well overall" : "Check in with your care team";
  const scoreColor  = healthScore >= 80 ? "#1D9E75" : healthScore >= 60 ? "#D97706" : "#DC2626";

  useEffect(() => {
    let cancelled = false;
    const poll = async () => { if (cancelled) return; try { const d = await getLatestSensors(PATIENT_ID); if (!cancelled) setSensors(d as typeof sensors); } catch {} };
    poll(); const id = setInterval(poll, 5000); return () => { cancelled = true; clearInterval(id); };
  }, []);

  useEffect(() => {
    getLatestCarePlan(PATIENT_ID).then((r) => { if (r.care_plan) setCarePlan(r.care_plan); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!medNames.length) return;
    getMedChecks(PATIENT_ID, TODAY).then((r) => {
      const map: Record<string, boolean> = {};
      for (const c of r.checks) map[c.medication] = c.taken;
      setMedChecks(map);
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientInfo?.medications]);

  useEffect(() => {
    setReminders(getReminders());
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    const id = setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
      const r = getReminders();
      for (const [med, time] of Object.entries(r)) {
        if (time === hhmm && "Notification" in window && Notification.permission === "granted") {
          new Notification("Medication Reminder", { body: `Time to take: ${med}` });
        }
      }
    }, 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setBriefLoading(true);
    getHealthBrief(PATIENT_ID, firstName).then((r) => setHealthBrief(r.brief)).catch(() => setHealthBrief(null)).finally(() => setBriefLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstName]);

  useEffect(() => {
    const close = subscribeToStream(PATIENT_ID, {
      onOutputReady: () => {
        setCarePlanUpdated(true);
        getLatestCarePlan(PATIENT_ID).then((r) => { if (r.care_plan) setCarePlan(r.care_plan); }).catch(() => {});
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
      const audio = new Audio(url); audioRef.current = audio; audio.play();
      audio.onended = () => { setPlayingVoice(false); URL.revokeObjectURL(url); };
    } catch { setPlayingVoice(false); }
  }
  function stopVoice() { audioRef.current?.pause(); setPlayingVoice(false); }

  async function toggleMed(med: string) {
    const next = !medChecks[med];
    setMedChecks((prev) => ({ ...prev, [med]: next }));
    await recordMedCheck(PATIENT_ID, med, TODAY, next).catch(() => {});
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

  const TABS = [
    { id: "home" as const, label: "My Health",   icon: "bi-heart-pulse" },
    { id: "meds" as const, label: "Medications", icon: "bi-capsule-pill" },
    { id: "plan" as const, label: "Care Plan",   icon: "bi-file-medical" },
  ];

  return (
    <div style={{ minHeight: "100vh", background: "var(--cc-bg)", maxWidth: 480, margin: "0 auto", fontFamily: "'Instrument Sans', sans-serif", paddingBottom: 80 }}>

      {/* ── Reminder Modal ──────────────────────────────────────────────────── */}
      {reminderTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "flex-end", zIndex: 200 }}>
          <div className="animate-slide-up" style={{ background: "#fff", borderRadius: "24px 24px 0 0", padding: "28px 24px 40px", width: "100%" }}>
            <div style={{ width: 40, height: 4, borderRadius: 2, background: "#E5E2DC", margin: "0 auto 24px" }} />
            <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 22, color: "var(--cc-text)", marginBottom: 4 }}>Set Daily Reminder</div>
            <div style={{ fontSize: 15, color: "var(--cc-text-2)", marginBottom: 24, display: "flex", alignItems: "center", gap: 8 }}>
              <i className="bi bi-capsule-pill" style={{ color: "var(--cc-emerald)" }} />{reminderTarget}
            </div>
            <input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} className="cc-input" style={{ fontSize: 32, textAlign: "center", marginBottom: 20, fontFamily: "'DM Serif Display', serif", padding: "16px" }} />
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setReminderTarget(null)} className="btn-cc btn-cc-ghost" style={{ flex: 1, padding: "15px" }}>Cancel</button>
              <button onClick={saveReminder} className="btn-cc btn-cc-primary" style={{ flex: 2, padding: "15px", fontSize: 15 }}>
                <i className="bi bi-bell-fill" /> Save Reminder
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Header Hero ─────────────────────────────────────────────────────── */}
      <div style={{
        background: "linear-gradient(160deg, #061F1A 0%, #0A3D35 60%, #0D5244 100%)",
        padding: "28px 24px 0",
        position: "relative", overflow: "hidden",
      }}>
        {/* Glow */}
        <div style={{ position: "absolute", bottom: -60, right: -60, width: 240, height: 240, borderRadius: "50%", background: "radial-gradient(circle, rgba(29,158,117,0.15) 0%, transparent 70%)", pointerEvents: "none" }} />

        {/* Updated care plan notice */}
        {carePlanUpdated && (
          <div style={{ marginBottom: 16, padding: "8px 14px", background: "rgba(29,158,117,0.2)", border: "1px solid rgba(29,158,117,0.3)", borderRadius: 10, color: "#6EDBB5", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>
            <i className="bi bi-bell-fill" style={{ fontSize: 12 }} />Your doctor just updated your care plan
          </div>
        )}

        {/* Greeting row */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.45)", marginBottom: 4 }}>
              {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </div>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 30, color: "#fff", lineHeight: 1.15 }}>
              {greeting},<br />{firstName}
            </div>
          </div>
          <ScoreRing score={healthScore} />
        </div>

        {/* Score label */}
        <div style={{ marginBottom: 18, display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "5px 14px", borderRadius: 99,
            background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.15)",
            fontSize: 13, fontWeight: 600, color: "#fff",
          }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: scoreColor, display: "inline-block", boxShadow: `0 0 8px ${scoreColor}` }} />
            {scoreLabel}
          </span>
        </div>

        {/* AI Brief */}
        <div style={{ background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.10)", borderRadius: 16, padding: "16px 18px", marginBottom: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.40)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
              <i className="bi bi-stars" style={{ color: "#1D9E75" }} />Your Daily Brief · AI
            </div>
            {healthBrief && (
              <button onClick={playingVoice ? stopVoice : playBrief} style={{ background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 20, padding: "5px 13px", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif", display: "flex", alignItems: "center", gap: 5 }}>
                <i className={`bi ${playingVoice ? "bi-stop-fill" : "bi-volume-up-fill"}`} style={{ fontSize: 12 }} />
                {playingVoice ? "Stop" : "Listen"}
              </button>
            )}
          </div>
          {briefLoading
            ? <div style={{ fontSize: 15, color: "rgba(255,255,255,0.4)", fontStyle: "italic" }}>Preparing your health update...</div>
            : <div style={{ fontSize: 15, color: "rgba(255,255,255,0.88)", lineHeight: 1.7 }}>{healthBrief ?? "Have a great day!"}</div>
          }
        </div>

        {/* Tab bar */}
        <div style={{ display: "flex", gap: 2, background: "rgba(0,0,0,0.2)", padding: 4, borderRadius: "12px 12px 0 0" }}>
          {TABS.map(({ id, label, icon }) => (
            <button key={id} onClick={() => setTab(id)} style={{
              flex: 1, padding: "10px 4px", border: "none", borderRadius: "9px 9px 0 0",
              background: tab === id ? "#fff" : "transparent",
              color: tab === id ? "var(--cc-forest)" : "rgba(255,255,255,0.50)",
              fontSize: 12, fontWeight: tab === id ? 700 : 500,
              cursor: "pointer", fontFamily: "'Instrument Sans', sans-serif",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
              transition: "var(--cc-t)",
            }}>
              <i className={`bi ${icon}`} style={{ fontSize: 13 }} />{label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ─────────────────────────────────────────────────────────── */}
      <div style={{ padding: "20px 16px", display: "flex", flexDirection: "column", gap: 14 }}>

        {/* ── HOME TAB ─────────────────────────────────────────────────────── */}
        {tab === "home" && (
          <>
            {sensors?.alert_active && (
              <div className="animate-fade-in" style={{ padding: "16px 20px", background: "#DC2626", borderRadius: 16, color: "#fff", display: "flex", gap: 12, alignItems: "center", boxShadow: "0 4px 20px rgba(220,38,38,0.35)" }}>
                <i className="bi bi-exclamation-octagon-fill" style={{ fontSize: 28 }} />
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15 }}>Alert Active</div>
                  <div style={{ fontSize: 13, opacity: 0.9, marginTop: 2 }}>Your care team has been notified. Please rest.</div>
                </div>
              </div>
            )}

            {/* Heart Rate card */}
            <div className="cc-card" style={{ padding: "24px", textAlign: "center" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--cc-text-3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12 }}>
                <i className="bi bi-heart-pulse-fill" style={{ color: "var(--cc-coral)", marginRight: 6 }} />Heart Rate
              </div>
              <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 88, lineHeight: 1, color: hr ? hrColor(hr) : "var(--cc-text-3)", marginBottom: 4, letterSpacing: "-0.03em" }}>
                {hr ?? "--"}
              </div>
              <div style={{ fontSize: 20, color: "var(--cc-text-2)", marginBottom: 12, fontWeight: 300 }}>BPM</div>
              {hr != null && (
                <div style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "6px 16px", borderRadius: 99, background: hr > 100 || hr < 50 ? "var(--cc-coral-light)" : "var(--cc-mint)", fontSize: 13, fontWeight: 600, color: hr > 100 || hr < 50 ? "var(--cc-coral)" : "var(--cc-forest)" }}>
                  <i className={`bi ${hr > 100 || hr < 50 ? "bi-exclamation-triangle-fill" : "bi-check-circle-fill"}`} style={{ fontSize: 12 }} />
                  {hrLabel(hr)}
                </div>
              )}
            </div>

            {/* Vitals grid */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              {[
                { label: "Blood Oxygen", value: sensors?.spo2 != null ? `${sensors.spo2}%` : "--", icon: "bi-droplet-fill", alert: sensors?.spo2 != null && sensors.spo2 < 94, sub: sensors?.spo2 != null ? (sensors.spo2 >= 94 ? "Normal" : "Low — rest") : "No signal" },
                { label: "Steps Today", value: sensors?.steps != null ? `${sensors.steps}` : "--", icon: "bi-activity", alert: false, sub: "Activity count" },
              ].map((item) => (
                <div key={item.label} className="cc-card" style={{ padding: "18px", textAlign: "center", border: item.alert ? "1.5px solid rgba(220,38,38,0.3)" : undefined }}>
                  <i className={`bi ${item.icon}`} style={{ fontSize: 20, color: item.alert ? "var(--cc-coral)" : "var(--cc-emerald)", marginBottom: 8, display: "block" }} />
                  <div className="cc-vital-value" style={{ fontSize: 34, marginBottom: 4, ...(item.alert ? { color: "var(--cc-coral)" } : {}) }}>{item.value}</div>
                  <div className="cc-vital-label">{item.label}</div>
                  <div style={{ fontSize: 12, color: item.alert ? "var(--cc-coral)" : "var(--cc-text-3)", marginTop: 4 }}>{item.sub}</div>
                </div>
              ))}
            </div>

            {/* Meds snapshot */}
            {medNames.length > 0 && (
              <div className="cc-card" style={{ padding: "16px 20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "var(--cc-text)", display: "flex", alignItems: "center", gap: 7 }}>
                    <i className="bi bi-capsule-pill" style={{ color: "var(--cc-emerald)" }} />Medications
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 800, color: takenCount === medNames.length ? "var(--cc-emerald)" : "var(--cc-amber)" }}>
                    {takenCount}/{medNames.length}
                  </span>
                </div>
                <div className="cc-progress"><div className="cc-progress-bar" style={{ width: `${medNames.length > 0 ? (takenCount / medNames.length) * 100 : 0}%`, background: takenCount === medNames.length ? "var(--cc-emerald)" : "var(--cc-amber)" }} /></div>
                <div style={{ fontSize: 12, color: "var(--cc-text-2)", marginTop: 8 }}>
                  {takenCount === medNames.length ? "All medications taken today" : `${medNames.length - takenCount} medication${medNames.length - takenCount !== 1 ? "s" : ""} remaining`}
                </div>
              </div>
            )}

            {/* Actions */}
            <a href="/sensor" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", background: "#fff", borderRadius: 16, border: "1px solid var(--cc-border)", textDecoration: "none", boxShadow: "var(--cc-shadow-sm)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--cc-mint)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <i className="bi bi-smartwatch" style={{ fontSize: 22, color: "var(--cc-forest)" }} />
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "var(--cc-text)" }}>Sensor Hub</div>
                  <div style={{ fontSize: 12, color: "var(--cc-text-2)", marginTop: 1 }}>Galaxy Watch 7 + Phone sensors</div>
                </div>
              </div>
              <i className="bi bi-chevron-right" style={{ color: "var(--cc-text-3)" }} />
            </a>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <a href="tel:911" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "14px", background: "var(--cc-coral-light)", borderRadius: 14, border: "1.5px solid rgba(220,38,38,0.2)", color: "var(--cc-coral)", fontWeight: 700, fontSize: 14, textDecoration: "none" }}>
                <i className="bi bi-telephone-fill" />Call 911
              </a>
              <a href="tel:+1" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "14px", background: "var(--cc-mint)", borderRadius: 14, border: "1.5px solid rgba(29,158,117,0.2)", color: "var(--cc-forest)", fontWeight: 700, fontSize: 14, textDecoration: "none" }}>
                <i className="bi bi-person-heart" />My Doctor
              </a>
            </div>
          </>
        )}

        {/* ── MEDICATIONS TAB ──────────────────────────────────────────────── */}
        {tab === "meds" && (
          <>
            <div className="cc-card" style={{ padding: "16px 20px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15, color: "var(--cc-text)" }}>Today&apos;s Medications</div>
                  <div style={{ fontSize: 12, color: "var(--cc-text-2)", marginTop: 2 }}>
                    {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
                  </div>
                </div>
                <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 26, color: takenCount === medNames.length && medNames.length > 0 ? "var(--cc-emerald)" : "var(--cc-amber)" }}>
                  {takenCount}<span style={{ fontSize: 16, color: "var(--cc-text-3)" }}>/{medNames.length}</span>
                </div>
              </div>
              <div className="cc-progress">
                <div className="cc-progress-bar" style={{ width: `${medNames.length > 0 ? (takenCount / medNames.length) * 100 : 0}%`, background: takenCount === medNames.length ? "var(--cc-emerald)" : "var(--cc-amber)" }} />
              </div>
            </div>

            {medNames.length === 0 ? (
              <div className="cc-card" style={{ padding: "32px", textAlign: "center" }}>
                <i className="bi bi-capsule-pill" style={{ fontSize: 40, color: "var(--cc-text-3)", display: "block", marginBottom: 12 }} />
                <div style={{ fontSize: 14, color: "var(--cc-text-2)" }}>No medications yet. Run the pipeline from the doctor dashboard first.</div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {medNames.map((med) => {
                  const taken = medChecks[med] ?? false;
                  const pending = solanaPending[med];
                  const txLink = solanaLinks[med];
                  return (
                    <button key={med} onClick={() => toggleMed(med)} style={{
                      background: "#fff",
                      borderRadius: 16,
                      padding: "16px 18px",
                      border: `1.5px solid ${taken ? "rgba(29,158,117,0.25)" : "var(--cc-border)"}`,
                      display: "flex", alignItems: "center", gap: 14,
                      cursor: "pointer", textAlign: "left", width: "100%",
                      fontFamily: "'Instrument Sans', sans-serif",
                      boxShadow: "var(--cc-shadow-xs)",
                      transition: "var(--cc-t)",
                      background: taken ? "#F0FDF9" : "#fff",
                    } as React.CSSProperties}>
                      <div style={{
                        width: 32, height: 32, borderRadius: 10,
                        background: taken ? "var(--cc-emerald)" : "var(--cc-bg)",
                        border: taken ? "none" : "2px solid #D1D5DB",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0, transition: "var(--cc-t)",
                      }}>
                        {taken
                          ? <i className="bi bi-check-lg" style={{ color: "#fff", fontSize: 15 }} />
                          : <i className="bi bi-capsule-pill" style={{ color: "var(--cc-text-3)", fontSize: 14 }} />
                        }
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, color: taken ? "var(--cc-emerald)" : "var(--cc-text)", textDecoration: taken ? "line-through" : "none" }}>{med}</div>
                        <div style={{ fontSize: 12, color: "var(--cc-text-2)", marginTop: 2 }}>{taken ? "Marked as taken" : "Tap to mark as taken"}</div>
                        {pending && <div style={{ fontSize: 11, color: "var(--cc-amber)", marginTop: 3, display: "flex", alignItems: "center", gap: 4 }}><i className="bi bi-circle-fill" style={{ fontSize: 8, animation: "pulse-dot 1s infinite" }} />Logging to Solana...</div>}
                        {txLink && !pending && <div style={{ fontSize: 11, color: "var(--cc-emerald)", marginTop: 3, display: "flex", alignItems: "center", gap: 4 }}><i className="bi bi-check-circle-fill" style={{ fontSize: 10 }} />Logged on-chain</div>}
                      </div>
                      <button onClick={(e) => { e.stopPropagation(); setReminderTarget(med); setReminderTime(reminders[med] || "08:00"); }} style={{ background: "var(--cc-bg)", border: "none", borderRadius: 8, padding: "7px 9px", cursor: "pointer", color: reminders[med] ? "var(--cc-amber)" : "var(--cc-text-3)", fontSize: 15, flexShrink: 0 }}>
                        <i className="bi bi-bell" />
                      </button>
                    </button>
                  );
                })}
              </div>
            )}

            {medNames.length > 0 && takenCount === medNames.length && (
              <div style={{ padding: "18px", background: "var(--cc-mint)", borderRadius: 16, border: "1.5px solid rgba(29,158,117,0.2)", color: "var(--cc-forest)", fontWeight: 700, fontSize: 15, textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                <i className="bi bi-trophy-fill" style={{ color: "var(--cc-emerald)" }} />
                All medications taken for today!
              </div>
            )}
          </>
        )}

        {/* ── CARE PLAN TAB ─────────────────────────────────────────────────── */}
        {tab === "plan" && (
          <>
            {!carePlan ? (
              <div className="cc-card" style={{ padding: "40px 24px", textAlign: "center" }}>
                <i className="bi bi-file-medical" style={{ fontSize: 40, color: "var(--cc-text-3)", display: "block", marginBottom: 12 }} />
                <div style={{ fontSize: 14, color: "var(--cc-text-2)" }}>No care plan generated yet.</div>
              </div>
            ) : (
              <>
                <div className="cc-card" style={{ padding: "18px 20px" }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--cc-text-3)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                    <i className="bi bi-clipboard2-pulse" style={{ color: "var(--cc-emerald)" }} />Clinical Summary
                  </div>
                  <div style={{ fontSize: 14, color: "var(--cc-text)", lineHeight: 1.7 }}>{carePlan.clinical_summary}</div>
                </div>

                {[
                  { label: "Warning Signs", items: carePlan.warning_signs, icon: "bi-exclamation-triangle-fill", accent: "#DC2626", bg: "var(--cc-coral-light)" },
                  { label: "Activity Restrictions", items: carePlan.activity_restrictions, icon: "bi-person-walking", accent: "#D97706", bg: "var(--cc-amber-light)" },
                  { label: "Dietary Guidelines", items: carePlan.dietary_guidelines, icon: "bi-apple", accent: "#059669", bg: "#F0FDF4" },
                  { label: "Follow-up Appointments", items: carePlan.followup, icon: "bi-calendar-check", accent: "#2563EB", bg: "#EFF6FF" },
                ].filter((s) => s.items?.length > 0).map((section) => (
                  <div key={section.label} style={{ background: "#fff", borderRadius: 16, overflow: "hidden", border: "1px solid var(--cc-border)", boxShadow: "var(--cc-shadow-xs)" }}>
                    <div style={{ padding: "12px 18px", background: section.bg, display: "flex", alignItems: "center", gap: 8 }}>
                      <i className={`bi ${section.icon}`} style={{ color: section.accent, fontSize: 14 }} />
                      <span style={{ fontSize: 12, fontWeight: 800, color: section.accent, textTransform: "uppercase", letterSpacing: "0.08em" }}>{section.label}</span>
                    </div>
                    <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
                      {section.items.map((item, i) => (
                        <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                          <div style={{ width: 6, height: 6, borderRadius: "50%", background: section.accent, flexShrink: 0, marginTop: 7 }} />
                          <span style={{ fontSize: 14, color: "var(--cc-text)", lineHeight: 1.6 }}>{item}</span>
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

      {/* ── Bottom Nav ──────────────────────────────────────────────────────── */}
      <nav className="cc-bottom-nav">
        {TABS.map(({ id, label, icon }) => (
          <button key={id} className={`cc-bottom-nav-item${tab === id ? " active" : ""}`} onClick={() => setTab(id)}>
            <i className={`bi ${tab === id ? icon.replace("bi-", "bi-") : icon}`} />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
