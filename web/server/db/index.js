/**
 * 数据库连接管理（双驱动：better-sqlite3 优先，失败回退 Node 内置 node:sqlite，架构 §2.1/§9-9）。
 * 发布沙箱（npm install scripts 被禁用、外部 registry 不可达）下 better-sqlite3 原生绑定
 * 不可用，自动降级后 DAO 零改动（适配层见 driver.js）。
 */
import path from "node:path";
import fs from "node:fs";
import { migrate } from "./migrate.js";
import { createDatabase } from "./driver.js";
import { AppError } from "../errors.js";

/** snake_case 键 → camelCase（DAO 层统一转换，架构 §9-2） */
export function toCamel(row) {
  if (row === null || row === undefined) return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = v;
  }
  return out;
}

export function toCamelRows(rows) {
  return rows.map(toCamel);
}

/** 当前 UTC 时间，与 SQLite datetime('now') 同格式："YYYY-MM-DD HH:MM:SS" */
export function nowUtc(date = new Date()) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

/** N 天后的 UTC 时间串 */
export function plusDaysUtc(days, from = new Date()) {
  return nowUtc(new Date(from.getTime() + days * 86_400_000));
}

export class Db {
  /** @param {string} dataDir 数据文件夹 */
  constructor(dataDir) {
    this.dataDir = dataDir;
    /** @type {object | null} better-sqlite3 Database 或 BuiltinDatabase 适配器 */
    this.conn = null;
    /** 当前驱动名（better-sqlite3 | node:sqlite），健康检查透出 */
    this.driver = "unknown";
  }

  get dbPath() {
    return path.join(this.dataDir, "maiduo.sqlite");
  }

  /** 打开/创建数据库并跑迁移（驱动自动探测：better-sqlite3 → node:sqlite） */
  open() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    try {
      const { conn, driver } = createDatabase(this.dbPath);
      this.conn = conn;
      this.driver = driver;
      this.conn.pragma("journal_mode = WAL");
      this.conn.pragma("foreign_keys = ON");
      this.conn.pragma("busy_timeout = 3000");
      migrate(this.conn);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw AppError.db("数据库打开失败", String(err?.message ?? err));
    }
    return this.conn;
  }

  /** 切换数据文件夹：关闭旧连接 → 打开新目录（向导②用） */
  reopen(dataDir) {
    this.close();
    this.dataDir = dataDir;
    return this.open();
  }

  close() {
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        /* 忽略关闭异常 */
      }
      this.conn = null;
    }
  }

  /** 获取连接（未打开时抛错） */
  raw() {
    if (!this.conn) throw AppError.db("数据库未打开");
    return this.conn;
  }

  /** 多步写入事务包装（架构 §9-9） */
  transaction(fn) {
    return this.raw().transaction(fn)();
  }

  /** app_meta 读写 */
  getMeta(key) {
    return this.raw().prepare("SELECT value FROM app_meta WHERE key = ?").get(key)?.value ?? null;
  }
  setMeta(key, value) {
    this.raw()
      .prepare(
        "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(key, String(value));
  }
}
