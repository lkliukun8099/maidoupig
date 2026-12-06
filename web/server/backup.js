/**
 * 备份服务（W-F10，架构 §3.3）：写请求结束懒检查，每日 1 份滚动保留 7 份。
 * 沙箱无定时器，全靠写操作触发。
 */
import fs from "node:fs";
import path from "node:path";
import { AppError } from "./errors.js";
import { logLine } from "./utils/pii.js";

const KEEP = 7;

export class BackupService {
  /**
   * @param {import('./db/index.js').Db} db
   * @param {() => string} getDataDir
   */
  constructor(db, getDataDir) {
    this.db = db;
    this.getDataDir = getDataDir;
  }

  get backupDir() {
    return path.join(this.getDataDir(), "backups");
  }

  /** 写操作后懒触发：今天还没备份过则执行（失败不阻断业务写） */
  async maybeRunDaily() {
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (this.db.getMeta("last_backup_date") === today) return null;
      const file = await this.runNow();
      this.db.setMeta("last_backup_date", today);
      return file;
    } catch (err) {
      logLine("error", "每日备份失败", { error: String(err?.message ?? err) });
      return null;
    }
  }

  /** 立即备份：SQLite 在线备份 API 复制 DB → backups/maiduo-YYYYMMDD-HHmmss.sqlite */
  async runNow() {
    const dir = this.backupDir;
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const file = path.join(dir, `maiduo-${stamp}.sqlite`);
    try {
      await this.db.raw().backup(file);
    } catch (err) {
      // 兜底：直接复制主文件（WAL 模式下可能丢未 checkpoint 数据，仅作降级手段）
      try {
        fs.copyFileSync(this.db.dbPath, file);
      } catch (e2) {
        throw AppError.backup("备份失败", String(e2?.message ?? e2));
      }
    }
    this.prune();
    return file;
  }

  /** 滚动删除，仅保留最新 KEEP 份 */
  prune() {
    const files = this.list();
    for (const f of files.slice(KEEP)) {
      try {
        fs.unlinkSync(path.join(this.backupDir, f.file));
      } catch {
        /* 忽略 */
      }
    }
  }

  /** 列出备份（新→旧）。契约字段 {file, size, createdAt}，不返回服务器绝对路径 */
  list() {
    const dir = this.backupDir;
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".sqlite"))
      .map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return { file: f, size: st.size, createdAt: st.mtime.toISOString() };
      })
      .sort((a, b) => b.file.localeCompare(a.file));
  }
}
