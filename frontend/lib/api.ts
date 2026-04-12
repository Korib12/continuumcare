import type {
  PipelineRunRequest,
  ApproveRequest,
  SensorReading,
  CarePlan,
  Task,
  ApprovalPayload,
} from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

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
  const url = `${BASE}/pipeline/stream?patient_id=${encodeURIComponent(patientId)}`;
  const es = new EventSource(url);

  es.onmessage = (event) => {
    let parsed: { type: string; data: unknown };
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }

    switch (parsed.type) {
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
          agent_id: string;
          status: string;
          message: string;
        };
        callbacks.onAgentUpdate?.(d.agent_id, d.status, d.message);
        break;
      }
      case "conflict": {
        const d = parsed.data as { message: string };
        callbacks.onConflict?.(d.message);
        break;
      }
      case "conflict_resolved": {
        const d = parsed.data as { message: string };
        callbacks.onConflictResolved?.(d.message);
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
        const d = parsed.data as { message: string };
        callbacks.onSensorAlert?.(d.message);
        break;
      }
    }
  };

  es.onerror = () => {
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
