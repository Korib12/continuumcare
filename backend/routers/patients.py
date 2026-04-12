import os
import json
from datetime import datetime, timezone
from typing import List, Optional

import anthropic
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

from db.mongo import patients_col, care_plans_col, sensor_readings_col, db

claude = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

router = APIRouter()

med_checks_col = db["medication_checks"]


class PatientCreate(BaseModel):
    patient_id: str
    name: str
    age: int
    diagnoses: List[str] = []
    medications: List[str] = []
    lives_alone: Optional[bool] = False


class MedCheckRequest(BaseModel):
    patient_id: str
    medication: str
    date: str  # YYYY-MM-DD
    taken: bool


@router.post("/patients")
async def create_patient(patient: PatientCreate):
    existing = await patients_col.find_one({"patient_id": patient.patient_id})
    if existing:
        raise HTTPException(status_code=409, detail="Patient already exists")

    doc = {
        **patient.model_dump(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await patients_col.insert_one(doc)
    return {"status": "created", "patient_id": patient.patient_id}


@router.get("/patients/{patient_id}")
async def get_patient(patient_id: str):
    patient = await patients_col.find_one({"patient_id": patient_id}, {"_id": 0})
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient


@router.get("/care-plan/latest/{patient_id}")
async def get_latest_care_plan(patient_id: str):
    plan = await care_plans_col.find_one(
        {"patient_id": patient_id},
        sort=[("created_at", -1)],
        projection={"_id": 0},
    )
    if not plan:
        return {"care_plan": None}
    return {"care_plan": plan["care_plan"], "created_at": plan.get("created_at")}


@router.post("/medication/check")
async def record_med_check(req: MedCheckRequest):
    await med_checks_col.update_one(
        {"patient_id": req.patient_id, "medication": req.medication, "date": req.date},
        {"$set": {"taken": req.taken, "updated_at": datetime.now(timezone.utc).isoformat()}},
        upsert=True,
    )
    return {"status": "recorded"}


@router.get("/medication/checks/{patient_id}/{date}")
async def get_med_checks(patient_id: str, date: str):
    cursor = med_checks_col.find(
        {"patient_id": patient_id, "date": date},
        projection={"_id": 0},
    )
    checks = await cursor.to_list(length=50)
    return {"checks": checks}


@router.get("/health-brief/{patient_id}")
async def get_health_brief(patient_id: str, name: str = "there"):
    # Get latest vitals
    vitals = await sensor_readings_col.find_one(
        {"patient_id": patient_id, "source": {"$in": ["watch", "simulated"]}},
        sort=[("timestamp", -1)],
        projection={"_id": 0},
    )

    # Get latest care plan
    plan_doc = await care_plans_col.find_one(
        {"patient_id": patient_id},
        sort=[("created_at", -1)],
        projection={"_id": 0},
    )
    care_plan = plan_doc.get("care_plan", {}) if plan_doc else {}

    # Get today's med checks
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    med_cursor = med_checks_col.find({"patient_id": patient_id, "date": today}, projection={"_id": 0})
    med_checks = await med_cursor.to_list(length=50)
    taken = [m["medication"] for m in med_checks if m.get("taken")]
    not_taken = [m["medication"] for m in med_checks if not m.get("taken")]

    hour = datetime.now(timezone.utc).hour
    time_of_day = "morning" if 5 <= hour < 12 else "afternoon" if 12 <= hour < 17 else "evening" if 17 <= hour < 22 else "night"

    context = {
        "patient_name": name,
        "time_of_day": time_of_day,
        "heart_rate": vitals.get("heart_rate") if vitals else None,
        "spo2": vitals.get("spo2") if vitals else None,
        "steps": vitals.get("steps") if vitals else None,
        "medications_taken": taken,
        "medications_pending": not_taken,
        "warning_signs": care_plan.get("warning_signs", []),
        "diagnoses": care_plan.get("clinical_summary", ""),
    }

    prompt = f"""You are a warm, caring health companion speaking directly to an elderly patient.
Write a brief, friendly health update for {name} this {time_of_day}. Keep it to 2-3 short sentences.
Use plain language — no medical jargon. Be encouraging and warm, not clinical.

Patient context:
{json.dumps(context, indent=2)}

Rules:
- Start with their name naturally
- Mention their heart rate in plain English if available ("your heart is beating steadily")
- If medications are pending, gently remind them
- If all meds taken, praise them
- End with one simple encouraging line
- Never say "Care plan" or "pipeline"
- Do NOT use asterisks or markdown"""

    message = await claude.messages.create(
        model="claude-haiku-4-5-20251001",
        max_tokens=200,
        messages=[{"role": "user", "content": prompt}],
    )

    return {"brief": message.content[0].text.strip()}
