import os
import json
import anthropic
from dotenv import load_dotenv

load_dotenv()

client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

SYSTEM_PROMPT = """You are a patient communication specialist. Your job is to take clinical text and rewrite it 
in warm, clear, friendly language that any patient can understand — regardless of health literacy level.

Rules:
- No medical jargon. Replace every technical term with plain English.
- Use short sentences.
- Be empathetic and encouraging.
- Structure with bullet points where appropriate.
- Never lose any important clinical information — just make it accessible.

Return ONLY a pure JSON object with no markdown, no code fences:
{
  "patient_friendly_text": "the rewritten content here"
}"""


async def run_content_agent(task: dict, clinical_output: str, patient_context: dict) -> dict:
    """
    Rewrite clinical output in patient-friendly language.
    Returns {patient_friendly_text}
    """
    user_message = f"""Task: {task['name']}
Task description: {task['description']}

Clinical content to rewrite:
{clinical_output}

Patient context (age, conditions — match complexity to them):
{json.dumps(patient_context, indent=2)}

Rewrite this now in patient-friendly language."""

    message = await client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=800,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message}]
    )

    raw = message.content[0].text.strip()

    if raw.startswith("```"):
        lines = raw.split("\n")
        raw = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    return json.loads(raw)
