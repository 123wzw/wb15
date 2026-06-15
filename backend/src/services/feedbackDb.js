const Database = require("better-sqlite3");
const path = require("path");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "../../data.db");

let db;

function initDb() {
  if (db) return db;
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      snippet_id TEXT NOT NULL,
      query_text TEXT NOT NULL,
      feedback_type TEXT NOT NULL CHECK (feedback_type IN ('like', 'dislike')),
      user_id TEXT DEFAULT 'anonymous',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_snippet ON feedback(snippet_id);
    CREATE INDEX IF NOT EXISTS idx_feedback_query ON feedback(query_text);
  `);
  return db;
}

function addFeedback({ snippetId, queryText, feedbackType, userId = "anonymous" }) {
  const d = initDb();
  const info = d
    .prepare(
      `INSERT INTO feedback (snippet_id, query_text, feedback_type, user_id, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(snippetId, queryText, feedbackType, userId, new Date().toISOString());
  return info.lastInsertRowid;
}

function getPositiveFeedback(queryText, limit = 20) {
  const d = initDb();
  const rows = d
    .prepare(
      `SELECT snippet_id, COUNT(*) as cnt
       FROM feedback
       WHERE feedback_type = 'like' AND query_text = ?
       GROUP BY snippet_id
       ORDER BY cnt DESC
       LIMIT ?`
    )
    .all(queryText, limit);
  return rows.map((r) => ({ snippet_id: r.snippet_id, count: r.cnt }));
}

function getFeedbackForSnippet(snippetId) {
  const d = initDb();
  const rows = d
    .prepare(
      `SELECT feedback_type, COUNT(*) as cnt
       FROM feedback
       WHERE snippet_id = ?
       GROUP BY feedback_type`
    )
    .all(snippetId);
  const result = { like: 0, dislike: 0 };
  for (const r of rows) {
    result[r.feedback_type] = r.cnt;
  }
  return result;
}

function getBoostsForQuery(queryText) {
  const positives = getPositiveFeedback(queryText);
  const boosts = {};
  for (const p of positives) {
    boosts[p.snippet_id] = 1 + Math.min(1, 0.1 * p.count + 1.0);
  }
  return boosts;
}

module.exports = { initDb, addFeedback, getPositiveFeedback, getFeedbackForSnippet, getBoostsForQuery };
