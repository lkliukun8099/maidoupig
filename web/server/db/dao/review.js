/**
 * Review DAO：艾宾浩斯排程存取（W-F13，懒计算无定时器）。
 */
import { toCamel, toCamelRows } from "../index.js";

const DEFAULT_INTERVALS = [1, 3, 7, 15, 30];

export function getIntervals(db, profileId) {
  const row = db.prepare("SELECT intervals FROM review_config WHERE profile_id = ?").get(profileId);
  if (!row) return DEFAULT_INTERVALS;
  try {
    const arr = JSON.parse(row.intervals);
    return Array.isArray(arr) && arr.length > 0 ? arr.map(Number) : DEFAULT_INTERVALS;
  } catch {
    return DEFAULT_INTERVALS;
  }
}

export function setIntervals(db, profileId, intervals) {
  db.prepare(
    `INSERT INTO review_config(profile_id, intervals) VALUES (?, ?)
     ON CONFLICT(profile_id) DO UPDATE SET intervals = excluded.intervals`
  ).run(profileId, JSON.stringify(intervals));
}

/** 排入队列：同一目标已有 pending 计划则更新（去重 pending） */
export function upsertPlan(db, profileId, targetType, targetId, stage, nextDueAt) {
  const existing = db
    .prepare(
      `SELECT id FROM review_plan
       WHERE profile_id = ? AND target_type = ? AND target_id = ? AND status = 'pending'
       ORDER BY id DESC LIMIT 1`
    )
    .get(profileId, targetType, targetId);
  if (existing) {
    db.prepare("UPDATE review_plan SET stage = ?, next_due_at = ? WHERE id = ?").run(
      stage, nextDueAt, existing.id
    );
    return existing.id;
  }
  const info = db
    .prepare(
      `INSERT INTO review_plan(profile_id, target_type, target_id, stage, next_due_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(profileId, targetType, targetId, stage, nextDueAt);
  return Number(info.lastInsertRowid);
}

export function getPlan(db, planId) {
  const row = db.prepare("SELECT * FROM review_plan WHERE id = ?").get(planId);
  return row ? toCamel(row) : null;
}

/** 懒计算到期队列：next_due_at <= now（D-4） */
export function dueToday(db, profileId) {
  return toCamelRows(
    db
      .prepare(
        `SELECT * FROM review_plan
         WHERE profile_id = ? AND status = 'pending' AND next_due_at <= datetime('now')
         ORDER BY next_due_at`
      )
      .all(profileId)
  );
}

export function plansForTarget(db, targetType, targetId) {
  return toCamelRows(
    db
      .prepare(
        "SELECT * FROM review_plan WHERE target_type = ? AND target_id = ? ORDER BY id DESC LIMIT 10"
      )
      .all(targetType, targetId)
  );
}

export function markDone(db, planId) {
  db.prepare("UPDATE review_plan SET status = 'done', completed_at = datetime('now') WHERE id = ?").run(planId);
}

/** 目标展示标题 */
export function targetTitle(db, targetType, targetId) {
  if (targetType === "mistake") {
    const row = db.prepare("SELECT ocr_text FROM mistake WHERE id = ?").get(targetId);
    return row?.ocr_text ? String(row.ocr_text).slice(0, 80) : `错题 #${targetId}`;
  }
  const row = db.prepare("SELECT content FROM variant_question WHERE id = ?").get(targetId);
  return row?.content ? String(row.content).slice(0, 80) : `变式题 #${targetId}`;
}

/** 今日已完成复习数 */
export function completedToday(db, profileId) {
  return db
    .prepare(
      `SELECT COUNT(*) AS n FROM review_plan
       WHERE profile_id = ? AND status = 'done' AND substr(completed_at, 1, 10) = date('now')`
    )
    .get(profileId).n;
}
