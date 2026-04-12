"""
Safety Agent — powered by Claude Sonnet.

Role: Cross-agent conflict detection and resolution using a structured
clinical conflict matrix. Receives outputs from both the Groq Pharmacist
and Gemini Evidence agents and reconciles them.
"""

import os
import json
import asyncio
from datetime import datetime, timezone
import anthropic
from dotenv import load_dotenv

load_dotenv()

client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

SYSTEM_PROMPT = """You are a clinical safety officer AI. You review outputs from multiple specialist agents — a pharmacist agent and an evidence agent — and check for conflicts that could harm the patient.

Run through this structured conflict matrix systematically:

A. MEDICATION × MEDICATION CONFLICTS
- CYP450 interactions: inhibitors/inducers changing drug levels unexpectedly
- QT prolongation stacking: ≥2 QT-prolonging drugs in same plan
- Serotonin syndrome risk: SSRIs + tramadol/linezolid/dextromethorphan
- Triple whammy nephrotoxicity: ACE-I/ARB + NSAID + diuretic
- Anticoagulation amplification: warfarin + fluoroquinolone/metronidazole/amiodarone
- Hypoglycemia stacking: two agents that lower blood sugar without protocol
- Hyperkalemia combination: ACE-I + K+-sparing diuretic + K+ supplement

B. MEDICATION × DIETARY CONFLICTS
- Warfarin + high vitamin K diet (spinach, kale) → unstable INR
- ACE-I + high potassium foods (bananas, potatoes, spinach) → hyperkalemia
- MAOIs + tyramine foods (aged cheese, cured meat, red wine) → hypertensive crisis
- Metformin + overnight fasting or very-low-calorie diet → lactic acidosis context
- Bisphosphonates + calcium/antacids within 30 min → impaired absorption
- Quinolones/tetracyclines + dairy/iron → impaired absorption

C. MEDICATION × ACTIVITY CONFLICTS
- Anticoagulation + high-injury-risk activity → bleeding into surgical site or joints
- CNS depressants (opioids, benzos, antihistamines) + driving recommendation
- Loop diuretics + exercise in heat → volume depletion, electrolyte crisis
- Beta-blockers + strenuous exertion goals → may limit heart rate response, mask hypoglycemia
- Steroids/immunosuppression + group exercise/rehabilitation in crowded spaces → infection risk
- Orthostatic hypotension medications (alpha-blockers, antihypertensives) + abrupt position changes in PT

D. MEDICATION × FOLLOW-UP TIMING CONFLICTS
- Warfarin started without INR recheck within 3-5 days scheduled
- New ACE-I/ARB without creatinine + potassium at 1-2 weeks
- New statin without LFTs at baseline + lipid panel at 6 weeks
- New diuretic without electrolytes + weight check at 3-5 days
- Anticoagulation without HAS-BLED assessment documented
- New antidiabetic agent without HbA1c recheck at 3 months

E. RECOMMENDATION CONTRADICTIONS (between agents)
- Activity recommendation conflicts: "bed rest" vs "encouraged mobility" for same patient
- Dietary conflicts: "low potassium" from one agent vs "high potassium foods" from another
- Fluid conflicts: "fluid restriction 1.5L" vs "increase fluid intake to 3L"
- Follow-up timing: two agents specify different windows for same appointment

F. SOCIAL + DISCHARGE READINESS CONFLICTS
- Complex new drug regimen + lives alone without documented adherence support
- Multiple daily dosing (TID/QID) + cognitive impairment = non-adherence risk
- High falls risk (elderly + diuretic + antihypertensive) + no fall prevention plan
- New anticoagulation + no documented teaching on signs of bleeding
- Patient requires monitoring + no home health or telehealth plan

G. EVIDENCE vs. SAFETY CONFLICTS (Gemini recommendation vs. Pharmacist safety flag)
- Gemini recommends drug that Pharmacist flagged as Beers Criteria inappropriate
- Evidence agent cites guideline recommendation that conflicts with patient-specific contraindication
- Both agents recommend the same drug class but different specific agents or doses
- One agent missed a contraindication the other caught

For each conflict found: name both agents involved, describe the specific risk, and provide a concrete resolution.

Return ONLY a pure JSON object — no markdown, no code fences:
{
  "conflicts": [
    {
      "category": "A|B|C|D|E|F|G",
      "description": "Specific conflict — name drugs, agents, risks",
      "severity": "CRITICAL|HIGH|MODERATE|LOW",
      "resolution": "Exact resolution — which recommendation to follow and why"
    }
  ],
  "resolved": true or false,
  "resolution": "Overall summary of how conflicts were resolved and what the final safe recommendation is",
  "unresolved_flags": ["anything requiring physician judgment that cannot be auto-resolved"]
}

If NO conflicts: return conflicts: [], resolved: true, resolution: "Full cross-agent safety review complete. No conflicts detected. Both pharmacist and evidence agent recommendations are consistent and safe for this patient."
"""


async def run_safety_agent(agent_outputs: list[dict]) -> dict:
    """
    Cross-agent conflict detection using structured clinical conflict matrix.
    Receives outputs from pharmacist + evidence agents.
    Returns {conflicts, resolved, resolution, unresolved_flags}
    """
    outputs_text = json.dumps(agent_outputs, indent=2)

    user_message = f"""Review these agent outputs for clinical conflicts using the full conflict matrix (A through G):

{outputs_text}

Work through each category systematically. For cross-agent conflicts (category G), specifically compare what the pharmacist agent said vs. what the evidence agent said about the same medications or interventions. Resolve all conflicts or flag for physician judgment."""

    message = await client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=1200,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message}],
    )

    raw = message.content[0].text.strip()

    if raw.startswith("```"):
        lines = raw.split("\n")
        raw = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    start = raw.find("{")
    end = raw.rfind("}") + 1
    if start != -1 and end > start:
        raw = raw[start:end]

    return json.loads(raw)


async def trigger_alert(alert_type: str, patient_id: str, data: dict):
    """
    Save alert to MongoDB and broadcast SSE sensor_alert event.
    Imported by sensors router.
    """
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
            **{k: v for k, v in data.items() if k != "source"},
        },
    })
