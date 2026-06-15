const express = require("express");
const {
  indexSnippet,
  getSnippet,
  saveVersion,
  getVersions,
  getVersion,
  searchSnippets,
  findSimilarSnippets,
  updateFeedbackScore,
  getLanguages,
  client: esClient,
  INDEX_VERSIONS,
} = require("../services/elasticsearch");
const { getEmbeddings } = require("../services/embedding");
const { detectLanguage } = require("../services/languageDetector");
const { addFeedback, getFeedbackForSnippet, getBoostsForQuery } = require("../services/feedbackDb");

const router = express.Router();
const DEDUP_THRESHOLD = 0.95;

router.get("/search", async (req, res) => {
  try {
    const { q, language, keywords, page = "1", size = "10" } = req.query;
    if (!q) {
      return res.status(400).json({ error: "query parameter 'q' is required" });
    }

    const pageNum = Math.max(1, parseInt(page, 10));
    const sizeNum = Math.min(50, Math.max(1, parseInt(size, 10)));
    const from = (pageNum - 1) * sizeNum;

    const [queryVector] = await getEmbeddings([q]);

    const feedbackBoosts = getBoostsForQuery(q);

    const result = await searchSnippets({
      queryVector,
      language: language || null,
      keywords: keywords || null,
      from,
      size: sizeNum,
      feedbackBoosts,
    });

    const hits = result.hits.hits.map((hit) => ({
      id: hit._id,
      score: hit._score,
      ...hit._source,
      highlight: hit.highlight || {},
    }));

    res.json({
      total: Math.min(result.hits.total.value, 10000),
      page: pageNum,
      size: sizeNum,
      results: hits,
    });
  } catch (err) {
    console.error("Search error:", err.message);
    res.status(500).json({ error: "Search failed" });
  }
});

router.get("/languages", async (_req, res) => {
  try {
    const languages = await getLanguages();
    res.json({ languages });
  } catch (err) {
    console.error("Languages error:", err.message);
    res.status(500).json({ error: "Failed to fetch languages" });
  }
});

router.post("/", async (req, res) => {
  try {
    let { title, code, language, description } = req.body;
    if (!code) {
      return res.status(400).json({ error: "code is required" });
    }

    if (!language) {
      language = detectLanguage(code);
    }

    const embedText = [title, description, code].filter(Boolean).join(" ");
    const [embedding] = await getEmbeddings([embedText]);

    const duplicate = await findSimilarSnippets(embedding, DEDUP_THRESHOLD);
    if (duplicate) {
      return res.status(409).json({
        error: "Duplicate snippet",
        message: `Found similar snippet with similarity ${duplicate.score.toFixed(3)}`,
        duplicate: {
          id: duplicate.id,
          title: duplicate.title,
          language: duplicate.language,
          code: duplicate.code,
        },
      });
    }

    const doc = {
      title: title || "",
      code,
      language,
      description: description || "",
      embedding,
      feedback_score: 0,
      version: 1,
      created_at: new Date().toISOString(),
    };

    const result = await indexSnippet(doc);
    res.status(201).json({ id: result._id, result: "created", language, version: 1, language_detected: !req.body.language });
  } catch (err) {
    console.error("Upload error:", err.message);
    res.status(500).json({ error: "Failed to upload snippet" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const snippet = await getSnippet(req.params.id);
    if (!snippet) {
      return res.status(404).json({ error: "Snippet not found" });
    }
    const feedback = getFeedbackForSnippet(req.params.id);
    res.json({ ...snippet, feedback });
  } catch (err) {
    console.error("Get snippet error:", err.message);
    res.status(500).json({ error: "Failed to get snippet" });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { title, code, language, description } = req.body;

    const existing = await getSnippet(id);
    if (!existing) {
      return res.status(404).json({ error: "Snippet not found" });
    }

    await saveVersion(id, {
      title: existing.title,
      code: existing.code,
      language: existing.language,
      description: existing.description,
      version: existing.version || 1,
    });

    const newVersion = (existing.version || 1) + 1;
    const newLang = language || existing.language;
    const newTitle = title !== undefined ? title : existing.title;
    const newDesc = description !== undefined ? description : existing.description;
    const newCode = code || existing.code;

    const embedText = [newTitle, newDesc, newCode].filter(Boolean).join(" ");
    const [embedding] = await getEmbeddings([embedText]);

    const doc = {
      title: newTitle,
      code: newCode,
      language: newLang,
      description: newDesc,
      embedding,
      feedback_score: existing.feedback_score || 0,
      version: newVersion,
      created_at: existing.created_at,
    };

    await indexSnippet(doc, id);
    res.json({ id, result: "updated", version: newVersion });
  } catch (err) {
    console.error("Update error:", err.message);
    res.status(500).json({ error: "Failed to update snippet" });
  }
});

router.get("/:id/versions", async (req, res) => {
  try {
    const { id } = req.params;
    const versions = await getVersions(id);
    res.json({ snippet_id: id, versions });
  } catch (err) {
    console.error("Versions error:", err.message);
    res.status(500).json({ error: "Failed to fetch versions" });
  }
});

router.post("/:id/feedback", async (req, res) => {
  try {
    const { id } = req.params;
    const { feedback_type, query_text } = req.body;

    if (!["like", "dislike"].includes(feedback_type)) {
      return res.status(400).json({ error: "feedback_type must be 'like' or 'dislike'" });
    }

    const existing = await getSnippet(id);
    if (!existing) {
      return res.status(404).json({ error: "Snippet not found" });
    }

    addFeedback({
      snippetId: id,
      queryText: query_text || "",
      feedbackType: feedback_type,
    });

    const delta = feedback_type === "like" ? 1 : -1;
    await updateFeedbackScore(id, delta);

    res.json({ id, feedback_type, result: "recorded" });
  } catch (err) {
    console.error("Feedback error:", err.message);
    res.status(500).json({ error: "Failed to record feedback" });
  }
});

router.post("/:id/rollback", async (req, res) => {
  try {
    const { id } = req.params;
    const { version } = req.body;
    if (!version) {
      return res.status(400).json({ error: "version is required" });
    }

    const existing = await getSnippet(id);
    if (!existing) {
      return res.status(404).json({ error: "Snippet not found" });
    }

    await saveVersion(id, {
      title: existing.title,
      code: existing.code,
      language: existing.language,
      description: existing.description,
      version: existing.version || 1,
    });

    const esRes = await esClient.search({
      index: INDEX_VERSIONS,
      body: {
        query: {
          bool: {
            must: [
              { term: { snippet_id: id } },
              { term: { version } },
            ],
          },
        },
        size: 1,
      },
    });

    if (!esRes.hits.hits.length) {
      return res.status(404).json({ error: `Version ${version} not found` });
    }

    const target = esRes.hits.hits[0]._source;

    const embedText = [target.title, target.description, target.code].filter(Boolean).join(" ");
    const [embedding] = await getEmbeddings([embedText]);

    const doc = {
      title: target.title,
      code: target.code,
      language: target.language,
      description: target.description,
      embedding,
      feedback_score: existing.feedback_score || 0,
      version: (existing.version || 1) + 1,
      created_at: existing.created_at,
    };

    await indexSnippet(doc, id);
    res.json({ id, result: "rolled back", rolled_to_version: version, new_version: doc.version });
  } catch (err) {
    console.error("Rollback error:", err.message);
    res.status(500).json({ error: "Failed to rollback snippet" });
  }
});

module.exports = router;
