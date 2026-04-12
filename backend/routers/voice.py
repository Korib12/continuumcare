import os
import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

router = APIRouter()

ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "")
ELEVENLABS_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"  # Rachel — warm, clear clinical voice
ELEVENLABS_URL = f"https://api.elevenlabs.io/v1/text-to-speech/{ELEVENLABS_VOICE_ID}"


class SpeakRequest(BaseModel):
    text: str


@router.post("/voice/speak")
async def speak(req: SpeakRequest):
    if not ELEVENLABS_API_KEY:
        raise HTTPException(status_code=503, detail="ElevenLabs API key not configured")

    if not req.text or not req.text.strip():
        raise HTTPException(status_code=400, detail="text cannot be empty")

    # Truncate to 5000 chars to stay within ElevenLabs limits
    text = req.text[:5000]

    payload = {
        "text": text,
        "model_id": "eleven_monolingual_v1",
        "voice_settings": {
            "stability": 0.5,
            "similarity_boost": 0.75,
        }
    }

    headers = {
        "xi-api-key": ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }

    async def audio_stream():
        async with httpx.AsyncClient(timeout=60) as client:
            async with client.stream("POST", ELEVENLABS_URL, json=payload, headers=headers) as response:
                if response.status_code != 200:
                    error_body = await response.aread()
                    raise HTTPException(
                        status_code=response.status_code,
                        detail=f"ElevenLabs error: {error_body.decode()}"
                    )
                async for chunk in response.aiter_bytes(chunk_size=4096):
                    yield chunk

    return StreamingResponse(audio_stream(), media_type="audio/mpeg")
