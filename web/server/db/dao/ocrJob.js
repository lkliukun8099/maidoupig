/**
 * OCR Job DAO：视觉识别留痕（W-F03）。
 */
import { toCamel, toCamelRows } from "../index.js";

export function insertOcrJob(db, dto) {
  const info = db
    .prepare(
      `INSERT INTO ocr_job(mistake_id, engine, status, result_text, result_latex, confidence, latency_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      dto.mistakeId ?? null,
      dto.engine,
      dto.status ?? "done",
      dto.resultText ?? null,
      dto.resultLatex ?? null,
      dto.confidence ?? null,
      dto.latencyMs ?? null
    );
  return Number(info.lastInsertRowid);
}

export function listForMistake(db, mistakeId) {
  return toCamelRows(
    db.prepare("SELECT * FROM ocr_job WHERE mistake_id = ? ORDER BY id DESC LIMIT 10").all(mistakeId)
  );
}
