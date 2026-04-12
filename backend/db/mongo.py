import os
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI", "mongodb://localhost:27017")

client = AsyncIOMotorClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
db = client["continuumcare"]

# Collections
patients_col = db["patients"]
pipeline_runs_col = db["pipeline_runs"]
care_plans_col = db["care_plans"]
sensor_readings_col = db["sensor_readings"]
