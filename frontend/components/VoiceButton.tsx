"use client";

import { useState } from "react";
import { speak } from "@/lib/api";

interface Props {
  text: string;
}

type State = "idle" | "loading" | "playing" | "error";

export default function VoiceButton({ text }: Props) {
  const [state, setState] = useState<State>("idle");
  const [audioObj, setAudioObj] = useState<HTMLAudioElement | null>(null);

  async function handleClick() {
    if (state === "playing") {
      audioObj?.pause();
      setState("idle");
      return;
    }
    if (state === "loading") return;

    setState("loading");
    try {
      const blob = await speak(text);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => {
        setState("idle");
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setState("error");
        URL.revokeObjectURL(url);
      };
      setAudioObj(audio);
      await audio.play();
      setState("playing");
    } catch {
      setState("error");
      setTimeout(() => setState("idle"), 3000);
    }
  }

  const config = {
    idle: {
      label: "Read aloud",
      bg: "var(--teal-light)",
      color: "var(--teal)",
      border: "#1D9E75",
      icon: <SpeakerIcon />,
    },
    loading: {
      label: "Loading audio...",
      bg: "#F3F4F6",
      color: "#6B6860",
      border: "#D1D5DB",
      icon: <SpinnerIcon />,
    },
    playing: {
      label: "Stop",
      bg: "var(--teal)",
      color: "#fff",
      border: "var(--teal)",
      icon: <StopIcon />,
    },
    error: {
      label: "Voice unavailable",
      bg: "#FEE2E2",
      color: "#B91C1C",
      border: "#FECACA",
      icon: <span style={{ fontSize: 14 }}>!</span>,
    },
  }[state];

  return (
    <button
      onClick={handleClick}
      disabled={state === "loading" || state === "error"}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        padding: "7px 14px",
        background: config.bg,
        color: config.color,
        border: `1.5px solid ${config.border}`,
        borderRadius: 20,
        fontSize: 13,
        fontWeight: 600,
        fontFamily: "'Instrument Sans', sans-serif",
        cursor: state === "loading" || state === "error" ? "not-allowed" : "pointer",
        transition: "all 0.2s",
      }}
    >
      {config.icon}
      {config.label}
    </button>
  );
}

function SpeakerIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <rect x="4" y="4" width="16" height="16" rx="2" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 18 18"
      fill="none"
      style={{ animation: "spin 0.8s linear infinite" }}
    >
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <circle cx="9" cy="9" r="7" stroke="currentColor" strokeWidth="2.5" opacity="0.3" />
      <path d="M9 2a7 7 0 0 1 7 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
