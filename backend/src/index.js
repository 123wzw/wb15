const express = require("express");
const cors = require("cors");
const path = require("path");
const snippetsRouter = require("./routes/snippets");
const { checkHealth: embeddingHealth } = require("./services/embedding");
const { client: esClient, INDEX_NAME } = require("./services/elasticsearch");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.use(express.static(path.join(__dirname, "../../frontend")));

app.use("/api/snippets", snippetsRouter);

app.get("/api/health", async (_req, res) => {
  const embeddingOk = await embeddingHealth().catch(() => false);
  let esOk = false;
  try {
    const r = await esClient.ping();
    esOk = r?.meta?.status === 200;
  } catch {
    esOk = false;
  }
  res.json({ elasticsearch: esOk, embedding: embeddingOk });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
