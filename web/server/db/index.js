/**
 * 数据库连接管理（better-sqlite3 同步 API + WAL + 单写连接，架构 §2.1/§9-9）。
 * 注意：better-sqlite3 为原生模块，运行时依赖 CI/沙箱环境验证；
 * 单测中对本层做接口隔离（注入内存 mock）。
 */
import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { migrate } from "./migrate.js";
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
    /** @type {import('better-sqlite3').Database | null} */
    this.conn = null;
  }

  get dbPath() {
    return path.join(this.dataDir, "maiduo.sqlite");
  }

  /** 打开/创建数据库并跑迁移 */
  open() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    try {
      this.conn = new Database(this.dbPath);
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
