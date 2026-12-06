/**
 * Call Log DAO：成本计量 + 脱敏日志（Key/内容不落盘，仅存 request_hash）。
 */
import { toCamelRows } from "../index.js";

export function insertCallLog(db, entry) {
  db.prepare(
    `INSERT INTO call_log(provider, model, task_type, tokens_in, tokens_out, cost_cny,
       latency_ms, status, error_code, request_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.provider,
    entry.model,
    entry.taskType,
    entry.tokensIn ?? 0,
    entry.tokensOut ?? 0,
    entry.costCny ?? 0,
    entry.latencyMs ?? null,
    entry.status,
    entry.errorCode ?? null,
    entry.requestHash ?? null
  );
}

/** 成本统计（P1 预留，数据已落库） */
export function costStats(db, rangeDays = 30) {
  const since = `-${rangeDays} days`;
  const byProvider = db
    .prepare(
      `SELECT provider, SUM(cost_cny) AS costCny, COUNT(*) AS calls
       FROM call_log WHERE created_at >= datetime('now', ?) GROUP BY provider ORDER BY costCny DESC`
    )
    .all(since);
  const byDay = db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS date, SUM(cost_cny) AS costCny, COUNT(*) AS calls
       FROM call_log WHERE created_at >= datetime('now', ?) GROUP BY date ORDER BY date`
    )
    .all(since);
  const total = db
    .prepare(
      `SELECT COALESCE(SUM(cost_cny),0) AS totalCny, COUNT(*) AS calls,
              COALESCE(SUM(tokens_in),0) AS tokensIn, COALESCE(SUM(tokens_out),0) AS tokensOut
       FROM call_log WHERE created_at >= datetime('now', ?)`
    )
    .get(since);
  const recentLogs = toCamelRows(
    db.prepare("SELECT * FROM call_log ORDER BY id DESC LIMIT 50").all()
  );
  return {
    totalCny: total.totalCny,
    totalCalls: total.calls,
    totalTokensIn: total.tokensIn,
    totalTokensOut: total.tokensOut,
    byProvider,
    byDay,
    recentLogs,
  };
}
