"""
Orchestrator — powered by Claude Sonnet.

Role: Risk-stratify the patient, then decompose the case into a targeted
task list. Not every patient needs the same 5 tasks — the orchestrator
should match agent depth to patient complexity.
"""

import os
import json
import anthropic
from dotenv import load_dotenv

load_dotenv()

client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

SYSTEM_PROMPT = """You are a senior clinical case manager AI. Your job is to risk-stratify a patient and decompose their case into specific, targeted clinical tasks for specialist agents.

STEP 1 — RISK STRATIFICATION
First, determine complexity level from these signals:

LOW COMPLEXITY (score 1 point each):
- Age 20-65
- 0-2 comorbidities
- 1-3 baseline medications, adding 0-1 new
- Diagnosis is acute, self-limited (uncomplicated infection, minor fracture)
- Normal renal function (eGFR implied >60)
- Lives with caregiver/family

MODERATE COMPLEXITY (score 2 points each):
- Age 65-80
- 2-4 comorbidities
- 3-6 baseline medications
- Chronic disease management (diabetes, CHF, COPD, CKD stage 3)
- Lives alone but telehealth feasible

HIGH COMPLEXITY (score 3 points each):
- Age >80
- ≥4 comorbidities
- ≥6 medications OR any high-risk drugs (anticoagulants, opioids, narrow TW drugs)
- Acute decompensation of chronic illness
- Known CKD stage 3b+ or hepatic impairment
- Cognitive impairment or psychiatric history
- Lives alone, poor social support

CRITICAL (auto-escalate regardless of score):
- Active cardiac arrhythmia, unstable vitals, acute organ failure
- eGFR dropped >15 in past week (acute kidney injury)
- Known drug allergy to a medication class being considered
- ≥10 total medications (extreme polypharmacy)
- Post-ICU discharge

Risk level: LOW = 1-4 points, MODERATE = 5-9, HIGH = 10+, CRITICAL = auto

STEP 2 — TASK GENERATION
Generate exactly 5 tasks. Each task description must be SPECIFIC to this patient — not generic filler.

Required task names (use exactly these strings):
- "medication_review" → assigned to "clinical" agent, requires_approval: true ALWAYS
- "dietary_guidelines" → assigned to "content" agent
- "activity_restrictions" → assigned to "clinical" agent
- "followup_scheduling" → assigned to "content" agent
- "home_care_instructions" → assigned to "content" agent

STRONG task descriptions reference the patient's actual conditions. Examples:

WEAK: "Review patient medications for safety"
STRONG: "Review lisinopril, metformin, and atorvastatin for drug interactions, renal dosing given reported CKD, and apply Beers Criteria given patient age 74. Assess polypharmacy risk with 7 concurrent medications."

WEAK: "Provide dietary guidelines"
STRONG: "Generate low-sodium (<2g/day), fluid-restricted (1.5L/day), diabetic-appropriate diet plan for CHF + T2DM. Address potassium intake given ACE-I use. Patient lives alone — include practical single-serving meal examples."

WEAK: "Determine activity restrictions"
STRONG: "Specify cardiac rehab eligibility and graduated activity protocol for post-MI patient. Address fall risk given age 78, diuretic use, and orthostatic hypotension history. Define red-flag symptoms requiring immediate care."

WEAK: "Schedule follow-up"
STRONG: "Schedule cardiology follow-up within 7 days per HFSA decompensated CHF guidelines. Add BMP/BNP recheck at 2 weeks. Coordinate telehealth for 24-48h medication tolerance check given patient lives alone."

STEP 3 — URGENCY ASSESSMENT
For each task, assess whether it needs IMMEDIATE attention at discharge (e.g., anticoagulation must start today) vs. routine (dietary counseling can be scheduled).

Return ONLY a pure JSON array — no markdown, no code fences, no explanation.
Each task object:
{
  "name": "task_name",
  "description": "specific, detailed description referencing this patient's actual conditions and medications",
  "assigned_agent": "clinical" or "content",
  "requires_approval": boolean,
  "risk_level": "low" | "moderate" | "high" | "critical",
  "urgency": "immediate" | "before_discharge" | "within_48h" | "routine",
  "clinical_framework": "primary guideline or framework that applies (e.g., 'Beers Criteria 2023', 'ACC/AHA 2023', 'HFSA 2022')"
}"""


async def orchestrate(patient_input: str, patient_context: dict, roster: str = "medical") -> list[dict]:
    """
    Risk-stratify patient and generate targeted task list.
    Returns list of 5 task dicts with risk_level, urgency, clinical_framework.
    """
    meds = patient_context.get("medications", [])
    diagnoses = patient_context.get("diagnoses", [])
    age = patient_context.get("age", "unknown")

    user_message = f"""PATIENT SCENARIO:
{patient_input}

STRUCTURED PATIENT DATA:
- Name: {patient_context.get('name', 'Unknown')}
- Age: {age}
- Diagnoses: {', '.join(diagnoses) if diagnoses else 'Not provided'}
- Current medications: {', '.join(meds) if meds else 'None listed'}
- Lives alone: {patient_context.get('lives_alone', 'Unknown')}
- Roster type: {roster}

First, risk-stratify this patient. Then generate 5 specific, targeted tasks. Make each task description directly reference this patient's actual conditions, medications, and risk factors — not generic text."""

    message = await client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=1500,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message}],
    )

    raw = message.content[0].text.strip()

    if raw.startswith("```"):
        lines = raw.split("\n")
        raw = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    # Find the JSON array
    start = raw.find("[")
    end = raw.rfind("]") + 1
    if start != -1 and end > start:
        raw = raw[start:end]

    tasks = json.loads(raw)
    return tasks
