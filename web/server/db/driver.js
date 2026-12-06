/**
 * DB 双驱动加载器（发布环境适配）：
 * - 优先 better-sqlite3（本地开发，性能与功能完整）
 * - 失败/被禁用时回退 Node 22 内置 node:sqlite（DatabaseSync，零原生依赖，发布沙箱可用）
 * - 环境变量 MAIDUO_DB_DRIVER=better|builtin 可强制指定（默认 auto）
 *
 * BuiltinAdapter 将 DatabaseSync 适配为 better-sqlite3 兼容接口（DAO 零改动）：
 *   pragma(p) → exec("PRAGMA ...")；transaction(fn) → BEGIN IMMEDIATE/COMMIT/ROLLBACK；
 *   prepare().run/get/all 同名；run() 返回值归一化为 Number（node:sqlite 可能返回 BigInt）；
 *   backup(dest) → VACUUM INTO（better-sqlite3 原生 backup 的等价替代）。
 */
import { createRequire } from "node:module";
import { logLine } from "../utils/pii.js";

const require_ = createRequire(import.meta.url);

/** node:sqlite StatementSync → better-sqlite3 Statement 兼容包装 */
class BuiltinStatement {
  constructor(stmt) {
    this.stmt = stmt;
  }

  run(...params) {
    const r = this.stmt.run(...params);
    // node:sqlite 的 changes/lastInsertRowid 可能为 BigInt，统一归一化为 Number（id 远小于 2^53）
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  get(...params) {
    return this.stmt.get(...params);
  }

  all(...params) {
    return this.stmt.all(...params);
  }
}

/** node:sqlite DatabaseSync → better-sqlite3 Database 兼容包装 */
class BuiltinDatabase {
  constructor(db) {
    this.db = db;
    this.driver = "node:sqlite";
    this._txDepth = 0;
  }

  exec(sql) {
    return this.db.exec(sql);
  }

  /** better-sqlite3 的 .pragma("journal_mode = WAL") → PRAGMA 语句 */
  pragma(statement) {
    return this.db.exec(`PRAGMA ${statement}`);
  }

  prepare(sql) {
    return new BuiltinStatement(this.db.prepare(sql));
  }

  /**
   * better-sqlite3 的 .transaction(fn)：返回可调用函数。
   * 嵌套调用按 better-sqlite3 语义降级为 SAVEPOINT（onboarding.complete → importSeed 即嵌套场景）。
   */
  transaction(fn) {
    return (...args) => {
      const depth = this._txDepth;
      const sp = `maiduo_sp_${depth}`;
      this._txDepth++;
      try {
        this.db.exec(depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${sp}`);
        const result = fn(...args);
        this.db.exec(depth === 0 ? "COMMIT" : `RELEASE ${sp}`);
        return result;
      } catch (err) {
        try {
          this.db.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
        } catch {
          /* 连接已坏时忽略回滚异常 */
        }
        throw err;
      } finally {
        this._txDepth--;
      }
    };
  }

  /** better-sqlite3 的在线备份 API 在 node:sqlite 不存在 → VACUUM INTO 等价实现 */
  backup(destPath) {
    const safe = String(destPath).replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${safe}'`);
    return Promise.resolve();
  }

  close() {
    this.db.close();
  }
}

/**
 * 创建数据库连接（自动探测/强制指定）。
 * @param {string} dbPath
 * @returns {{ conn: object, driver: 'better-sqlite3' | 'node:sqlite' }}
 */
export function createDatabase(dbPath) {
  const pref = (process.env.MAIDUO_DB_DRIVER ?? "auto").toLowerCase();

  if (pref !== "builtin") {
    try {
      const BetterSqlite3 = require_("better-sqlite3");
      return { conn: new BetterSqlite3(dbPath), driver: "better-sqlite3" };
    } catch (err) {
      if (pref === "better") throw err;
      logLine("info", "better-sqlite3 不可用，回退 node:sqlite 内置驱动", {
        reason: String(err?.message ?? err).split("\n")[0],
      });
    }
  }

  // Node ≥22.13 起 node:sqlite 免 flag（仅 ExperimentalWarning）；require 内置模块保持同步加载
  const { DatabaseSync } = require_("node:sqlite");
  return { conn: new BuiltinDatabase(new DatabaseSync(dbPath)), driver: "node:sqlite" };
}
