const { Client } = require("@elastic/elasticsearch");

const ES_URL = process.env.ES_URL || "http://localhost:9200";
const INDEX_NAME = "code_snippets";
const INDEX_VERSIONS = "code_snippets_versions";
const MAX_SEARCH_K = 100;

const client = new Client({ node: ES_URL });

async function indexSnippet(doc, id) {
  const opts = {
    index: INDEX_NAME,
    body: doc,
    refresh: true,
  };
  if (id) opts.id = id;
  return client.index(opts);
}

async function saveVersion(snippetId, doc) {
  return client.index({
    index: INDEX_VERSIONS,
    body: {
      snippet_id: snippetId,
      title: doc.title,
      code: doc.code,
      language: doc.language,
      description: doc.description,
      version: doc.version || 1,
      created_at: new Date().toISOString(),
    },
    refresh: true,
  });
}

async function getVersions(snippetId) {
  const res = await client.search({
    index: INDEX_VERSIONS,
    body: {
      query: { term: { snippet_id: snippetId } },
      sort: [{ version: { order: "desc" } }],
      size: 50,
    },
  });
  return res.hits.hits.map((h) => ({ id: h._id, ...h._source }));
}

async function getVersion(id) {
  try {
    const res = await client.get({ index: INDEX_VERSIONS, id });
    return { id: res._id, ...res._source };
  } catch {
    return null;
  }
}

async function getSnippet(id) {
  try {
    const res = await client.get({ index: INDEX_NAME, id });
    return { id: res._id, ...res._source };
  } catch {
    return null;
  }
}

async function searchSnippets({ queryVector, language, keywords, from, size, feedbackBoosts = {} }) {
  const k = Math.min(size + from, MAX_SEARCH_K);

  const filterClauses = [];
  if (language) {
    filterClauses.push({ term: { language } });
  }

  const preFilterClauses = [];
  if (keywords && keywords.trim()) {
    preFilterClauses.push({
      multi_match: {
        query: keywords,
        fields: ["code^3", "title^2", "description"],
        type: "best_fields",
        fuzziness: "AUTO",
      },
    });
  }

  const knnQuery = {
    field: "embedding",
    query_vector: queryVector,
    k,
    num_candidates: Math.min(k * 2, 1000),
    boost: 1.0,
  };

  if (preFilterClauses.length || filterClauses.length) {
    const allFilters = [...filterClauses];
    if (preFilterClauses.length) {
      allFilters.push({ bool: { must: preFilterClauses } });
    }
    knnQuery.filter = { bool: { filter: allFilters } };
  }

  const rescoreBoosts = { ...feedbackBoosts };

  const body = {
    knn: knnQuery,
    from,
    size,
    highlight: {
      fields: {
        code: {
          pre_tags: ["<mark>"],
          post_tags: ["</mark>"],
          fragment_size: 200,
          number_of_fragments: 3,
        },
        description: {
          pre_tags: ["<mark>"],
          post_tags: ["</mark>"],
          fragment_size: 150,
          number_of_fragments: 1,
        },
      },
    },
    _source: ["title", "code", "language", "description", "created_at", "feedback_score", "version"],
  };

  body.rescore = [
    {
      window_size: MAX_SEARCH_K,
      query: {
        rescore_query: {
          script_score: {
            query: { match_all: {} },
            script: {
              source: `
                double base = _score;
                if (params.boosts.containsKey(doc['_id'].value)) {
                  base = base * params.boosts[doc['_id'].value];
                }
                if (doc.containsKey('feedback_score') && doc['feedback_score'].size() > 0) {
                  base = base + doc['feedback_score'].value * 0.3;
                }
                return base;
              `,
              params: { boosts: rescoreBoosts },
            },
          },
        },
        query_weight: 1.0,
        rescore_query_weight: 1.0,
      },
    },
  ];

  return client.search({ index: INDEX_NAME, body });
}

async function findSimilarSnippets(embedding, threshold = 0.95, excludeId = null) {
  const body = {
    knn: {
      field: "embedding",
      query_vector: embedding,
      k: 1,
      num_candidates: 50,
    },
    size: 1,
    _source: ["title", "code", "language"],
  };

  if (excludeId) {
    body.query = {
      bool: {
        must_not: [{ ids: { values: [excludeId] } }],
      },
    };
  }

  const result = await client.search({ index: INDEX_NAME, body });
  if (!result.hits.hits.length) return null;

  const hit = result.hits.hits[0];
  const score = hit._score - 1.0;

  if (score >= threshold) {
    return {
      id: hit._id,
      score,
      ...hit._source,
    };
  }
  return null;
}

async function updateFeedbackScore(id, delta) {
  try {
    await client.update({
      index: INDEX_NAME,
      id,
      body: {
        script: {
          source: `
            if (!ctx._source.containsKey('feedback_score')) {
              ctx._source.feedback_score = 0;
            }
            ctx._source.feedback_score = ctx._source.feedback_score + params.delta;
          `,
          params: { delta },
        },
      },
      refresh: true,
    });
    return true;
  } catch (e) {
    console.error("updateFeedbackScore error:", e.message);
    return false;
  }
}

async function getLanguages() {
  const result = await client.search({
    index: INDEX_NAME,
    body: {
      size: 0,
      aggs: {
        languages: { terms: { field: "language", size: 50 } },
      },
    },
  });
  return result.aggregations.languages.buckets.map((b) => b.key);
}

module.exports = {
  indexSnippet,
  getSnippet,
  saveVersion,
  getVersions,
  getVersion,
  searchSnippets,
  findSimilarSnippets,
  updateFeedbackScore,
  getLanguages,
  client,
  INDEX_NAME,
  INDEX_VERSIONS,
};
