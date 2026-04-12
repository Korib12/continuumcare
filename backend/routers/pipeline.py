import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse

from db.mongo import pipeline_runs_col, care_plans_col, patients_col
from agents.orchestrator import orchestrate
from agents.clinical import run_clinical_agent
from agents.content import run_content_agent
from agents.safety import run_safety_agent

router = APIRouter()

# ─── In-memory state ───────────────────────────────────────────────────────────

# patient_id → list of async queues (one per SSE connection)
_connections: dict[str, list[asyncio.Queue]] = {}

# run_id → asyncio.Event  (pipeline waits on this for approval)
_approval_events: dict[str, asyncio.Event] = {}

# run_id → approval decision {"action": "approve"|"reject"|"modify", "modified_text": str|None}
_approval_decisions: dict[str, dict] = {}


# ─── Helpers ───────────────────────────────────────────────────────────────────

async def broadcast_event(patient_id: str, event: dict):
    """Push a JSON event to all SSE subscribers for this patient."""
    queues = _connections.get(patient_id, [])
    for q in queues:
        await q.put(event)


async def _get_patient(patient_id: str) -> dict:
    patient = await patients_col.find_one({"patient_id": patient_id}, {"_id": 0})
    if not patient:
        return {"patient_id": patient_id}
    return patient


# ─── Pipeline execution ────────────────────────────────────────────────────────

async def _run_pipeline(run_id: str, patient_id: str, input_text: str, roster: str):
    """Full async pipeline. Runs in background task."""
    try:
        patient_context = await _get_patient(patient_id)

        # 1. Orchestrate → get task list
        tasks = await orchestrate(input_text, patient_context, roster)

        await broadcast_event(patient_id, {
            "type": "routing",
            "data": {"tasks": tasks, "run_id": run_id}
        })

        # 2. Run clinical + content agents concurrently per task
        # Split tasks by agent type
        clinical_tasks = [t for t in tasks if t["assigned_agent"] == "clinical"]
        content_tasks = [t for t in tasks if t["assigned_agent"] == "content"]

        all_agent_outputs = []
        approval_task = None  # The task that needs approval (medication_review)

        # Emit "thinking" for all agents
        for t in tasks:
            await broadcast_event(patient_id, {
                "type": "agent_update",
                "data": {"agent": t["assigned_agent"], "status": "thinking", "output": t["name"]}
            })

        # Run clinical agents
        async def run_single_clinical(task):
            result = await run_clinical_agent(task, patient_context)
            return {"task": task, "result": result, "agent_type": "clinical"}

        # Run content agents (they get a placeholder clinical output initially)
        async def run_single_content(task):
            # Content agents do patient-friendly version of their own task description
            # without needing clinical output — they operate on task description directly
            result = await run_content_agent(task, task["description"], patient_context)
            return {"task": task, "result": result, "agent_type": "content"}

        clinical_coros = [run_single_clinical(t) for t in clinical_tasks]
        content_coros = [run_single_content(t) for t in content_tasks]

        results = await asyncio.gather(*clinical_coros, *content_coros, return_exceptions=True)

        requires_approval_item = None

        for item in results:
            if isinstance(item, Exception):
                continue

            task = item["task"]
            result = item["result"]
            agent_type = item["agent_type"]

            output_text = result.get("output") or result.get("patient_friendly_text") or ""
            needs_approval = result.get("requires_approval", task.get("requires_approval", False))

            all_agent_outputs.append({
                "task_name": task["name"],
                "agent_type": agent_type,
                "output": output_text,
                "requires_approval": needs_approval,
            })

            status = "flagged" if needs_approval else "done"
            await broadcast_event(patient_id, {
                "type": "agent_update",
                "data": {
                    "agent": task["assigned_agent"],
                    "status": status,
                    "output": f"[{task['name']}] {output_text}",
                }
            })

            if needs_approval and task["name"] == "medication_review":
                requires_approval_item = {
                    "task": task,
                    "result": result,
                    "output": output_text,
                }

        # 3. Safety check
        safety_result = await run_safety_agent(all_agent_outputs)

        if safety_result.get("conflicts"):
            for conflict in safety_result["conflicts"]:
                await broadcast_event(patient_id, {
                    "type": "conflict",
                    "data": {"description": conflict}
                })

        await broadcast_event(patient_id, {
            "type": "conflict_resolved",
            "data": {"resolution": safety_result.get("resolution", "No conflicts detected.")}
        })

        # 4. Approval gate — pause if medication_review requires approval
        approved_output = None
        if requires_approval_item:
            rec = requires_approval_item["output"]
            reason = requires_approval_item["result"].get("approval_reason", "Physician review required.")

            event = asyncio.Event()
            _approval_events[run_id] = event

            await broadcast_event(patient_id, {
                "type": "approval_required",
                "data": {
                    "recommendation": rec,
                    "reason": reason,
                    "run_id": run_id,
                }
            })

            # Wait for doctor to approve/reject (no timeout — hackathon demo is live)
            await event.wait()

            decision = _approval_decisions.get(run_id, {"action": "approve"})
            if decision["action"] == "reject":
                try:
                    await pipeline_runs_col.update_one(
                        {"run_id": run_id},
                        {"$set": {"status": "rejected", "decision": decision}}
                    )
                except Exception:
                    pass
                return

            if decision["action"] == "modify" and decision.get("modified_text"):
                approved_output = decision["modified_text"]
            else:
                approved_output = rec

        # 5. Build care plan
        care_plan = _build_care_plan(all_agent_outputs, patient_context, approved_output)

        try:
            await care_plans_col.insert_one({
                "run_id": run_id,
                "patient_id": patient_id,
                "care_plan": care_plan,
                "created_at": datetime.now(timezone.utc).isoformat(),
            })
            await pipeline_runs_col.update_one(
                {"run_id": run_id},
                {"$set": {"status": "completed"}}
            )
        except Exception as e:
            print(f"[pipeline] MongoDB write failed, care plan still broadcast: {e}")

        await broadcast_event(patient_id, {
            "type": "output_ready",
            "data": {"care_plan": care_plan, "run_id": run_id}
        })

    except Exception as e:
        await broadcast_event(patient_id, {
            "type": "agent_update",
            "data": {"agent": "system", "status": "flagged", "output": f"Pipeline error: {str(e)}"}
        })
        await pipeline_runs_col.update_one(
            {"run_id": run_id},
            {"$set": {"status": "error", "error": str(e)}}
        )


def _build_care_plan(agent_outputs: list[dict], patient_context: dict, approved_medication_output: Optional[str]) -> dict:
    """Assemble structured care plan from agent outputs."""
    def _get_output(name: str) -> str:
        for item in agent_outputs:
            if item["task_name"] == name:
                return item.get("output", "")
        return ""

    med_text = approved_medication_output or _get_output("medication_review")
    diet_text = _get_output("dietary_guidelines")
    activity_text = _get_output("activity_restrictions")
    followup_text = _get_output("followup_scheduling")
    home_text = _get_output("home_care_instructions")

    name = patient_context.get("name", "the patient")
    age = patient_context.get("age", "")
    diagnoses = patient_context.get("diagnoses", [])

    return {
        "clinical_summary": (
            f"Patient {name}" + (f", {age} years old" if age else "") +
            (f", with {', '.join(diagnoses)}" if diagnoses else "") +
            ". Care plan generated by ContinuumCare AI pipeline."
        ),
        "patient_instructions": home_text or "Follow all discharge instructions carefully.",
        "medications": _text_to_list(med_text),
        "dietary_guidelines": _text_to_list(diet_text),
        "activity_restrictions": _text_to_list(activity_text),
        "followup": _text_to_list(followup_text),
        "warning_signs": [
            "Fever above 101.5°F (38.6°C)",
            "Increasing pain not controlled by medication",
            "Signs of wound infection: redness, swelling, discharge",
            "Difficulty breathing or chest pain",
            "Blood sugar outside normal range (if diabetic)",
        ],
        "ongoing_care_flags": [
            f"Lives alone — ensure social support system is in place" if patient_context.get("lives_alone") else "",
            "Follow-up labs required per physician order",
            "Telehealth check-in recommended at 72 hours post-discharge",
        ]
    }


def _text_to_list(text: str) -> list[str]:
    """Convert a block of text into a list of bullet points."""
    if not text:
        return []
    lines = [line.strip().lstrip("•-*").strip() for line in text.split("\n") if line.strip()]
    return [l for l in lines if l]


# ─── Request/Response models ───────────────────────────────────────────────────

class PipelineRunRequest(BaseModel):
    patient_id: str
    input_text: str
    roster: str = "medical"


class ApprovalRequest(BaseModel):
    patient_id: str
    run_id: str
    action: str  # "approve" | "reject" | "modify"
    modified_text: Optional[str] = None


# ─── Routes ───────────────────────────────────────────────────────────────────

@router.post("/pipeline/run")
async def start_pipeline(req: PipelineRunRequest):
    run_id = str(uuid.uuid4())

    try:
        await pipeline_runs_col.insert_one({
            "run_id": run_id,
            "patient_id": req.patient_id,
            "input_text": req.input_text,
            "roster": req.roster,
            "status": "running",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    except Exception as e:
        print(f"[pipeline/run] MongoDB unavailable, continuing without persistence: {e}")

    # Fire and forget — pipeline runs in background
    asyncio.create_task(_run_pipeline(run_id, req.patient_id, req.input_text, req.roster))

    return {"run_id": run_id, "status": "started"}


@router.get("/pipeline/stream")
async def stream_pipeline(patient_id: str = Query(...)):
    queue: asyncio.Queue = asyncio.Queue()

    if patient_id not in _connections:
        _connections[patient_id] = []
    _connections[patient_id].append(queue)

    async def event_generator():
        try:
            # Send a heartbeat immediately so the connection is established
            yield {"data": json.dumps({"type": "connected", "data": {"patient_id": patient_id}})}

            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=30)
                    yield {"data": json.dumps(event)}
                except asyncio.TimeoutError:
                    # Heartbeat to keep connection alive
                    yield {"data": json.dumps({"type": "ping", "data": {}})}
        finally:
            # Clean up on disconnect
            if patient_id in _connections:
                try:
                    _connections[patient_id].remove(queue)
                except ValueError:
                    pass

    return EventSourceResponse(event_generator())


@router.post("/pipeline/approve")
async def approve_pipeline(req: ApprovalRequest):
    if req.action not in ("approve", "reject", "modify"):
        raise HTTPException(status_code=400, detail="action must be approve, reject, or modify")

    event = _approval_events.get(req.run_id)
    if not event:
        raise HTTPException(status_code=404, detail="No pending approval for this run_id")

    _approval_decisions[req.run_id] = {
        "action": req.action,
        "modified_text": req.modified_text,
    }

    try:
        await pipeline_runs_col.update_one(
            {"run_id": req.run_id},
            {"$set": {"approval_action": req.action, "approval_time": datetime.now(timezone.utc).isoformat()}}
        )
    except Exception:
        pass

    event.set()  # Resume the paused pipeline

    return {"status": "decision_recorded", "run_id": req.run_id, "action": req.action}
