from fastapi import FastAPI
from pydantic import BaseModel
from sentence_transformers import SentenceTransformer
from typing import List

app = FastAPI(title="Embedding Service")

model = SentenceTransformer("all-MiniLM-L6-v2")
DIMENSION = 384


class EmbedRequest(BaseModel):
    texts: List[str]


class EmbedResponse(BaseModel):
    embeddings: List[List[float]]
    dimension: int


@app.post("/embed", response_model=EmbedResponse)
def embed(req: EmbedRequest):
    vectors = model.encode(req.texts, normalize_embeddings=True)
    return EmbedResponse(
        embeddings=vectors.tolist(),
        dimension=DIMENSION,
    )


@app.get("/health")
def health():
    return {"status": "ok", "model": "all-MiniLM-L6-v2", "dimension": DIMENSION}
