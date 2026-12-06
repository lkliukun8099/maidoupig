/**
 * 轻量版本化迁移器（架构 §3.3）：app_meta.schema_version 记录版本，
 * 迁移数组按序在事务中执行，失败报 2002。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "../errors.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_VERSION = 1;

/** 探测当前 SQLite 运行时是否编译了 FTS5 */
function fts5Available(db) {
  try {
    return Boolean(db.prepare("SELECT sqlite_compileoption_used('ENABLE_FTS5') AS x").get()?.x);
  } catch {
    return false;
  }
}

/** v1：执行 schema.sql + FTS5 扩展（探测降级）+ 写入学科种子 */
function upV1(db) {
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf-8");
  db.exec(sql);
  if (fts5Available(db)) {
    db.exec(fs.readFileSync(path.join(__dirname, "schema-fts.sql"), "utf-8"));
  }
  const insert = db.prepare("INSERT OR IGNORE INTO subject(id, code, name) VALUES (?, ?, ?)");
  insert.run(1, "math", "数学");
  insert.run(2, "physics", "物理");
  insert.run(3, "chemistry", "化学");
  insert.run(4, "english", "英语");
}

const MIGRATIONS = [{ v: 1, up: upV1 }];

/**
 * 执行全部待迁移版本。
 * @param {import('better-sqlite3').Database} db
 */
export function migrate(db) {
  // 全新库上 app_meta 尚不存在，先探测再读版本
  const hasMeta = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'app_meta'")
    .get();
  let current = 0;
  if (hasMeta) {
    current = Number(
      db.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").get()?.value ?? 0
    );
  }
  for (const m of MIGRATIONS) {
    if (m.v <= current) continue;
    try {
      db.transaction(() => {
        m.up(db);
        // app_meta 由本迁移创建，必须在 up 之后 prepare（新库 prepare 即校验表存在性）
        db.prepare(
          "INSERT INTO app_meta(key, value) VALUES('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
        ).run(String(m.v));
      })();
      current = m.v;
    } catch (err) {
      throw AppError.migrate(`迁移到 schema v${m.v} 失败`, String(err?.message ?? err));
    }
  }
  return current;
}
