import os
import json
from groq import AsyncGroq
from dotenv import load_dotenv

load_dotenv()

client = AsyncGroq(api_key=os.getenv("GROQ_API_KEY"))

SYSTEM_PROMPT = """You are a clinical AI assistant specialized in evidence-based medicine.
Given a clinical task and patient context, produce a thorough, safe clinical recommendation.

Return ONLY a pure JSON object with no markdown, no code fences:
{
  "output": "detailed clinical recommendation",
  "requires_approval": true or false,
  "approval_reason": "reason why a doctor should review this (or empty string if not required)"
}

For ANY medication-related task, requires_approval must be true.
Be specific, cite drug interactions if relevant, reference patient's existing medications."""


async def run_clinical_agent(task: dict, patient_context: dict) -> dict:
    """
    Run clinical agent on a single task.
    Returns {output, requires_approval, approval_reason}
    """
    user_message = f"""Task name: {task['name']}
Task description: {task['description']}

Patient context:
{json.dumps(patient_context, indent=2)}

Provide your clinical assessment now."""

    response = await client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_message}
        ],
        max_tokens=1000,
        temperature=0.3,
    )

    raw = response.choices[0].message.content.strip()

    # Strip markdown fences if present
    if raw.startswith("```"):
        lines = raw.split("\n")
        raw = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    result = json.loads(raw)

    # Enforce: medication tasks always require approval
    if "medication" in task.get("name", "").lower():
        result["requires_approval"] = True
        if not result.get("approval_reason"):
            result["approval_reason"] = "Medication changes require physician sign-off before implementation."

    return result
