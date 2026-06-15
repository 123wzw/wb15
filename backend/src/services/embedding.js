const EMBEDDING_URL = process.env.EMBEDDING_URL || "http://localhost:8000";

async function getEmbeddings(texts) {
  const res = await fetch(`${EMBEDDING_URL}/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texts }),
  });
  if (!res.ok) {
    throw new Error(`Embedding service error: ${res.status}`);
  }
  const data = await res.json();
  return data.embeddings;
}

async function checkHealth() {
  const res = await fetch(`${EMBEDDING_URL}/health`);
  if (!res.ok) return false;
  const data = await res.json();
  return data.status === "ok";
}

module.exports = { getEmbeddings, checkHealth };
