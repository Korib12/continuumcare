import os
import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv

load_dotenv()

from db.mongo import patients_col
from routers.pipeline import router as pipeline_router
from routers.sensors import router as sensors_router
from routers.voice import router as voice_router
from routers.patients import router as patients_router
from sensors.reader import simulated_sensor_loop

# ─── Demo patient ──────────────────────────────────────────────────────────────

DEMO_PATIENT = {
    "patient_id": "demo_patient_001",
    "name": "Robert K.",
    "age": 58,
    "diagnoses": ["Type 2 Diabetes", "Post-appendectomy Day 2"],
    "medications": ["Metformin 500mg twice daily"],
    "lives_alone": True,
}


async def seed_demo_patient():
    existing = await patients_col.find_one({"patient_id": DEMO_PATIENT["patient_id"]})
    if not existing:
        await patients_col.insert_one(DEMO_PATIENT.copy())
        print("[startup] Demo patient seeded.")
    else:
        print("[startup] Demo patient already exists.")


# ─── Lifespan ──────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    try:
        await seed_demo_patient()
    except Exception as e:
        print(f"[startup] MongoDB unavailable, skipping demo patient seed: {e}")
    sensor_task = asyncio.create_task(simulated_sensor_loop())
    print("[startup] Simulated sensor loop started.")

    yield

    # Shutdown
    sensor_task.cancel()
    try:
        await sensor_task
    except asyncio.CancelledError:
        pass


# ─── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="ContinuumCare API",
    description="Multi-agent AI medical platform — hackathon edition",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS — allow everything (hackathon, we don't care)
frontend_url = os.getenv("FRONTEND_URL", "*")
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
# Mount routers (no prefix — endpoints are named in the contract)
app.include_router(pipeline_router)
app.include_router(sensors_router)
app.include_router(voice_router)
app.include_router(patients_router)

app.mount("/static", StaticFiles(directory="static"), name="static")


@app.get("/")
async def root():
    return {
        "service": "ContinuumCare API",
        "status": "online",
        "demo_patient": "demo_patient_001",
        "docs": "/docs",
    }


@app.get("/health")
async def health():
    return {"status": "ok"}
