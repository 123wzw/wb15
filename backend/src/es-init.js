const { Client } = require("@elastic/elasticsearch");

const ES_URL = process.env.ES_URL || "http://localhost:9200";
const INDEX_NAME = "code_snippets";
const INDEX_VERSIONS = "code_snippets_versions";

const client = new Client({ node: ES_URL });

async function createIndex(name, mappings) {
  const exists = await client.indices.exists({ index: name });
  if (exists) {
    console.log(`Index "${name}" already exists, deleting...`);
    await client.indices.delete({ index: name });
  }
  await client.indices.create({
    index: name,
    body: {
      settings: {
        number_of_shards: 1,
        number_of_replicas: 0,
      },
      mappings,
    },
  });
  console.log(`Index "${name}" created.`);
}

async function initAll() {
  await createIndex(INDEX_NAME, {
    properties: {
      title: { type: "text" },
      code: { type: "text" },
      language: { type: "keyword" },
      description: { type: "text" },
      embedding: {
        type: "dense_vector",
        dims: 384,
        index: true,
        similarity: "cosine",
        index_options: {
          type: "hnsw",
          m: 16,
          ef_construction: 100,
        },
      },
      feedback_score: { type: "float" },
      version: { type: "integer" },
      created_at: { type: "date" },
    },
  });

  await createIndex(INDEX_VERSIONS, {
    properties: {
      snippet_id: { type: "keyword" },
      title: { type: "text" },
      code: { type: "text" },
      language: { type: "keyword" },
      description: { type: "text" },
      version: { type: "integer" },
      created_at: { type: "date" },
    },
  });

  console.log("All indices initialized.");
}

initAll().catch((err) => {
  console.error("Failed to init indices:", err.message);
  process.exit(1);
});
