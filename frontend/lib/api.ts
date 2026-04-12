import type {
  PipelineRunRequest,
  ApproveRequest,
  SensorReading,
  CarePlan,
  Task,
  ApprovalPayload,
} from "./types";

const BASE = "/api/backend";
const STREAM_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export async function runPipeline(req: PipelineRunRequest): Promise<void> {
  const res = await fetch(`${BASE}/pipeline/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Pipeline run failed: ${res.status} ${text}`);
  }
}

export interface StreamCallbacks {
  onConnected?: () => void;
  onRouting?: (tasks: Task[]) => void;
  onAgentUpdate?: (agentId: string, status: string, message: string) => void;
  onConflict?: (message: string) => void;
  onConflictResolved?: (message: string) => void;
  onApprovalRequired?: (payload: ApprovalPayload) => void;
  onOutputReady?: (carePlan: CarePlan) => void;
  onSensorAlert?: (message: string) => void;
  onError?: (err: Error) => void;
  onClose?: () => void;
}

export function subscribeToStream(
  patientId: string,
  callbacks: StreamCallbacks
): () => void {
  const url = `${STREAM_BASE}/pipeline/stream?patient_id=${encodeURIComponent(patientId)}`;
  console.log("[subscribeToStream] connecting to", url);
  const es = new EventSource(url);
  console.log("[subscribeToStream] EventSource readyState:", es.readyState);
  es.onopen = () => console.log("[SSE] connection opened");
  es.addEventListener("message", (event) => console.log("[SSE raw]", event.data));

  es.onmessage = (event) => {
    let parsed: { type: string; data: unknown };
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }

    console.log("[SSE event]", parsed.type, parsed.data);

    switch (parsed.type) {
      case "connected": {
        console.log("[SSE] connected — firing onConnected");
        callbacks.onConnected?.();
        break;
      }
      case "routing": {
        const raw = parsed.data as {
          tasks?: Array<{
            id?: string;
            name: string;
            assigned_agent: string;
            agent_color?: string;
          }>;
        };
        const tasks: Task[] = (raw.tasks ?? []).map((t, i) => ({
          id: t.id ?? String(i),
          name: t.name,
          assignedAgent: t.assigned_agent,
          assignedAgentColor: t.agent_color ?? "#1D9E75",
          status: "pending",
        }));
        callbacks.onRouting?.(tasks);
        break;
      }
      case "agent_update": {
        const d = parsed.data as {
          agent: string;
          status: string;
          output: string;
        };
        callbacks.onAgentUpdate?.(d.agent, d.status, d.output ?? "");
        break;
      }
      case "conflict": {
        const d = parsed.data as { description: string };
        callbacks.onConflict?.(d.description);
        break;
      }
      case "conflict_resolved": {
        const d = parsed.data as { resolution: string };
        callbacks.onConflictResolved?.(d.resolution);
        break;
      }
      case "approval_required": {
        const d = parsed.data as ApprovalPayload;
        callbacks.onApprovalRequired?.(d);
        break;
      }
      case "output_ready": {
        const d = parsed.data as { care_plan: CarePlan };
        callbacks.onOutputReady?.(d.care_plan);
        break;
      }
      case "sensor_alert": {
        const d = parsed.data as { alert_type: string; source: string };
        callbacks.onSensorAlert?.(`${d.alert_type} from ${d.source}`);
        break;
      }
    }
  };

  es.onerror = (e) => {
    console.error("[SSE] error", e);
    callbacks.onError?.(new Error("SSE connection error"));
    es.close();
    callbacks.onClose?.();
  };

  return () => es.close();
}

export async function approve(req: ApproveRequest): Promise<void> {
  const res = await fetch(`${BASE}/pipeline/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Approve failed: ${res.status} ${text}`);
  }
}

export async function getLatestSensors(
  patientId: string
): Promise<SensorReading> {
  const res = await fetch(
    `${BASE}/sensors/latest/${encodeURIComponent(patientId)}`
  );
  if (!res.ok) {
    throw new Error(`Sensors fetch failed: ${res.status}`);
  }
  return res.json();
}

export async function getHealthBrief(patientId: string, name: string): Promise<{ brief: string }> {
  const res = await fetch(`${BASE}/health-brief/${encodeURIComponent(patientId)}?name=${encodeURIComponent(name)}`);
  if (!res.ok) throw new Error("Failed to fetch health brief");
  return res.json();
}

export async function getLatestCarePlan(patientId: string): Promise<{ care_plan: import("./types").CarePlan | null; created_at?: string }> {
  const res = await fetch(`${BASE}/care-plan/latest/${encodeURIComponent(patientId)}`);
  if (!res.ok) throw new Error("Failed to fetch care plan");
  return res.json();
}

export async function recordMedCheck(patientId: string, medication: string, date: string, taken: boolean): Promise<void> {
  await fetch(`${BASE}/medication/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ patient_id: patientId, medication, date, taken }),
  });
}

export async function getMedChecks(patientId: string, date: string): Promise<{ checks: Array<{ medication: string; taken: boolean }> }> {
  const res = await fetch(`${BASE}/medication/checks/${encodeURIComponent(patientId)}/${date}`);
  if (!res.ok) throw new Error("Failed to fetch med checks");
  return res.json();
}

export async function speak(text: string): Promise<Blob> {
  const res = await fetch(`${BASE}/voice/speak`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Voice speak failed: ${res.status} ${errText}`);
  }
  return res.blob();
}
