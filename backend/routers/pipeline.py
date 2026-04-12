import asyncio
import json
import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse

from db.mongo import pipeline_runs_col, care_plans_col, patients_col
from agents.orchestrator import orchestrate
from agents.clinical import run_clinical_agent, run_content_clinical_reasoning
from agents.content import run_content_agent
from agents.safety import run_safety_agent

# Tasks that benefit from Gemini search grounding when API key is available
_GEMINI_TASKS = {"medication_review", "activity_restrictions"}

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

def _parse_patient_from_input(input_text: str) -> dict:
    """Extract structured patient info from input_text lines."""
    info = {}
    for line in input_text.splitlines():
        if line.startswith("Patient:"):
            info["name"] = line.split(":", 1)[1].strip()
        elif line.startswith("Age:"):
            try:
                info["age"] = int(line.split(":", 1)[1].strip())
            except ValueError:
                pass
        elif line.startswith("Diagnoses:"):
            info["diagnoses"] = [d.strip() for d in line.split(":", 1)[1].split(",")]
        elif line.startswith("Medications:"):
            info["medications"] = [m.strip() for m in line.split(":", 1)[1].split(",")]
    return info


async def _run_pipeline(run_id: str, patient_id: str, input_text: str, roster: str):
    """Full async pipeline. Runs in background task."""
    try:
        db_context = await _get_patient(patient_id)
        parsed = _parse_patient_from_input(input_text)
        # Merge: input form data takes priority over DB demo patient
        patient_context = {**db_context, **parsed}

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

        # Run clinical agents:
        # - medication_review: Groq Pharmacist + Gemini Evidence run IN PARALLEL → merged output
        # - activity_restrictions: Gemini if available, Groq fallback
        # - other clinical tasks: Groq Pharmacist
        async def run_single_clinical(task):
            google_key = os.getenv("GOOGLE_API_KEY")

            if task["name"] == "medication_review" and google_key:
                # Dual clinical review: Pharmacist (Groq) + Evidence (Gemini) run in parallel
                try:
                    from agents.gemini_clinical import run_gemini_clinical_agent
                    pharmacist_result, gemini_result = await asyncio.gather(
                        run_clinical_agent(task, patient_context),
                        run_gemini_clinical_agent(task, patient_context),
                        return_exceptions=True,
                    )

                    pharmacist_out = pharmacist_result.get("output", "") if not isinstance(pharmacist_result, Exception) else ""
                    gemini_out = gemini_result.get("output", "") if not isinstance(gemini_result, Exception) else ""

                    merged_output = ""
                    if pharmacist_out:
                        merged_output += pharmacist_out
                    if gemini_out:
                        merged_output += ("\n\n" if merged_output else "") + gemini_out

                    # If both LLMs failed, generate a basic medication list from patient data
                    if not merged_output:
                        meds = patient_context.get("medications", [])
                        diagnoses = patient_context.get("diagnoses", [])
                        age = patient_context.get("age", "")
                        if meds:
                            merged_output = "\n".join([f"Continue {m} as prescribed — discuss any side effects with your physician" for m in meds])
                            merged_output += "\nNote: Full pharmacist review pending — physician should verify dosing and interactions at follow-up"
                        else:
                            merged_output = "No current medications listed. Confirm medication list with primary care physician at discharge."
                        print(f"[pipeline] Both clinical agents failed for medication_review — using patient data fallback")

                    merged_sources = []
                    if not isinstance(gemini_result, Exception):
                        merged_sources = gemini_result.get("sources", [])

                    pharm_ok = not isinstance(pharmacist_result, Exception)
                    merged = {
                        "output": merged_output,
                        "requires_approval": True,
                        "approval_reason": "Medication plan requires physician sign-off before implementation.",
                        "sources": merged_sources,
                        "ddi_findings": pharmacist_result.get("ddi_findings", []) if pharm_ok else [],
                        "beers_flags": pharmacist_result.get("beers_flags", []) if pharm_ok else [],
                        "monitoring_plan": pharmacist_result.get("monitoring_plan", []) if pharm_ok else [],
                        "deprescribing": pharmacist_result.get("deprescribing", []) if pharm_ok else [],
                        "polypharmacy_risk": pharmacist_result.get("polypharmacy_risk", "") if pharm_ok else "",
                        "guidelines_applied": gemini_result.get("guidelines_applied", []) if not isinstance(gemini_result, Exception) else [],
                    }
                    return {"task": task, "result": merged, "agent_type": "clinical_dual"}
                except Exception as e:
                    print(f"[pipeline] Dual review failed for medication_review: {e} — falling back to Groq only")
                    # Hard fallback: Groq pharmacist alone
                    try:
                        result = await run_clinical_agent(task, patient_context)
                        return {"task": task, "result": result, "agent_type": "clinical"}
                    except Exception as e2:
                        print(f"[pipeline] Groq pharmacist also failed: {e2}")
                        meds = patient_context.get("medications", [])
                        fallback_output = "\n".join([f"Continue {m} as prescribed" for m in meds]) if meds else "Confirm medication list with physician."
                        return {"task": task, "result": {"output": fallback_output, "requires_approval": True, "approval_reason": "Confirm medications with physician."}, "agent_type": "clinical"}

            elif task["name"] in _GEMINI_TASKS and google_key:
                try:
                    from agents.gemini_clinical import run_gemini_clinical_agent
                    result = await run_gemini_clinical_agent(task, patient_context)
                    return {"task": task, "result": result, "agent_type": "clinical_gemini"}
                except Exception as e:
                    print(f"[pipeline] Gemini failed for {task['name']}, falling back to hospitalist: {e}")

            # For medication tasks: use pharmacist agent; for others: use hospitalist prompt
            try:
                if "medication" in task.get("name", "").lower():
                    result = await run_clinical_agent(task, patient_context)
                else:
                    result = await run_content_clinical_reasoning(task, patient_context)
                return {"task": task, "result": result, "agent_type": "clinical"}
            except Exception as e:
                print(f"[pipeline] Clinical task {task['name']} failed: {e}")
                return {"task": task, "result": {"output": _fallback_for_task(task["name"], patient_context)}, "agent_type": "clinical"}

        # Two-stage content pipeline:
        # Stage 1 — Groq hospitalist generates actual clinical content specific to the task
        # Stage 2 — Haiku translates clinical content into patient-friendly language
        async def run_single_content(task):
            # Stage 1: specialized clinical reasoning (hospitalist prompt, not pharmacist)
            try:
                clinical_draft = await run_content_clinical_reasoning(task, patient_context)
                _raw = clinical_draft.get("output", "")
                # Guard: Groq sometimes returns nested dict instead of string
                clinical_text = _raw if isinstance(_raw, str) else (str(_raw) if _raw else task["description"])
            except Exception as e:
                print(f"[pipeline] content clinical stage failed for {task['name']}: {e}")
                clinical_text = task["description"]
            # Stage 2: patient-friendly translation (Haiku)
            try:
                result = await run_content_agent(task, clinical_text, patient_context)
                return {"task": task, "result": result, "agent_type": "content"}
            except Exception as e:
                print(f"[pipeline] Haiku translation failed for {task['name']}: {e} — using clinical text directly")
                # Use clinical text directly if Haiku fails
                return {"task": task, "result": {"patient_friendly_text": clinical_text}, "agent_type": "content"}

        clinical_coros = [run_single_clinical(t) for t in clinical_tasks]
        content_coros = [run_single_content(t) for t in content_tasks]

        results = await asyncio.gather(*clinical_coros, *content_coros, return_exceptions=True)

        requires_approval_item = None

        all_sources: list[dict] = []  # Gemini grounding citations across all tasks

        for item in results:
            if isinstance(item, Exception):
                continue

            task = item["task"]
            result = item["result"]
            agent_type = item["agent_type"]

            _raw_out = result.get("output") or result.get("patient_friendly_text") or ""
            output_text = _raw_out if isinstance(_raw_out, str) else str(_raw_out) if _raw_out else ""
            needs_approval = result.get("requires_approval", task.get("requires_approval", False))

            # Collect Gemini grounding sources
            for src in result.get("sources", []):
                if src.get("url") and src not in all_sources:
                    all_sources.append(src)

            all_agent_outputs.append({
                "task_name": task["name"],
                "agent_type": agent_type,
                "output": output_text,
                "requires_approval": needs_approval,
                "result": result,  # preserve structured fields (ddi_findings, monitoring_plan, etc.)
            })

            status = "flagged" if needs_approval else "done"
            agent_label = task["assigned_agent"]
            if agent_type == "clinical_dual":
                agent_label = "clinical"  # maps to existing roster color; label set in output
            await broadcast_event(patient_id, {
                "type": "agent_update",
                "data": {
                    "agent": agent_label,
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
                # conflict is now an object {category, description, severity, resolution}
                if isinstance(conflict, dict):
                    desc = f"[{conflict.get('severity', '')}] {conflict.get('description', '')} → {conflict.get('resolution', '')}"
                else:
                    desc = str(conflict)
                await broadcast_event(patient_id, {
                    "type": "conflict",
                    "data": {"description": desc}
                })

        resolution_text = safety_result.get("resolution", "No conflicts detected.")
        unresolved = safety_result.get("unresolved_flags", [])
        if unresolved:
            resolution_text += " | Requires physician judgment: " + "; ".join(unresolved)
        await broadcast_event(patient_id, {
            "type": "conflict_resolved",
            "data": {"resolution": resolution_text}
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
        care_plan = _build_care_plan(all_agent_outputs, patient_context, approved_output, all_sources)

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


def _build_care_plan(agent_outputs: list[dict], patient_context: dict, approved_medication_output: Optional[str], sources: Optional[list] = None) -> dict:
    """Assemble structured care plan from agent outputs."""
    def _get_output(name: str) -> str:
        for item in agent_outputs:
            if item["task_name"] == name:
                return item.get("output", "")
        return ""

    _raw_med = approved_medication_output or _get_output("medication_review")
    # If the dual-review placeholder leaked through, generate from patient meds instead
    med_text = _raw_med if _raw_med and _raw_med != "See pharmacist and evidence agent outputs." else _fallback_for_task("medication_review", patient_context)
    diet_text = _get_output("dietary_guidelines") or _fallback_for_task("dietary_guidelines", patient_context)
    activity_text = _get_output("activity_restrictions") or _fallback_for_task("activity_restrictions", patient_context)
    followup_text = _get_output("followup_scheduling") or _fallback_for_task("followup_scheduling", patient_context)
    home_text = _get_output("home_care_instructions") or _fallback_for_task("home_care_instructions", patient_context)

    name = patient_context.get("name", "the patient")
    age = patient_context.get("age", "")
    diagnoses = patient_context.get("diagnoses", [])

    # Extract structured fields from pharmacist agent outputs
    pharmacist_output = next((o for o in agent_outputs if o.get("agent_type") in ("clinical", "clinical_dual")), {})
    pharm_result_raw = pharmacist_output.get("result", {}) if pharmacist_output else {}

    ddi_findings = pharm_result_raw.get("ddi_findings", [])
    beers_flags = pharm_result_raw.get("beers_flags", [])
    monitoring = pharm_result_raw.get("monitoring_plan", [])
    deprescribing = pharm_result_raw.get("deprescribing", [])
    polypharmacy_risk = pharm_result_raw.get("polypharmacy_risk", "")

    # Build ongoing care flags
    care_flags = [
        f"Lives alone — caregiver coordination and frequent check-ins required" if patient_context.get("lives_alone") else "",
        "Follow-up labs required per physician order",
        "Telehealth check-in recommended at 24-48 hours post-discharge",
    ]
    if polypharmacy_risk == "high":
        care_flags.append("HIGH polypharmacy burden — formal deprescribing review required before next clinic visit")
    if beers_flags:
        care_flags.append(f"Beers Criteria flags: {'; '.join(beers_flags)}")

    # Fall risk — extract from home_care_instructions output if present
    fall_risk = None
    if home_text:
        home_lower = home_text.lower()
        if any(w in home_lower for w in ["fall", "morse", "hendrich", "gait", "balance"]):
            level = "HIGH" if any(w in home_lower for w in ["high risk", "high fall", "significant"]) else "MODERATE"
            fall_risk = {
                "level": level,
                "interventions": _text_to_list(home_text)[:6],
            }

    # Warning signs — pull from care plan text + append condition-specific
    diagnoses_lower = " ".join(diagnoses).lower() if diagnoses else ""
    warning_signs = [
        "Fever above 101.5°F (38.6°C) or chills",
        "Sudden confusion, increased agitation, or new behavioral changes",
        "Difficulty breathing, chest pain, or heart racing",
        "Signs of infection at any wound site: redness, warmth, discharge, swelling",
        "Inability to keep medications down (vomiting) for more than 12 hours",
    ]
    if "diabetes" in diagnoses_lower or "metformin" in " ".join(patient_context.get("medications", [])).lower():
        warning_signs.append("Blood sugar below 70 mg/dL (shaking, sweating, confusion) or above 300 mg/dL — call provider immediately")
    if "dementia" in diagnoses_lower:
        warning_signs.append("Sudden worsening of confusion, new falls, or inability to recognize caregivers — seek emergency evaluation")
    if "arthritis" in diagnoses_lower:
        warning_signs.append("Sudden severe joint pain, swelling, or inability to bear weight — may indicate joint emergency")

    return {
        "clinical_summary": (
            f"Patient {name}" + (f", {age} years old" if age else "") +
            (f", with {', '.join(diagnoses)}" if diagnoses else "") +
            ". Care plan generated by ContinuumCare multi-agent AI pipeline (Pharmacist + Evidence + Safety review)."
        ),
        "patient_instructions": home_text,
        "medications": _text_to_list(med_text),
        "dietary_guidelines": _text_to_list(diet_text),
        "activity_restrictions": _text_to_list(activity_text),
        "followup": _text_to_list(followup_text),
        "warning_signs": warning_signs,
        "ongoing_care_flags": [f for f in care_flags if f],
        # Enhanced clinical sections
        "deprescribing": deprescribing or [],
        "monitoring_plan": monitoring or [],
        "ddi_alerts": [
            {"drugs": d.get("drugs", ""), "severity": d.get("severity", ""), "action": d.get("action", "")}
            for d in ddi_findings if d.get("severity") in ("CONTRAINDICATED", "MAJOR")
        ],
        "caregiver_instructions": _text_to_list(home_text)[:5] if patient_context.get("lives_alone") else [],
        "sources": sources or [],
    }


def _fallback_for_task(task_name: str, patient_context: dict) -> str:
    """Generate basic fallback content from patient data when all LLMs fail."""
    diagnoses = patient_context.get("diagnoses", [])
    age = patient_context.get("age", "")
    diagnoses_lower = " ".join(diagnoses).lower()

    if task_name == "activity_restrictions":
        lines = []
        if "dementia" in diagnoses_lower or "alzheimer" in diagnoses_lower:
            lines += [
                "Short supervised walks 10-15 minutes, 2-3 times daily on flat, familiar ground",
                "Gentle chair yoga or seated stretching exercises for 10 minutes each morning",
                "Memory-stimulating activities: puzzles, music therapy, photo album review, simple crafts",
                "Avoid unsupervised outdoor activities — fall and wandering risk is high",
                "Social engagement daily: conversation, group activities, or video calls with family",
                "Stop and rest immediately if dizzy, confused, or short of breath",
            ]
        if "arthritis" in diagnoses_lower or "osteoporosis" in diagnoses_lower:
            lines += [
                "Low-impact exercise only: water therapy, seated cycling, or gentle walking on flat ground",
                "Avoid high-impact activities: running, jumping, heavy lifting, or stairs without railing",
                "Range-of-motion exercises for affected joints twice daily — stop if pain exceeds 4/10",
                "Use assistive devices (walker, cane) at all times — do not walk unassisted outside",
            ]
        if "diabetes" in diagnoses_lower:
            lines += [
                "Walk 20-30 minutes after meals to help control blood sugar",
                "Check blood sugar before and after exercise — hold exercise if <100 or >300 mg/dL",
            ]
        if "chf" in diagnoses_lower or "heart failure" in diagnoses_lower or "cardiac" in diagnoses_lower:
            lines += [
                "Limit activity to light walking only — no exertion above mild breathlessness",
                "Stop all activity immediately if chest pain, dizziness, or shortness of breath occurs",
                "Weigh yourself every morning — call doctor if you gain more than 2 lbs overnight",
            ]
        if not lines:
            lines = [
                "Light activity as tolerated — short walks on flat ground, starting with 5-10 minutes",
                "Avoid strenuous exertion until cleared by your physician",
                "Rest when tired — do not push through pain or significant shortness of breath",
                "Gradually increase activity level week by week based on how you feel",
            ]
        if int(age) >= 65 if str(age).isdigit() else False:
            lines.append("All exercise should be supervised by a caregiver — fall risk is elevated")
        return "\n".join(lines)

    elif task_name == "home_care_instructions":
        lines = [
            "Take all medications exactly as prescribed — use a weekly pill organizer to avoid missed doses",
            "Keep a list of all your medications, doses, and times — bring it to every doctor visit",
            "Do not stop any medication without calling your doctor first",
        ]
        if patient_context.get("lives_alone"):
            lines += [
                "Set up a daily check-in call with a family member or friend",
                "Keep your phone charged and within reach at all times",
                "Program your doctor's number and emergency contacts into speed dial",
            ]
        if "dementia" in diagnoses_lower or "alzheimer" in diagnoses_lower:
            lines += [
                "Caregiver should confirm medication is taken — do not rely on patient self-reporting",
                "Keep the home environment consistent — avoid rearranging furniture",
                "Use a medical ID bracelet listing diagnoses and emergency contacts",
                "Install door alarms to prevent nighttime wandering",
            ]
        lines += [
            "Call your doctor immediately if: fever above 101°F, sudden confusion, difficulty breathing, chest pain",
            "Go to the ER or call 911 if: unresponsive, severe chest pain, signs of stroke (face drooping, arm weakness, speech difficulty)",
        ]
        return "\n".join(lines)

    elif task_name == "dietary_guidelines":
        lines = []
        if "diabetes" in diagnoses_lower:
            lines += [
                "Limit carbohydrates to 45-60g per meal — choose whole grains, vegetables, legumes",
                "Avoid sugary drinks, white bread, white rice, and sweets",
                "Eat at consistent times each day to help control blood sugar",
            ]
        if "chf" in diagnoses_lower or "heart failure" in diagnoses_lower or "hypertension" in diagnoses_lower:
            lines += [
                "Limit sodium to less than 2,000 mg per day — avoid adding salt, canned soups, deli meats",
                "Limit fluids to 1.5-2 liters per day if your doctor has recommended fluid restriction",
            ]
        if "ckd" in diagnoses_lower or "kidney" in diagnoses_lower:
            lines += [
                "Limit potassium — avoid bananas, oranges, potatoes, tomatoes unless told otherwise",
                "Limit phosphorus — avoid dairy in large amounts, dark colas, processed foods",
            ]
        if not lines:
            lines = [
                "Eat a balanced diet with fruits, vegetables, lean protein, and whole grains",
                "Avoid processed foods high in salt, sugar, and saturated fat",
                "Stay hydrated — drink 6-8 cups of water daily unless your doctor restricts fluids",
            ]
        return "\n".join(lines)

    elif task_name == "followup_scheduling":
        lines = [
            "[TODAY] Your caregiver should call your primary care doctor today to schedule a follow-up within 3-5 days",
            "[WITHIN 3 DAYS] Call your doctor's office to confirm all prescriptions are filled and correct",
            "[THIS WEEK] Get any lab work ordered at discharge — ask your doctor's office where to go",
            "[THIS MONTH] Return to your primary care doctor for a full medication review — bring your complete medication list",
            "[ONGOING] Attend all scheduled specialist appointments — do not cancel without rescheduling immediately",
        ]
        return "\n".join(lines)

    elif task_name == "medication_review":
        meds = patient_context.get("medications", [])
        if meds:
            return "\n".join([f"Continue {m} as prescribed — confirm dose and timing with your physician" for m in meds])
        return "Confirm your complete medication list with your physician at discharge."

    return task_name.replace("_", " ").title() + ": Follow your doctor's specific instructions for this area."


def _text_to_list(text) -> list[str]:
    """Convert a block of text into a list of bullet points."""
    import re
    if not text:
        return []
    # Guard: if a dict slipped through, extract its string values
    if isinstance(text, dict):
        text = " ".join(str(v) for v in text.values() if v)
    if not isinstance(text, str):
        text = str(text)
    lines = [line.strip().lstrip("•-*").strip() for line in text.split("\n") if line.strip()]
    # Filter out section header lines like [PHARMACIST SAFETY REVIEW] or [EVIDENCE-BASED GUIDELINES]
    lines = [l for l in lines if not re.match(r"^\[[A-Z][A-Z\s\-]+\]$", l)]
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
