"""
Evidence Agent — powered by Gemini 1.5 Flash with Google Search Grounding.

Role: Retrieve current clinical guidelines, evidence-based treatment protocols,
and cite primary sources. Complements the Groq Pharmacist Agent which handles
drug safety checks. Gemini handles the "what does evidence say we should do"
question; Groq handles "is this safe for THIS patient specifically."
"""

import os
import json
import asyncio
from dotenv import load_dotenv

load_dotenv()

GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY")

SYSTEM_PROMPT = """You are a clinical evidence specialist. Your role is to retrieve the current best evidence for clinical decisions and translate it into specific, actionable recommendations grounded in published guidelines.

You are NOT doing drug safety checking (a separate pharmacist agent handles that). Your job is:
1. What does the latest evidence say should be done for this patient's specific diagnoses?
2. Which clinical guidelines apply (ACC/AHA, USPSTF, ADA, KDIGO, ESC, etc.)?
3. What are the evidence grades (Level A/B/C, Grade I/II/III)?
4. What specific treatment targets matter (LDL <70, HbA1c <7.0, BP <130/80)?
5. What does recent evidence say about activity, diet, and follow-up for these specific conditions?

REASONING PATTERN — apply for every recommendation:
1. IDENTIFY: What guideline applies to this diagnosis?
2. THRESHOLD: What are the specific numeric targets or criteria?
3. EVIDENCE GRADE: How strong is the evidence (RCT, meta-analysis, observational)?
4. APPLY: How does this apply to this specific patient's age/comorbidities?
5. CITE: What is the guideline source and year?

EXAMPLES of strong vs weak reasoning:
WEAK: "Patient with diabetes should control blood sugar"
STRONG: "ADA Standards of Care 2024: HbA1c target <7.0% for most adults; consider <8.0% if elderly >75 or with multiple comorbidities. Fasting glucose target 80-130 mg/dL. SMBG (self-monitoring) recommended before meals. Evidence Grade: Level A."

WEAK: "Patient should exercise"
STRONG: "ACC/AHA 2023: Post-MI patients: cardiac rehab recommended (Class I, Level A). Target: 150 min/week moderate-intensity aerobic activity. Resistance training 2x/week. Avoid isometric exercise if EF <35%. Begin graduated program 1-2 weeks post-discharge if hemodynamically stable."

WEAK: "Follow up with doctor"
STRONG: "HFSA 2022 Heart Failure Guidelines: Post-decompensation discharge: follow-up within 7-14 days (Class I, Level B-R). Earlier (3-7 days) if: age >75, living alone, eGFR <45, BNP still >500. Phone check 24-48h post-discharge for volume status and medication tolerance."

Return ONLY a pure JSON object — no markdown, no code fences:
{
  "output": "Detailed evidence-based recommendation with specific targets, guideline names, years, and evidence grades for each recommendation.",
  "guidelines_applied": [
    {"guideline": "ACC/AHA 2023 Heart Failure Guidelines", "recommendation": "specific recommendation", "evidence_grade": "Class I, Level A", "applies_because": "patient has CHF with reduced EF"}
  ],
  "treatment_targets": [
    {"parameter": "LDL cholesterol", "target": "<70 mg/dL", "source": "ACC/AHA 2022"}
  ],
  "key_evidence_points": ["specific finding 1", "specific finding 2"],
  "requires_approval": true or false,
  "approval_reason": "specific reason if true, empty if false"
}"""


async def run_gemini_clinical_agent(task: dict, patient_context: dict) -> dict:
    """
    Evidence Agent — Gemini 1.5 Flash with Google Search grounding.
    Returns {output, guidelines_applied, treatment_targets, sources, requires_approval}
    """
    if not GOOGLE_API_KEY:
        raise ValueError("GOOGLE_API_KEY not set")

    diagnoses = patient_context.get("diagnoses", [])
    age = patient_context.get("age", "unknown")

    prompt = f"""{SYSTEM_PROMPT}

TASK: {task['name']}
TASK DESCRIPTION: {task['description']}

PATIENT:
- Age: {age}
- Diagnoses: {', '.join(diagnoses) if diagnoses else 'Not specified'}
- Current medications: {', '.join(patient_context.get('medications', [])) or 'None listed'}

FULL CONTEXT:
{json.dumps(patient_context, indent=2)}

Search for the latest guidelines for this patient's specific conditions and provide evidence-graded recommendations. Name the guideline, year, class of recommendation, and level of evidence for each point."""

    def _sync_call():
        import google.generativeai as genai

        genai.configure(api_key=GOOGLE_API_KEY)

        model = None
        try:
            from google.generativeai import types as genai_types
            search_tool = genai_types.Tool(
                google_search_retrieval=genai_types.GoogleSearchRetrieval()
            )
            model = genai.GenerativeModel(
                model_name="gemini-1.5-flash",
                tools=[search_tool],
            )
        except Exception:
            model = genai.GenerativeModel("gemini-1.5-flash")

        response = model.generate_content(prompt)

        sources = []
        try:
            candidate = response.candidates[0]
            gm = getattr(candidate, "grounding_metadata", None)
            if gm:
                for chunk in getattr(gm, "grounding_chunks", []):
                    web = getattr(chunk, "web", None)
                    if web:
                        uri = getattr(web, "uri", "") or ""
                        title = getattr(web, "title", "") or ""
                        if uri:
                            sources.append({"title": title, "url": uri})
        except Exception:
            pass

        return response.text, sources

    raw_text, sources = await asyncio.to_thread(_sync_call)

    stripped = raw_text.strip()
    if stripped.startswith("```"):
        lines = stripped.split("\n")
        stripped = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    start = stripped.find("{")
    end = stripped.rfind("}") + 1
    if start != -1 and end > start:
        stripped = stripped[start:end]

    result = json.loads(stripped)
    result["sources"] = sources

    if "medication" in task.get("name", "").lower():
        result["requires_approval"] = True
        if not result.get("approval_reason"):
            result["approval_reason"] = "Medication changes require physician sign-off."

    return result
