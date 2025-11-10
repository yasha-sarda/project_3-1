import os
import json
import yt_dlp
from google import genai
from google.genai import types as g_types
from PyPDF2 import PdfReader
from config import Config
from pathlib import Path
from dotenv import load_dotenv

# Load env before accessing keys
load_dotenv()

# --- Lightweight debug ring buffer ---
DEBUG_EVENTS = []
def _dbg(msg: str):
    try:
        DEBUG_EVENTS.append(msg)
        if len(DEBUG_EVENTS) > 100:
            del DEBUG_EVENTS[:len(DEBUG_EVENTS)-100]
    except Exception:
        pass

# Optional: OpenAI Whisper for real transcription
OPENAI_API_KEY = os.getenv('OPENAI_API_KEY', '')
openai_client = None
if OPENAI_API_KEY:
    try:
        from openai import OpenAI
        openai_client = OpenAI(api_key=OPENAI_API_KEY)
    except Exception as e:
        print(f"Failed to initialize OpenAI client (transcription will fall back): {e}")

# --- File/Video Handling ---
def download_content(url_or_path, is_url=False):
    """If is_url=True, download media audio track and return local path; else return given path."""
    if not is_url:
        return url_or_path
    out_dir = Path("downloads")
    out_dir.mkdir(exist_ok=True)
    ydl_opts = {
        'format': 'bestaudio/best',
        'outtmpl': str(out_dir / '%(id)s.%(ext)s'),
        'quiet': True,
        'noplaylist': True,
        'extractaudio': True,
        'postprocessors': [{
            'key': 'FFmpegExtractAudio',
            'preferredcodec': 'mp3',
            'preferredquality': '192',
        }],
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url_or_path, download=True)
        # Construct expected mp3 path (id.mp3) after postprocessing
        vid_id = info.get('id')
        mp3_path = out_dir / f"{vid_id}.mp3"
        if mp3_path.exists():
            return str(mp3_path)
        # Fallback to original filename
        return str(out_dir / (info.get('id', 'audio') + '.' + info.get('ext', 'mp3')))

def extract_pdf_text(pdf_path: str) -> str:
    """Extract text from a PDF file."""
    try:
        reader = PdfReader(pdf_path)
        texts = []
        for page in reader.pages:
            texts.append(page.extract_text() or "")
        return "\n".join(t.strip() for t in texts if t)
    except Exception as e:
        print(f"PDF extraction failed: {e}")
        return ""


# --- AI Services ---

llm_client = None
if Config.GEMINI_API_KEY:
    try:
        llm_client = genai.Client(api_key=Config.GEMINI_API_KEY)
    except Exception as e:
        print(f"Failed to initialize Gemini client: {e}")

def transcribe_audio(audio_path):
    """Transcribe uploaded media. Uses OpenAI Whisper if OPENAI_API_KEY is set, otherwise returns a mock transcript."""
    try:
        if openai_client:
            # Whisper accepts many formats including mp4, mp3, wav, webm
            file_path = Path(audio_path)
            if not file_path.exists():
                raise FileNotFoundError(f"File not found: {audio_path}")
            print(f"[STT] Transcribing with OpenAI: {file_path.name}")
            _dbg(f"[STT] Start: {file_path.name}")
            # Attempt with gpt-4o-transcribe first, then fall back to whisper-1
            def _try_model(model_name: str):
                with open(file_path, 'rb') as f:
                    return openai_client.audio.transcriptions.create(
                        model=model_name,
                        file=f,
                    )
            resp = None
            try:
                resp = _try_model("gpt-4o-transcribe")
                print("[STT] Used model: gpt-4o-transcribe")
                _dbg("[STT] Model: gpt-4o-transcribe")
            except Exception as e1:
                print(f"[STT] gpt-4o-transcribe failed: {e1}. Trying whisper-1…")
                _dbg(f"[STT] gpt-4o-transcribe failed: {e1}")
                resp = _try_model("whisper-1")
                print("[STT] Used model: whisper-1")
                _dbg("[STT] Model: whisper-1")
            # SDK may return text under different attributes depending on version
            text = getattr(resp, 'text', None)
            if not text and isinstance(resp, dict):
                text = resp.get('text')
            out = text or ""
            print(f"[STT] Whisper transcript length: {len(out)}")
            _dbg(f"[STT] Transcript length: {len(out)}")
            return out
    except Exception as e:
        print(f"[STT] Transcription failed, using mock: {type(e).__name__}: {e}")
        _dbg(f"[STT] Failed: {type(e).__name__}: {e}")

    # Fallback mock transcript
    print(f"[STT] Mock transcribing: {audio_path}")
    _dbg("[STT] Mock path used")
    return (
        "This is a fallback transcript created because a real STT API key was not configured "
        "or the request failed. Provide OPENAI_API_KEY in your .env to enable real transcription."
    )


def generate_content(transcript, model_name=Config.LLM_MODEL_NAME):
    """Generate summary and quiz from transcript.
    Priority: OpenAI (if OPENAI_API_KEY) -> Gemini (if GEMINI_API_KEY) -> local fallback.
    Returns: (summary:str, quiz:list[{'id', 'statement', 'answer'}])
    """
    text = (transcript or "").strip()
    print(f"[GEN] Incoming transcript length: {len(text)}")
    _dbg(f"[GEN] Transcript length: {len(text)}")
    if not text:
        return "No transcript provided.", [
            {"id": 1, "statement": "No content was supplied.", "answer": "True"},
            {"id": 2, "statement": "A transcript was available for processing.", "answer": "False"},
            {"id": 3, "statement": "Fallback mode generated this quiz.", "answer": "True"},
        ]

    # 1) Try OpenAI Chat Completions with JSON mode
    if openai_client:
        try:
            print("[GEN] Using OpenAI Chat Completions (JSON mode)")
            _dbg("[GEN] OpenAI JSON mode")
            system = (
                "You are an expert educational assistant. Return only valid minified JSON."
            )
            user_prompt = (
                "Read the TRANSCRIPT and: "
                "1) Produce a concise, accurate summary in <=150 words. "
                "2) Produce exactly 12 True/False questions strictly grounded in the summary. "
                "Return STRICT JSON with keys 'summary' (string) and 'quiz' (array of 12 objects with 'id' (int), 'statement' (string), 'answer' ('True'|'False')).\n\n"
                f"TRANSCRIPT:\n{text}"
            )
            resp = openai_client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user_prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.2,
            )
            content_text = resp.choices[0].message.content if resp and resp.choices else None
            if not content_text:
                # Retry with gpt-4o
                print("[GEN] Empty content from gpt-4o-mini, retrying with gpt-4o")
                resp2 = openai_client.chat.completions.create(
                    model="gpt-4o",
                    messages=[
                        {"role": "system", "content": system},
                        {"role": "user", "content": user_prompt},
                    ],
                    response_format={"type": "json_object"},
                    temperature=0.2,
                )
                content_text = resp2.choices[0].message.content if resp2 and resp2.choices else None
                if not content_text:
                    raise ValueError("Empty completion content from OpenAI (both models)")
            data = json.loads(content_text)
            _dbg("[GEN] OpenAI success")
            return data.get('summary'), data.get('quiz')
        except Exception as e:
            print(f"[GEN] OpenAI summarization failed, trying Gemini/local: {e}")
            _dbg(f"[GEN] OpenAI failed: {e}")

    # 2) Try Gemini
    if llm_client:
        print("[GEN] Using Gemini content generation")
        _dbg("[GEN] Gemini path")
        prompt = f"""
    You are an expert content analyzer for an educational platform. 
    Analyze the following transcript and perform two tasks:
    
    1. **Summary Generation**: Create a concise, easy-to-read summary of the key points (max 150 words).
    2. **Quiz Generation**: Generate exactly 12 True/False questions based ONLY on the generated summary.

    --- TRANSCRIPT ---
    {transcript}
    --- END TRANSCRIPT ---
    
    Output your response as a single JSON object with two top-level keys: 'summary' (string) and 'quiz' (array of 3 questions following the provided schema).
    """

    # Structured Output Request configuration
        config = g_types.GenerateContentConfig(
        response_mime_type="application/json",
        response_schema=g_types.Schema(
            type=g_types.Type.OBJECT,
            properties={
                "summary": g_types.Schema(type=g_types.Type.STRING, description="The concise summary."),
                "quiz": g_types.Schema(type=g_types.Type.ARRAY, items=g_types.Schema(
                    type=g_types.Type.OBJECT,
                    properties={
                        "id": g_types.Schema(type=g_types.Type.INTEGER),
                        "statement": g_types.Schema(type=g_types.Type.STRING),
                        "answer": g_types.Schema(type=g_types.Type.STRING, description="Must be 'True' or 'False'"),
                    }
                ))
            },
            required=["summary", "quiz"]
        ),
        )

        try:
            response = llm_client.models.generate_content(
                model=model_name,
                contents=[prompt],
                config=config,
            )
            result_json = json.loads(response.text)
            print(f"[GEN] Gemini content generation successful. Summary length: {len(result_json.get('summary'))}, Quiz length: {len(result_json.get('quiz'))}")
            _dbg("[GEN] Gemini success")
            return result_json.get('summary'), result_json.get('quiz')
        except Exception as e:
            print(f"[GEN] Gemini content generation failed: {e}")
            _dbg(f"[GEN] Gemini failed: {e}")

    # 3) Local fallback (simple but grounded)
    print("[GEN] Using local fallback generator")
    _dbg("[GEN] Local fallback path")
    words = text.split()
    summary = " ".join(words[:150]) + ("…" if len(words) > 150 else "")
    print(f"[GEN] Local fallback summary length: {len(summary)}")
    # naive quiz heuristics
    quiz = []
    quiz.append({"id": 1, "statement": "This summary is derived from the provided transcript.", "answer": "True"})
    quiz.append({"id": 2, "statement": "The transcript appears to contain at least 20 words.", "answer": "True" if len(words) >= 20 else "False"})
    quiz.append({"id": 3, "statement": "No sentences were present in the transcript.", "answer": "True" if "." not in text else "False"})
    quiz.append({"id": 4, "statement": "The summary length is less than or equal to 150 words.", "answer": "True"})
    quiz.append({"id": 5, "statement": "The transcript includes numeric digits.", "answer": "True" if any(ch.isdigit() for ch in text) else "False"})
    quiz.append({"id": 6, "statement": "The transcript contains at least one comma.", "answer": "True" if "," in text else "False"})
    quiz.append({"id": 7, "statement": "The transcript contains at least one question mark.", "answer": "True" if "?" in text else "False"})
    quiz.append({"id": 8, "statement": "The transcript contains at least one colon.", "answer": "True" if ":" in text else "False"})
    quiz.append({"id": 9, "statement": "The transcript contains at least one dash or hyphen.", "answer": "True" if "-" in text else "False"})
    quiz.append({"id": 10, "statement": "The transcript length is at least 50 words.", "answer": "True" if len(words) >= 50 else "False"})
    quiz.append({"id": 11, "statement": "The transcript length is at least 100 words.", "answer": "True" if len(words) >= 100 else "False"})
    quiz.append({"id": 12, "statement": "This quiz was generated without using an external LLM.", "answer": "True"})
    print(f"[GEN] Local fallback quiz length: {len(quiz)}")
    return summary, quiz