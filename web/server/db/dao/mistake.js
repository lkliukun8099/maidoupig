/**
 * Mistake DAO：错题 CRUD + 多维筛选 + FTS 检索 + 乐观锁（W-F01/02/04）。
 * profile 隔离：所有查询强制 profileId 过滤（AC-W5）。
 */
import { AppError } from "../../errors.js";
import { toCamel, toCamelRows, nowUtc } from "../index.js";
import { tagsForMistake, tagNamesForMistakes } from "./tag.js";

/** 图片相对路径 → 前端可访问 URL */
function fileUrl(rel) {
  return rel ? `/api/files/${rel}` : null;
}

function decorate(row) {
  const m = toCamel(row);
  m.thumbnailUrl = fileUrl(m.processedImage ?? m.sourceImage);
  m.sourceImageUrl = fileUrl(m.sourceImage);
  m.processedImageUrl = fileUrl(m.processedImage);
  return m;
}

export function createMistake(db, dto) {
  const info = db
    .prepare(
      `INSERT INTO mistake(profile_id, subject_id, source_image, processed_image, ocr_text, ocr_latex,
         ocr_engine, ocr_confidence, student_answer, correct_answer, chapter, question_type, difficulty, source, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      dto.profileId,
      dto.subjectId ?? null,
      dto.sourceImage ?? null,
      dto.processedImage ?? null,
      dto.ocrText ?? null,
      dto.ocrLatex ?? null,
      dto.ocrEngine ?? null,
      dto.ocrConfidence ?? null,
      dto.studentAnswer ?? null,
      dto.correctAnswer ?? null,
      dto.chapter ?? null,
      dto.questionType ?? null,
      dto.difficulty ?? 3,
      dto.source ?? null,
      dto.status ?? "pending_analysis"
    );
  return getMistake(db, info.lastInsertRowid);
}

export function getMistake(db, id) {
  const row = db
    .prepare(
      `SELECT m.*, s.name AS subject_name FROM mistake m
       LEFT JOIN subject s ON s.id = m.subject_id WHERE m.id = ? AND m.deleted = 0`
    )
    .get(id);
  return row ? decorate(row) : null;
}

/** FTS 检索（CJK 兼容：unicode61 不分词中文，MATCH 无结果时回退 LIKE 子串匹配） */
export function searchFts(db, profileId, q) {
  const kw = String(q).trim();
  if (!kw) return null;
  let ids = [];
  try {
    ids = db
      .prepare(
        `SELECT m.id FROM mistake m JOIN mistake_fts f ON f.rowid = m.id
         WHERE mistake_fts MATCH ? AND m.profile_id = ? AND m.deleted = 0`
      )
      .all(`"${kw.replace(/"/g, '""')}"`, profileId)
      .map((r) => r.id);
  } catch {
    ids = [];
  }
  if (ids.length === 0) {
    ids = db
      .prepare("SELECT id FROM mistake WHERE profile_id = ? AND deleted = 0 AND ocr_text LIKE ?")
      .all(profileId, `%${kw}%`)
      .map((r) => r.id);
  }
  return ids;
}

/**
 * 列表查询：{profileId, subjectId?, status?, tagIds?, q?, dateFrom?, dateTo?, page, pageSize, sort}
 * → {items, total, page, pageSize}
 */
export function listMistakes(db, q) {
  const profileId = q.profileId;
  const page = Math.max(1, Number(q.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 20)));
  const where = ["m.profile_id = ?", "m.deleted = 0"];
  const params = [profileId];

  if (q.subjectId) {
    where.push("m.subject_id = ?");
    params.push(Number(q.subjectId));
  }
  if (q.status) {
    where.push("m.status = ?");
    params.push(String(q.status));
  }
  if (q.dateFrom) {
    where.push("m.created_at >= ?");
    params.push(`${q.dateFrom} 00:00:00`);
  }
  if (q.dateTo) {
    where.push("m.created_at <= ?");
    params.push(`${q.dateTo} 23:59:59`);
  }
  if (q.tagIds) {
    const ids = String(q.tagIds).split(",").map(Number).filter(Number.isFinite);
    if (ids.length > 0) {
      where.push(
        `m.id IN (SELECT mistake_id FROM mistake_tag_rel WHERE tag_id IN (${ids.map(() => "?").join(",")}))`
      );
      params.push(...ids);
    }
  }
  if (q.q && String(q.q).trim()) {
    const hitIds = searchFts(db, profileId, q.q);
    if (hitIds && hitIds.length > 0) {
      where.push(`m.id IN (${hitIds.map(() => "?").join(",")})`);
      params.push(...hitIds);
    } else {
      return { items: [], total: 0, page, pageSize };
    }
  }

  const orderBy =
    q.sort === "created_at_asc" ? "m.created_at ASC" : "m.created_at DESC";
  const whereSql = where.join(" AND ");
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM mistake m WHERE ${whereSql}`)
    .get(...params).n;
  const rows = db
    .prepare(
      `SELECT m.id, m.profile_id, m.subject_id, s.name AS subject_name, m.ocr_text, m.chapter,
              m.question_type, m.difficulty, m.status, m.source_image, m.processed_image, m.created_at
       FROM mistake m LEFT JOIN subject s ON s.id = m.subject_id
       WHERE ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize);

  const items = toCamelRows(rows).map((r) => ({
    ...r,
    ocrText: r.ocrText ? String(r.ocrText).slice(0, 120) : null,
    thumbnailUrl: fileUrl(r.processedImage ?? r.sourceImage),
  }));
  const tagMap = tagNamesForMistakes(db, items.map((i) => i.id));
  for (const it of items) it.tags = tagMap.get(it.id) ?? [];
  return { items, total, page, pageSize };
}

const UPDATABLE = [
  "subjectId", "ocrText", "ocrLatex", "ocrEngine", "ocrConfidence",
  "studentAnswer", "correctAnswer", "chapter", "questionType",
  "difficulty", "source", "status", "processedImage",
];
const SNAKE = {
  subjectId: "subject_id", ocrText: "ocr_text", ocrLatex: "ocr_latex",
  ocrEngine: "ocr_engine", ocrConfidence: "ocr_confidence",
  studentAnswer: "student_answer", correctAnswer: "correct_answer",
  chapter: "chapter", questionType: "question_type", difficulty: "difficulty",
  source: "source", status: "status", processedImage: "processed_image",
};

/** 部分更新 + 乐观锁（version 不匹配 → 2004） */
export function updateMistake(db, id, patch, version) {
  const sets = [];
  const params = [];
  for (const key of UPDATABLE) {
    if (patch[key] !== undefined) {
      sets.push(`${SNAKE[key]} = ?`);
      params.push(patch[key]);
    }
  }
  if (sets.length === 0) return getMistake(db, id);
  sets.push("version = version + 1", "updated_at = ?");
  params.push(nowUtc());
  const info = db
    .prepare(`UPDATE mistake SET ${sets.join(", ")} WHERE id = ? AND version = ? AND deleted = 0`)
    .run(...params, id, version);
  if (info.changes === 0) {
    const exists = db.prepare("SELECT id FROM mistake WHERE id = ? AND deleted = 0").get(id);
    if (!exists) throw AppError.notFound(`错题 #${id} 不存在`);
    throw AppError.versionConflict();
  }
  return getMistake(db, id);
}

export function softDeleteMistake(db, id) {
  const info = db
    .prepare("UPDATE mistake SET deleted = 1, updated_at = ? WHERE id = ? AND deleted = 0")
    .run(nowUtc(), id);
  if (info.changes === 0) throw AppError.notFound(`错题 #${id} 不存在`);
}

/** 详情（含归因/变式/标签/复习计划，由各 DAO 组装于路由层亦可，这里聚合） */
export function mistakeDetail(db, id, { attributionDao, variantDao, reviewDao }) {
  const mistake = getMistake(db, id);
  if (!mistake) return null;
  return {
    mistake,
    attributions: attributionDao.listForMistake(db, id),
    variants: variantDao.listForMistake(db, id),
    tags: tagsForMistake(db, id),
    reviewPlans: reviewDao.plansForTarget(db, "mistake", id),
  };
}
