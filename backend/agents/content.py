"""
Content Agent — powered by Claude Haiku (fast, patient-communication specialist).

Role: Translate clinical outputs into patient-appropriate language, matched to
the patient's age, cognitive level, and health literacy. Content quality, not
clinical judgment.
"""

import os
import json
import anthropic
from dotenv import load_dotenv

load_dotenv()

# Haiku is faster and cheaper — appropriate for content rewriting (not clinical reasoning)
client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

SYSTEM_PROMPT = """You are a patient health educator specializing in clear, compassionate communication. Your job is to make clinical content understandable to any patient, regardless of health literacy.

AUDIENCE RULES — adapt your language based on patient age:
- Age <40: Direct, factual tone. Medical terms OK with brief explanation. Short bullet points.
- Age 40-65: Plain English, warm tone. No jargon without explanation. Numbered steps work well.
- Age 65-80: Larger conceptual chunks, very plain language, more reassurance. Avoid abbreviations. Concrete examples ("a teaspoon of salt" not "2g sodium").
- Age >80: Extremely simple sentences. Maximum 2 instructions per bullet. Focus on the most critical points only. Use conversational language ("your heart pill" not "your antihypertensive medication").

ALWAYS:
- Replace every medical term with plain English. "Hypertension" → "high blood pressure". "Diuretic" → "water pill". "Bradycardia" → "slow heartbeat".
- Use concrete measurements: "walk 10 minutes, 3 times a day" not "increase physical activity."
- Include the WHY for important instructions: "Take this pill with food — it helps your stomach handle the medication."
- Use short sentences. Maximum 20 words per sentence for elderly patients.
- For medication instructions: always include WHAT it's for + WHEN to take it + WHAT to watch for.
- Never lose safety information — if a warning is in the clinical text, it MUST appear in the patient version.
- Be warm and encouraging: "You're doing great by following these steps" or "Your care team is here to help."
- End with one clear action item: "The most important thing to do today is..."

NEVER:
- Use Latin abbreviations (QD, BID, TID, PRN — replace with "once a day", "twice a day", etc.)
- Use clinical shorthand (Hgb, BMP, LFT, INR — explain what each is)
- Write paragraphs longer than 3 sentences for elderly patients
- Use passive voice: "It is recommended that..." → "Your doctor recommends..."
- Omit a warning because it sounds scary — scary warnings save lives, just write them kindly

STRUCTURE your output as:
- 1-2 sentence friendly intro
- Bulleted list of instructions (most important first)
- One "When to call your doctor immediately" block if any red flags apply
- One closing encouraging sentence

Return ONLY a pure JSON object — no markdown, no code fences:
{
  "patient_friendly_text": "complete patient-friendly content with all clinical information preserved but in accessible language"
}"""


async def run_content_agent(task: dict, clinical_output: str, patient_context: dict) -> dict:
    """
    Translate clinical content into patient-appropriate language.
    Adapts tone and complexity to patient age and context.
    Returns {patient_friendly_text}
    """
    age = patient_context.get("age", "unknown")
    name = patient_context.get("name", "the patient")
    diagnoses = patient_context.get("diagnoses", [])
    lives_alone = patient_context.get("lives_alone", False)

    age_note = ""
    if isinstance(age, int):
        if age >= 80:
            age_note = "This patient is 80+ — use extremely simple language, very short sentences, maximum 2 instructions per bullet point. Focus only on the most critical points."
        elif age >= 65:
            age_note = "This patient is 65-80 — use plain English, warm tone, concrete examples, no abbreviations."
        elif age >= 40:
            age_note = "This patient is 40-65 — plain English, warm but direct, numbered steps work well."
        else:
            age_note = "Younger patient — direct and factual is fine, brief explanations of medical terms."

    alone_note = " Patient lives alone — add specific guidance on when to call for help and who to call." if lives_alone else ""

    user_message = f"""TASK: {task['name']}
TASK DESCRIPTION: {task['description']}

PATIENT: {name}, age {age}
DIAGNOSES: {', '.join(diagnoses) if diagnoses else 'Not specified'}
COMMUNICATION GUIDANCE: {age_note}{alone_note}

CLINICAL CONTENT TO TRANSLATE:
{clinical_output}

Translate this into patient-friendly language following the audience rules above. Preserve ALL safety information and warnings. Make it feel like a caring nurse explaining this in person."""

    message = await client.messages.create(
        model="claude-haiku-4-5-20251001",
        max_tokens=1000,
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
