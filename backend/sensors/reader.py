import asyncio
import random
from datetime import datetime, timezone

from db.mongo import sensor_readings_col, patients_col


async def _generate_vitals_for_patient(patient_id: str):
    """Generate one fake vitals reading for a patient."""
    heart_rate = round(72 + random.uniform(-4, 4), 1)
    magnitude = round(9.8 + random.uniform(-0.05, 0.05), 3)
    spo2 = round(97 + random.uniform(-1, 1), 1)
    steps = random.randint(0, 3)

    reading = {
        "patient_id": patient_id,
        "source": "simulated",
        "heart_rate": heart_rate,
        "spo2": spo2,
        "steps": steps,
        "magnitude": magnitude,
        "fall": False,
        "wandering": False,
        "alert": False,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    await sensor_readings_col.insert_one(reading)


async def simulated_sensor_loop():
    """
    Background task. Every 3 seconds, generate fake vitals for all patients.
    Keeps the dashboard alive even without real phone sensors.
    """
    while True:
        try:
            # Get all patient IDs
            cursor = patients_col.find({}, {"patient_id": 1, "_id": 0})
            patients = await cursor.to_list(length=100)

            for p in patients:
                pid = p.get("patient_id")
                if pid:
                    await _generate_vitals_for_patient(pid)

        except Exception as e:
            # Never crash the background task
            print(f"[sensor_reader] Error: {e}")

        await asyncio.sleep(3)
