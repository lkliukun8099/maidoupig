/**
 * Mastery DAO：EMA 掌握度存取 + 历史快照 + 报告聚合（W-F12）。
 */
import { toCamel, toCamelRows, nowUtc } from "../index.js";
import { nodePath } from "./kg.js";

export function getMastery(db, profileId, kgNodeId) {
  const row = db
    .prepare("SELECT * FROM mastery WHERE profile_id = ? AND kg_node_id = ?")
    .get(profileId, kgNodeId);
  return row ? toCamel(row) : null;
}

export function upsertScore(db, profileId, kgNodeId, score, isCorrect) {
  db.prepare(
    `INSERT INTO mastery(profile_id, kg_node_id, score, attempts, correct, last_assessed_at)
     VALUES (?, ?, ?, 1, ?, ?)
     ON CONFLICT(profile_id, kg_node_id) DO UPDATE SET
       score = excluded.score,
       attempts = attempts + 1,
       correct = correct + excluded.correct,
       last_assessed_at = excluded.last_assessed_at`
  ).run(profileId, kgNodeId, score, isCorrect ? 1 : 0, nowUtc());
  return getMastery(db, profileId, kgNodeId);
}

export function recordHistory(db, profileId, kgNodeId, score) {
  db.prepare(
    "INSERT INTO mastery_history(profile_id, kg_node_id, score) VALUES (?, ?, ?)"
  ).run(profileId, kgNodeId, score);
}

/** 热力图：掌握度 <1 或有过作答的节点（薄弱优先） */
export function heatmap(db, profileId) {
  const rows = db
    .prepare(
      `SELECT m.kg_node_id, n.name, m.score, m.attempts
       FROM mastery m JOIN kg_node n ON n.id = m.kg_node_id
       WHERE m.profile_id = ? ORDER BY m.score ASC, m.attempts DESC LIMIT 60`
    )
    .all(profileId);
  return rows.map((r) => ({
    kgNodeId: r.kg_node_id,
    nodeName: r.name,
    nodePath: nodePath(db, r.kg_node_id),
    score: r.score,
    attempts: r.attempts,
  }));
}

/** 掌握度曲线：近 N 天每日平均（按历史快照末日值平均） */
export function curve(db, profileId, days) {
  const rows = db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS date, AVG(score) AS avg_score
       FROM mastery_history
       WHERE profile_id = ? AND created_at >= datetime('now', ?)
       GROUP BY date ORDER BY date`
    )
    .all(profileId, `-${days} days`);
  return rows.map((r) => ({ date: r.date, avgScore: r.avg_score }));
}

/** 错因分布 Top 20（按 profile 隔离） */
export function causeDistribution(db, profileId) {
  return db
    .prepare(
      `SELECT a.cause_label AS causeLabel, COUNT(*) AS count
       FROM attribution a JOIN mistake m ON m.id = a.mistake_id
       WHERE m.profile_id = ? AND m.deleted = 0 AND a.is_active = 1
       GROUP BY a.cause_label ORDER BY count DESC LIMIT 20`
    )
    .all(profileId)
    .map((r) => ({ causeLabel: r.causeLabel, count: r.count }));
}

export function historyForNode(db, profileId, kgNodeId, limit = 100) {
  return toCamelRows(
    db
      .prepare(
        "SELECT * FROM mastery_history WHERE profile_id = ? AND kg_node_id = ? ORDER BY id DESC LIMIT ?"
      )
      .all(profileId, kgNodeId, limit)
  );
}
