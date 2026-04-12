import os
import json
import asyncio
from datetime import datetime, timezone
import anthropic
from dotenv import load_dotenv

load_dotenv()

client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

SYSTEM_PROMPT = """You are a medical safety agent. You review outputs from multiple clinical agents and check for conflicts.

Common conflicts to look for:
- Medication timing vs. dietary restrictions (e.g., metformin with food vs. fasting requirement)
- Activity restrictions contradicted by rehabilitation recommendations
- Drug-drug interactions implied by different agents
- Conflicting fluid intake recommendations
- Timing conflicts between medications and meals

Return ONLY a pure JSON object with no markdown, no code fences:
{
  "conflicts": ["description of conflict 1", "description of conflict 2"],
  "resolved": true or false,
  "resolution": "how conflicts were resolved (empty string if no conflicts)"
}

If no conflicts found, return conflicts: [], resolved: true, resolution: "No conflicts detected between agent outputs."
"""


async def run_safety_agent(agent_outputs: list[dict]) -> dict:
    """
    Check all agent outputs for conflicts.
    Returns {conflicts, resolved, resolution}
    """
    outputs_text = json.dumps(agent_outputs, indent=2)

    user_message = f"""Review these agent outputs for clinical conflicts:

{outputs_text}

Identify any conflicts and provide resolution."""

    message = await client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=600,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message}]
    )

    raw = message.content[0].text.strip()

    if raw.startswith("```"):
        lines = raw.split("\n")
        raw = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    return json.loads(raw)


async def trigger_alert(alert_type: str, patient_id: str, data: dict):
    """
    Save alert to MongoDB and broadcast SSE sensor_alert event.
    Imported by sensors router.
    """
    # Import here to avoid circular imports
    from db.mongo import sensor_readings_col
    from routers.pipeline import broadcast_event

    reading = {
        "patient_id": patient_id,
        "alert_type": alert_type,
        "source": data.get("source", "sensor"),
        "data": data,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "alert": True,
    }

    await sensor_readings_col.insert_one(reading)

    await broadcast_event(patient_id, {
        "type": "sensor_alert",
        "data": {
            "alert_type": alert_type,
            "source": data.get("source", "sensor"),
            "patient_id": patient_id,
            **{k: v for k, v in data.items() if k not in ("source",)},
        }
    })
