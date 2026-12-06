/**
 * Variant DAO：变式题入库/查询/训练队列（W-F07/08/14）。
 */
import { toCamel, toCamelRows } from "../index.js";

function parseDetail(row) {
  const v = toCamel(row);
  if (typeof v.validateDetail === "string" && v.validateDetail) {
    try {
      v.validateDetail = JSON.parse(v.validateDetail);
    } catch {
      /* 保留原字符串 */
    }
  }
  return v;
}

export function insertVariant(db, dto) {
  const info = db
    .prepare(
      `INSERT INTO variant_question(mistake_id, kg_node_id, content, content_latex, answer, solution,
         difficulty, variant_type, generator_model, validate_status, validate_detail)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      dto.mistakeId,
      dto.kgNodeId ?? null,
      dto.content,
      dto.contentLatex ?? null,
      dto.answer,
      dto.solution ?? null,
      dto.difficulty ?? 3,
      dto.variantType ?? "isomorphic",
      dto.generatorModel ?? null,
      dto.validateStatus ?? "pending",
      dto.validateDetail ? JSON.stringify(dto.validateDetail) : null
    );
  return getVariant(db, info.lastInsertRowid);
}

export function getVariant(db, id) {
  const row = db.prepare("SELECT * FROM variant_question WHERE id = ?").get(id);
  return row ? parseDetail(row) : null;
}

export function listForMistake(db, mistakeId) {
  return db
    .prepare("SELECT * FROM variant_question WHERE mistake_id = ? ORDER BY id DESC")
    .all(mistakeId)
    .map(parseDetail);
}

export function updateValidateStatus(db, id, status, detail) {
  db.prepare("UPDATE variant_question SET validate_status = ?, validate_detail = ? WHERE id = ?").run(
    status,
    detail ? JSON.stringify(detail) : null,
    id
  );
  return getVariant(db, id);
}

/** 今日训练队列：本 profile 校验通过的变式题（新→旧） */
export function trainQueue(db, profileId, limit = 20) {
  return db
    .prepare(
      `SELECT v.* FROM variant_question v
       JOIN mistake m ON m.id = v.mistake_id
       WHERE m.profile_id = ? AND m.deleted = 0 AND v.validate_status IN ('passed','manual_review')
       ORDER BY v.id DESC LIMIT ?`
    )
    .all(profileId, limit)
    .map(parseDetail);
}
