/**
 * 数据导出（P0，AC-W9）：全量 zip（data.json 全表 + images/ + manifest.json，config 掩码导出）；
 * CSV 导出错题；导入为 P1 桩（501）。
 */
import fs from "node:fs";
import path from "node:path";
import archiver from "archiver";
import { AppError } from "./errors.js";
import { toCamelRows } from "./db/index.js";

const EXPORT_TABLES = [
  "app_meta",
  "profile",
  "subject",
  "kg_node",
  "kg_edge",
  "mistake",
  "tag",
  "mistake_tag_rel",
  "attribution",
  "variant_question",
  "attempt",
  "mastery",
  "mastery_history",
  "review_config",
  "review_plan",
  "ocr_job",
  "call_log",
];

export class Exporter {
  /**
   * @param {import('./db/index.js').Db} db
   * @param {import('./config.js').ConfigStore} config
   */
  constructor(db, config) {
    this.db = db;
    this.config = config;
  }

  /** 全量 zip 流式写出到 res（Key 一律掩码） */
  async fullZip(res) {
    const dataDir = this.config.getDataDir();
    const dump = {};
    for (const t of EXPORT_TABLES) {
      try {
        dump[t] = this.db.raw().prepare(`SELECT * FROM ${t}`).all();
      } catch {
        dump[t] = [];
      }
    }

    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="maiduo-export-${new Date().toISOString().slice(0, 10)}.zip"`
    );

    const archive = archiver("zip", { zlib: { level: 6 } });
    archive.on("error", (err) => {
      if (!res.headersSent) res.status(500).json({ code: 2003, message: "导出失败" });
      else res.destroy(err);
    });
    archive.pipe(res);

    archive.append(JSON.stringify(dump, null, 1), { name: "data.json" });
    archive.append(
      JSON.stringify(
        {
          app: "maiduo-web",
          version: 1,
          exportedAt: new Date().toISOString(),
          tables: EXPORT_TABLES,
          note: "config.json 中 API Key 已掩码导出，恢复时需重新填入",
        },
        null,
        1
      ),
      { name: "manifest.json" }
    );
    // config 掩码导出（架构 §9-3）
    archive.append(JSON.stringify(this.config.getMasked(), null, 1), { name: "config.masked.json" });

    // 图片全量打包
    const uploadsDir = path.join(dataDir, "uploads");
    if (fs.existsSync(uploadsDir)) {
      archive.directory(uploadsDir, "images");
    }
    await archive.finalize();
  }

  /** 错题 CSV（含 BOM，Excel 中文兼容） */
  mistakesCsv(profileId) {
    const rows = this.db
      .raw()
      .prepare(
        `SELECT m.id, s.name AS subject, m.chapter, m.question_type, m.difficulty,
                m.ocr_text, m.student_answer, m.correct_answer, m.status, m.created_at
         FROM mistake m LEFT JOIN subject s ON s.id = m.subject_id
         WHERE m.profile_id = ? AND m.deleted = 0 ORDER BY m.id DESC`
      )
      .all(profileId);
    const esc = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = "ID,学科,章节,题型,难度,题干,学生作答,正确答案,状态,录入时间";
    const lines = rows.map((r) =>
      [
        r.id, r.subject, r.chapter, r.question_type, r.difficulty,
        r.ocr_text, r.student_answer, r.correct_answer, r.status, r.created_at,
      ].map(esc).join(",")
    );
    return "﻿" + [header, ...lines].join("\n");
  }

  /** 存储用量统计（UW-5） */
  storageUsage() {
    const dirSize = (dir) => {
      let total = 0;
      if (!fs.existsSync(dir)) return 0;
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) total += dirSize(p);
        else total += fs.statSync(p).size;
      }
      return total;
    };
    const dataDir = this.config.getDataDir();
    let dbBytes = 0;
    for (const suffix of ["", "-wal", "-shm"]) {
      const p = path.join(dataDir, `maiduo.sqlite${suffix}`);
      if (fs.existsSync(p)) dbBytes += fs.statSync(p).size;
    }
    return {
      dbBytes,
      uploadsBytes: dirSize(path.join(dataDir, "uploads")),
      backupsBytes: dirSize(path.join(dataDir, "backups")),
      warnOverBytes: 500 * 1024 * 1024,
    };
  }
}
