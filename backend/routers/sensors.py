from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel

from db.mongo import sensor_readings_col
from agents.safety import trigger_alert

router = APIRouter()


# ─── Models ────────────────────────────────────────────────────────────────────

class PhoneSensorData(BaseModel):
    patient_id: str
    type: str
    alert_type: Optional[str] = None
    magnitude: Optional[float] = None
    fall: Optional[bool] = False
    wandering: Optional[bool] = False
    expression: Optional[str] = None
    confidence: Optional[float] = None


class WatchSensorData(BaseModel):
    patient_id: str
    heart_rate: float
    spo2: Optional[float] = None
    steps: Optional[int] = None
    timestamp: str


# ─── Routes ────────────────────────────────────────────────────────────────────

@router.post("/sensors/phone")
async def receive_phone_sensor(data: PhoneSensorData):
    reading = {
        "patient_id": data.patient_id,
        "source": "phone",
        "type": data.type,
        "alert_type": data.alert_type,
        "magnitude": data.magnitude,
        "fall": data.fall,
        "wandering": data.wandering,
        "expression": data.expression,
        "confidence": data.confidence,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "alert": bool(data.fall or data.wandering or data.alert_type),
    }

    await sensor_readings_col.insert_one({**reading})

    # Broadcast alert if something triggered
    if data.fall:
        await trigger_alert("fall_detected", data.patient_id, {
            "source": "phone",
            "magnitude": data.magnitude,
            "fall": True,
        })
    elif data.wandering:
        await trigger_alert("wandering_detected", data.patient_id, {
            "source": "phone",
            "wandering": True,
        })
    elif data.alert_type:
        await trigger_alert(data.alert_type, data.patient_id, {
            "source": "phone",
            "expression": data.expression,
            "confidence": data.confidence,
        })

    return {"status": "received", "alert": reading["alert"]}


@router.post("/sensors/watch")
async def receive_watch_sensor(data: WatchSensorData):
    is_alert = data.heart_rate > 120 or data.heart_rate < 45 or (data.spo2 is not None and data.spo2 < 90)

    reading = {
        "patient_id": data.patient_id,
        "source": "watch",
        "heart_rate": data.heart_rate,
        "spo2": data.spo2,
        "steps": data.steps,
        "timestamp": data.timestamp,
        "alert": is_alert,
    }

    await sensor_readings_col.insert_one({**reading})

    if is_alert:
        alert_type = "abnormal_heart_rate" if (data.heart_rate > 120 or data.heart_rate < 45) else "low_spo2"
        await trigger_alert(alert_type, data.patient_id, {
            "source": "watch",
            "heart_rate": data.heart_rate,
            "spo2": data.spo2,
        })

    return {"status": "received", "alert": is_alert}


@router.get("/sensors/latest/{patient_id}")
async def get_latest_sensors(patient_id: str):
    # Get latest watch reading for heart_rate
    latest_watch = await sensor_readings_col.find_one(
        {"patient_id": patient_id, "source": {"$in": ["watch", "simulated"]}},
        sort=[("timestamp", -1)],
        projection={"_id": 0}
    )

    # Get latest phone reading for motion
    latest_phone = await sensor_readings_col.find_one(
        {"patient_id": patient_id, "source": "phone"},
        sort=[("timestamp", -1)],
        projection={"_id": 0}
    )

    # Check for alert in the last 5 minutes only
    five_min_ago = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    recent_alert = await sensor_readings_col.find_one(
        {"patient_id": patient_id, "alert": True, "timestamp": {"$gte": five_min_ago}},
        sort=[("timestamp", -1)],
        projection={"_id": 0}
    )

    heart_rate = None
    if latest_watch:
        heart_rate = latest_watch.get("heart_rate")

    motion_status = "unknown"
    if latest_phone:
        alert_type = (latest_phone.get("alert_type") or "").upper()
        if latest_phone.get("fall") or "FALL" in alert_type:
            motion_status = "fall_detected"
        elif latest_phone.get("wandering") or "WANDERING" in alert_type:
            motion_status = "wandering"
        elif "FACIAL_DISTRESS" in alert_type or "SPEECH_DISTRESS" in alert_type:
            motion_status = "distress_detected"
        else:
            motion_status = "normal"
    elif latest_watch:
        motion_status = "normal"

    return {
        "heart_rate": heart_rate,
        "motion_status": motion_status,
        "alert_active": bool(recent_alert),
        "last_reading": (latest_watch or latest_phone or {}).get("timestamp"),
        "spo2": latest_watch.get("spo2") if latest_watch else None,
        "steps": latest_watch.get("steps") if latest_watch else None,
    }
