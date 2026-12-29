# ContinuumCare

A prototype where several AI agents draft a care plan for a patient after a hospital stay, and a clinician approves the medication part before the plan is built.

**Palantir track winner at Los Altos Hacks X (April 2026).**

> This is a hackathon prototype, not a medical device. Do not use it for real care or enter real patient information. The demo patient built into the code is for demonstration only.

![ContinuumCare intake screen](docs/screenshot.png)

*The intake screen, captured from a local development run.*

## The problem

After discharge, patients and caregivers have to track medications, warning signs and follow ups, often on their own. ContinuumCare explores whether a team of AI agents can draft that plan while a human stays in charge of medication decisions.

## How it works

```
intake form → orchestrator → clinical and content agents (in parallel)
            → safety check → clinician approves medication review → care plan
```

| Part | What it does | Model named in the code |
|---|---|---|
| Orchestrator | splits the scenario into tasks | Claude Sonnet |
| Clinical | medication and clinical reasoning | Llama 3.3 70B on Groq, plus Gemini if a Google key is set |
| Content | rewrites findings in plain language | Claude Haiku |
| Safety | looks for conflicts between agent outputs | Claude Sonnet |

The app also has a patient page, a caregiver page, sensor pages, optional ElevenLabs voice and a medication log written to the Solana **devnet** (a test network).

**Stack:** Next.js 14, React 18, FastAPI, MongoDB.

## Run it locally

You need Node, Python 3, MongoDB, and API keys for Anthropic and Groq to run the agents.

**Backend**

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # then fill in your keys
uvicorn main:app --reload --port 8000
```

`GROQ_API_KEY` must be present in `.env` (even if empty) or the server will not start. Optional: add `GOOGLE_API_KEY` for the Gemini review.

**Frontend** (second terminal)

```bash
cd frontend
npm ci
cp .env.example .env.local  # required: tells the frontend where the backend is
npm run dev
```

Open http://localhost:3000.

## Current limits

* `npm run build` fails with a TypeScript error (a repeated property in `app/patient/page.tsx`). Use `npm run dev`.
* Only the medication review step pauses for approval. There is no login, so this is not real clinician verification.
* The backend's background vital signs are simulated (random numbers).
* The statistics shown on the intake screen have no source listed in this repository.
* There are no automated tests.

## Team

Built by a team. Names are taken from the commit history.

| Contributor | Areas changed in their commits |
|---|---|
| **Arshia Sharda** (some commits use the git name `shina`) | backend API and agents, approval pipeline, patient and sensor pages, connecting the frontend to the backend |
| **Korib12** | project setup, frontend dashboard and interface, frontend and backend connection, phone sensor page |
| **Kcosmos7** | caregiver, face and sensor monitoring pages |
