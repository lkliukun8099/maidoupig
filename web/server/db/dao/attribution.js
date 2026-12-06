/**
 * Attribution DAO：归因插入/激活/取代（W-F05，无 conflict 流程但双版本保留）。
 */
import { toCamel, toCamelRows } from "../index.js";

/** 附加三级知识路径名称 */
function withKgPath(db, row) {
  const a = toCamel(row);
  a.isActive = Boolean(a.isActive);
  a.kgPath = [];
  if (a.kgNodeId) {
    const names = [];
    let cur = db.prepare("SELECT id, parent_id, name FROM kg_node WHERE id = ?").get(a.kgNodeId);
    let guard = 0;
    while (cur && guard++ < 5) {
      names.unshift(cur.name);
      cur = cur.parent_id
        ? db.prepare("SELECT id, parent_id, name FROM kg_node WHERE id = ?").get(cur.parent_id)
        : null;
    }
    a.kgPath = names;
  }
  return a;
}

export function insertAttribution(db, dto) {
  const info = db
    .prepare(
      `INSERT INTO attribution(mistake_id, origin, engine, cause_label, cause_detail, kg_node_id, confidence, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      dto.mistakeId,
      dto.origin,
      dto.engine,
      dto.causeLabel,
      dto.causeDetail ?? null,
      dto.kgNodeId ?? null,
      dto.confidence ?? 0,
      dto.isActive === false ? 0 : 1
    );
  return withKgPath(db, db.prepare("SELECT * FROM attribution WHERE id = ?").get(info.lastInsertRowid));
}

export function listForMistake(db, mistakeId) {
  return db
    .prepare("SELECT * FROM attribution WHERE mistake_id = ? ORDER BY id DESC")
    .all(mistakeId)
    .map((r) => withKgPath(db, r));
}

export function activeForMistake(db, mistakeId) {
  const row = db
    .prepare("SELECT * FROM attribution WHERE mistake_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1")
    .get(mistakeId);
  return row ? withKgPath(db, row) : null;
}

/** 旧归因失效并指向新归因（双版本永久保留） */
export function supersede(db, oldId, newId) {
  db.prepare("UPDATE attribution SET is_active = 0, superseded_by = ? WHERE id = ?").run(newId, oldId);
}

export function getAttribution(db, id) {
  const row = db.prepare("SELECT * FROM attribution WHERE id = ?").get(id);
  return row ? withKgPath(db, row) : null;
}
