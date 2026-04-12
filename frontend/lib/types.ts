export interface Patient {
  patient_id: string;
  name: string;
  age: number;
  diagnoses: string[];
  medications: string[];
}

export type AgentStatusValue = "idle" | "thinking" | "done" | "flagged";

export interface AgentStatus {
  id: string;
  name: string;
  role: string;
  color: string;
  status: AgentStatusValue;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  agentId: string;
  agentName: string;
  message: string;
  type: "info" | "conflict" | "conflict_resolved" | "approved" | "error";
}

export interface Task {
  id: string;
  name: string;
  assignedAgent: string;
  assignedAgentColor: string;
  status: "pending" | "running" | "done";
}

export interface ApprovalPayload {
  recommendation: string;
  reason: string;
  run_id: string;
  patient_id: string;
}

export interface CarePlan {
  clinical_summary: string;
  patient_instructions: string;
  medications: string[];
  dietary_guidelines: string[];
  activity_restrictions: string[];
  followup: string[];
  warning_signs: string[];
  ongoing_care_flags: string[];
  // Enhanced clinical sections
  fall_risk?: { level: string; score?: string; interventions: string[] };
  cognitive_status?: { note: string; capacity_determination: string; instructions: string[] };
  deprescribing?: string[];
  pain_assessment?: string[];
  monitoring_plan?: Array<{ medication: string; labs: string[]; frequency: string; threshold: string }>;
  ddi_alerts?: Array<{ drugs: string; severity: string; action: string }>;
  caregiver_instructions?: string[];
  sources?: Array<{ title: string; url: string }>;
}

export interface SensorReading {
  heart_rate: number;
  motion_status: "Moving" | "Still" | "Alert";
  alert_active: boolean;
}

export type PipelinePhase =
  | "input"
  | "routing"
  | "agents"
  | "approval"
  | "careplan"
  | "ongoing";

export interface SSEEvent {
  type:
    | "routing"
    | "agent_update"
    | "conflict"
    | "conflict_resolved"
    | "approval_required"
    | "output_ready"
    | "sensor_alert";
  data: unknown;
}

export interface PipelineRunRequest {
  patient_id: string;
  input_text: string;
  roster: string;
}

export interface ApproveRequest {
  patient_id: string;
  run_id: string;
  action: "approve" | "reject" | "modify";
  modified_text?: string;
}
