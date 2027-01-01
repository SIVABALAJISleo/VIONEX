from fastapi import FastAPI
from pydantic import BaseModel
import hashlib
import math
from typing import List

app = FastAPI(title="HYPER STREAM AI Engine", version="1.0.0")


class EmbedRequest(BaseModel):
    text: str


class ChurnRequest(BaseModel):
    inactivity_days: int
    unfinished_series_count: int
    failed_payments: int


def deterministic_384_embedding(text: str) -> List[float]:
    """Lightweight CPU-friendly deterministic 384-dim embedding fallback when ONNX model is not mounted."""
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    vec = []
    for i in range(384):
        b = digest[i % len(digest)]
        val = ((b / 255.0) * 2.0) - 1.0
        vec.append(val)
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [round(x / norm, 6) for x in vec]


@app.get("/health")
def health():
    return {"status": "ok", "service": "hyper-stream-ai-engine"}


@app.post("/v1/embed")
def embed_text(req: EmbedRequest):
    return {"dimensions": 384, "embedding": deterministic_384_embedding(req.text)}


@app.post("/v1/churn-score")
def compute_churn_score(req: ChurnRequest):
    raw = (req.inactivity_days * 0.03) + (req.unfinished_series_count * 0.05) + (req.failed_payments * 0.25)
    score = min(1.0, max(0.0, round(raw, 4)))
    return {
        "churn_risk_score": score,
        "trigger_winback": score >= 0.65,
    }
