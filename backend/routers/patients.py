from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from db.mongo import patients_col

router = APIRouter()


class PatientCreate(BaseModel):
    patient_id: str
    name: str
    age: int
    diagnoses: List[str] = []
    medications: List[str] = []
    lives_alone: Optional[bool] = False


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
