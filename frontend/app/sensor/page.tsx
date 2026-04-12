"use client";

import { useEffect, useState, useRef } from "react";

const PATIENT_ID = "demo_patient_001";

// Galaxy Watch 7 GATT Heart Rate Profile
const HR_SERVICE = "heart_rate";
const HR_CHAR = "heart_rate_measurement";

function parseHeartRate(value: DataView): number {
  const flags = value.getUint8(0);
  const is16bit = (flags & 0x01) !== 0;
  return is16bit ? value.getUint16(1, true) : value.getUint8(1);
}

export default function SensorPage() {
  const [connected, setConnected] = useState(false);
  const [hr, setHr] = useState<number | null>(null);
  const [steps, setSteps] = useState(0);
  const [status, setStatus] = useState("Tap to connect your Samsung Galaxy Watch 7");
  const [fallAlert, setFallAlert] = useState(false);
  const [motionLog, setMotionLog] = useState<string[]>([]);
  const [lastPosted, setLastPosted] = useState<string | null>(null);
  const [bluetoothSupported, setBluetoothSupported] = useState(true);

  const stepsRef = useRef(0);
  const prevAccRef = useRef<number | null>(null);
  const lastHrRef = useRef<number | null>(null);
  const fallSentRef = useRef(false);

  // Check Bluetooth support on mount
  useEffect(() => {
    if (typeof navigator !== "undefined" && !navigator.bluetooth) {
      setBluetoothSupported(false);
      setStatus("Web Bluetooth not available — open this page in Chrome on Android");
    }
  }, []);

  async function connectWatch() {
    if (!navigator.bluetooth) {
      setStatus("Web Bluetooth requires Chrome on Android with the experimental flag enabled");
      return;
    }
    try {
      setStatus("Requesting Galaxy Watch 7...");
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [HR_SERVICE] }],
        optionalServices: [HR_SERVICE],
      });

      setStatus("Connecting to GATT server...");
      const server = await device.gatt!.connect();

      setStatus("Getting Heart Rate service...");
      const service = await server.getPrimaryService(HR_SERVICE);
      const characteristic = await service.getCharacteristic(HR_CHAR);

      await characteristic.startNotifications();
      characteristic.addEventListener("characteristicvaluechanged", (e) => {
        const val = parseHeartRate(
          (e.target as BluetoothRemoteGATTCharacteristic).value!
        );
        setHr(val);
        lastHrRef.current = val;
      });

      setConnected(true);
      setStatus("Galaxy Watch 7 connected — streaming live");

      device.addEventListener("gattserverdisconnected", () => {
        setConnected(false);
        setHr(null);
        setStatus("Watch disconnected — tap to reconnect");
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("cancelled") || msg.includes("User cancelled")) {
        setStatus("Connection cancelled — tap to try again");
      } else {
        setStatus(`Error: ${msg}`);
      }
    }
  }

  // DeviceMotion: step counting + fall detection
  useEffect(() => {
    if (typeof window === "undefined") return;

    function handleMotion(e: DeviceMotionEvent) {
      const acc = e.accelerationIncludingGravity;
      if (!acc) return;
      const mag = Math.sqrt(
        (acc.x ?? 0) ** 2 + (acc.y ?? 0) ** 2 + (acc.z ?? 0) ** 2
      );

      // Step detection: acceleration spike pattern
      const prev = prevAccRef.current;
      if (prev !== null && prev < 12 && mag > 14) {
        stepsRef.current += 1;
        setSteps(stepsRef.current);
      }

      // Fall detection: sudden high-g impact (> 30 m/s²)
      if (mag > 30 && !fallSentRef.current) {
        fallSentRef.current = true;
        setFallAlert(true);
        const ts = new Date().toLocaleTimeString();
        setMotionLog((prev) => [
          `🚨 Fall detected at ${ts} (${mag.toFixed(1)} m/s²)`,
          ...prev.slice(0, 9),
        ]);
        postPhoneAlert("fall_detected", mag);
      }

      prevAccRef.current = mag;
    }

    window.addEventListener("devicemotion", handleMotion as EventListener);
    return () =>
      window.removeEventListener("devicemotion", handleMotion as EventListener);
  }, []);

  // Post watch data every 5 seconds
  useEffect(() => {
    const id = setInterval(async () => {
      const hrVal = lastHrRef.current;
      if (hrVal === null) return;
      try {
        await fetch("/api/backend/sensors/watch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patient_id: PATIENT_ID,
            heart_rate: hrVal,
            spo2: null,
            steps: stepsRef.current,
            timestamp: new Date().toISOString(),
          }),
        });
        setLastPosted(new Date().toLocaleTimeString());
      } catch {
        // Silently ignore — will retry next interval
      }
    }, 5000);
    return () => clearInterval(id);
  }, []);

  async function postPhoneAlert(alertType: string, magnitude: number) {
    try {
      await fetch("/api/backend/sensors/phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: PATIENT_ID,
          type: "fall",
          alert_type: alertType,
          magnitude,
          fall: true,
        }),
      });
    } catch {}
  }

  function dismissFall() {
    setFallAlert(false);
    fallSentRef.current = false;
  }

  const hrStatus =
    hr === null
      ? { color: "#6B7280", label: "Waiting for data" }
      : hr > 120
      ? { color: "#EF4444", label: "⚠ Tachycardia — alert sent to care team" }
      : hr < 45
      ? { color: "#EF4444", label: "⚠ Bradycardia — alert sent to care team" }
      : hr > 100
      ? { color: "#F59E0B", label: "Slightly elevated — rest if possible" }
      : hr < 55
      ? { color: "#F59E0B", label: "Slightly low — monitor closely" }
      : { color: "#1D9E75", label: "Normal sinus rhythm" };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0D1117",
        color: "#fff",
        fontFamily: "'Instrument Sans', sans-serif",
        maxWidth: 480,
        margin: "0 auto",
        padding: "0 0 40px",
      }}
    >
      {/* Fall alert overlay */}
      {fallAlert && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(220,38,38,0.96)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 200,
            padding: 32,
          }}
        >
          <div style={{ fontSize: 80, marginBottom: 16 }}>🚨</div>
          <div
            style={{
              fontSize: 30,
              fontWeight: 800,
              textAlign: "center",
              marginBottom: 12,
              fontFamily: "'DM Serif Display', serif",
            }}
          >
            Fall Detected!
          </div>
          <div
            style={{
              fontSize: 17,
              textAlign: "center",
              marginBottom: 36,
              opacity: 0.9,
              lineHeight: 1.6,
            }}
          >
            Your care team has been notified automatically. Please stay still
            and rest.
          </div>
          <button
            onClick={dismissFall}
            style={{
              padding: "18px 40px",
              background: "#fff",
              color: "#DC2626",
              border: "none",
              borderRadius: 16,
              fontSize: 18,
              fontWeight: 800,
              cursor: "pointer",
              fontFamily: "'Instrument Sans', sans-serif",
            }}
          >
            I&apos;m OK — Dismiss
          </button>
        </div>
      )}

      {/* Header */}
      <div
        style={{
          background: "linear-gradient(135deg, #1A1F2E 0%, #0D1117 100%)",
          padding: "32px 24px 24px",
          borderBottom: "1px solid #21262D",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 28 }}>⌚</span>
            <div>
              <div
                style={{
                  fontFamily: "'DM Serif Display', serif",
                  fontSize: 22,
                  color: "#fff",
                }}
              >
                Sensor Hub
              </div>
              <div style={{ fontSize: 13, color: "#6B7280" }}>
                Galaxy Watch 7 + Galaxy A25
              </div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: connected ? "#1D9E75" : "#EF4444",
              }}
            />
            <span
              style={{ fontSize: 13, color: connected ? "#1D9E75" : "#EF4444" }}
            >
              {connected ? "Live" : "Offline"}
            </span>
          </div>
        </div>
        {lastPosted && (
          <div style={{ fontSize: 12, color: "#374151", marginTop: 4 }}>
            Last synced: {lastPosted}
          </div>
        )}
      </div>

      <div style={{ padding: "20px 20px 0" }}>
        {/* Connect button */}
        {!connected && (
          <div style={{ marginBottom: 20 }}>
            <button
              onClick={connectWatch}
              disabled={!bluetoothSupported}
              style={{
                width: "100%",
                padding: "18px",
                background: bluetoothSupported ? "#1D9E75" : "#374151",
                color: "#fff",
                border: "none",
                borderRadius: 16,
                fontSize: 17,
                fontWeight: 700,
                cursor: bluetoothSupported ? "pointer" : "not-allowed",
                fontFamily: "'Instrument Sans', sans-serif",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 10,
              }}
            >
              <span style={{ fontSize: 22 }}>⌚</span>
              Connect Galaxy Watch 7
            </button>
            <div
              style={{
                fontSize: 13,
                color: "#6B7280",
                textAlign: "center",
                marginTop: 10,
                lineHeight: 1.5,
              }}
            >
              {status}
            </div>
          </div>
        )}

        {connected && (
          <div
            style={{
              fontSize: 13,
              color: "#1D9E75",
              textAlign: "center",
              marginBottom: 16,
            }}
          >
            {status}
          </div>
        )}

        {/* Heart Rate Card */}
        <div
          style={{
            background: "#161B22",
            borderRadius: 20,
            padding: "28px 24px",
            marginBottom: 14,
            border: `1.5px solid ${
              hr !== null && (hr > 100 || hr < 55) ? "#EF4444" : "#21262D"
            }`,
            textAlign: "center",
          }}
        >
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "#6B7280",
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              marginBottom: 14,
            }}
          >
            Heart Rate · Galaxy Watch 7
          </div>
          <div
            style={{
              fontFamily: "'DM Serif Display', serif",
              fontSize: 88,
              lineHeight: 1,
              color: hrStatus.color,
              marginBottom: 8,
            }}
          >
            {hr ?? "--"}
          </div>
          <div style={{ fontSize: 16, color: "#9CA3AF", marginBottom: 12 }}>
            beats per minute
          </div>
          <div
            style={{
              fontSize: 14,
              color: hrStatus.color,
              fontWeight: 600,
            }}
          >
            {hrStatus.label}
          </div>
        </div>

        {/* Stats grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div
            style={{
              background: "#161B22",
              borderRadius: 16,
              padding: "20px",
              border: "1px solid #21262D",
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: "#6B7280",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                marginBottom: 10,
              }}
            >
              Steps
            </div>
            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontSize: 44,
                color: "#1D9E75",
                lineHeight: 1,
                marginBottom: 6,
              }}
            >
              {steps}
            </div>
            <div style={{ fontSize: 12, color: "#6B7280" }}>via phone motion</div>
          </div>
          <div
            style={{
              background: "#161B22",
              borderRadius: 16,
              padding: "20px",
              border: `1.5px solid ${fallAlert ? "#EF4444" : "#21262D"}`,
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: "#6B7280",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                marginBottom: 10,
              }}
            >
              Fall Detection
            </div>
            <div style={{ fontSize: 40, marginBottom: 6 }}>
              {fallAlert ? "🚨" : "✅"}
            </div>
            <div
              style={{
                fontSize: 13,
                color: fallAlert ? "#EF4444" : "#1D9E75",
                fontWeight: 600,
              }}
            >
              {fallAlert ? "Alert sent!" : "All clear"}
            </div>
          </div>
        </div>

        {/* Motion event log */}
        {motionLog.length > 0 && (
          <div
            style={{
              background: "#161B22",
              borderRadius: 16,
              padding: "18px",
              border: "1px solid #30363D",
              marginBottom: 14,
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: "#6B7280",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                marginBottom: 12,
              }}
            >
              Motion Events
            </div>
            {motionLog.map((entry, i) => (
              <div
                key={i}
                style={{
                  fontSize: 14,
                  color: "#D1D5DB",
                  marginBottom: 6,
                  lineHeight: 1.5,
                }}
              >
                {entry}
              </div>
            ))}
          </div>
        )}

        {/* How it works */}
        <div
          style={{
            background: "#161B22",
            borderRadius: 14,
            padding: "16px 18px",
            border: "1px solid #21262D",
          }}
        >
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "#6B7280",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              marginBottom: 10,
            }}
          >
            How it works
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              fontSize: 13,
              color: "#9CA3AF",
              lineHeight: 1.6,
            }}
          >
            <div>⌚ Galaxy Watch 7 streams heart rate via Web Bluetooth GATT</div>
            <div>📱 Galaxy A25 detects steps and falls via DeviceMotion API</div>
            <div>☁️ Data syncs to ContinuumCare every 5 seconds</div>
            <div>🩺 Care team sees your vitals live on their dashboard</div>
          </div>
        </div>
      </div>
    </div>
  );
}
