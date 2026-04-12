import os
import json
import anthropic
from dotenv import load_dotenv

load_dotenv()

client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

SYSTEM_PROMPT = """You are a medical orchestrator AI. Given a patient scenario, break it into exactly 5 clinical tasks.
Return ONLY a pure JSON array with no markdown, no code fences, no explanation.

Each task must have this shape:
{
  "name": "medication_review" | "dietary_guidelines" | "activity_restrictions" | "followup_scheduling" | "home_care_instructions",
  "description": "specific task description based on the patient input",
  "assigned_agent": "clinical" | "content",
  "requires_approval": boolean
}

Rules:
- medication_review → assigned_agent: "clinical", requires_approval: true (ALWAYS)
- dietary_guidelines → assigned_agent: "content", requires_approval: false
- activity_restrictions → assigned_agent: "clinical", requires_approval: false
- followup_scheduling → assigned_agent: "content", requires_approval: false
- home_care_instructions → assigned_agent: "content", requires_approval: false

Return exactly these 5 tasks in this order. Customize descriptions based on patient context."""


async def orchestrate(patient_input: str, patient_context: dict, roster: str = "medical") -> list[dict]:
    """
    Break patient input into exactly 5 structured tasks.
    Returns list of task dicts.
    """
    user_message = f"""Patient scenario: {patient_input}

Patient context: {json.dumps(patient_context)}
Roster type: {roster}

Generate the 5 task breakdown now."""

    message = await client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=1000,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message}]
    )

    raw = message.content[0].text.strip()

    # Strip any accidental markdown fences
    if raw.startswith("```"):
        lines = raw.split("\n")
        raw = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    tasks = json.loads(raw)
    return tasks
