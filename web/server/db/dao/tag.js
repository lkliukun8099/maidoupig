/**
 * Tag DAO：标签与错题-标签关联（F-05）。
 */
import { toCamel, toCamelRows } from "../index.js";

export function listTags(db, profileId) {
  return toCamelRows(
    db.prepare("SELECT * FROM tag WHERE profile_id = ? ORDER BY name").all(profileId)
  );
}

export function createTag(db, profileId, name, color = null) {
  const info = db
    .prepare("INSERT INTO tag(profile_id, name, color) VALUES (?, ?, ?) ON CONFLICT(profile_id, name) DO NOTHING")
    .run(profileId, name, color);
  if (info.changes === 0) {
    return db.prepare("SELECT id FROM tag WHERE profile_id = ? AND name = ?").get(profileId, name).id;
  }
  return Number(info.lastInsertRowid);
}

export function tagsForMistake(db, mistakeId) {
  return toCamelRows(
    db
      .prepare(
        `SELECT t.* FROM tag t JOIN mistake_tag_rel r ON r.tag_id = t.id WHERE r.mistake_id = ? ORDER BY t.name`
      )
      .all(mistakeId)
  );
}

/** 批量取标签名（列表摘要用）：mistakeId → string[] */
export function tagNamesForMistakes(db, mistakeIds) {
  const map = new Map(mistakeIds.map((id) => [id, []]));
  if (mistakeIds.length === 0) return map;
  const placeholders = mistakeIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT r.mistake_id AS mid, t.name FROM mistake_tag_rel r JOIN tag t ON t.id = r.tag_id
       WHERE r.mistake_id IN (${placeholders})`
    )
    .all(...mistakeIds);
  for (const r of rows) map.get(r.mid)?.push(r.name);
  return map;
}

export function setMistakeTags(db, mistakeId, tagIds) {
  db.transaction(() => {
    db.prepare("DELETE FROM mistake_tag_rel WHERE mistake_id = ?").run(mistakeId);
    const ins = db.prepare("INSERT OR IGNORE INTO mistake_tag_rel(mistake_id, tag_id) VALUES (?, ?)");
    for (const tid of tagIds) ins.run(mistakeId, tid);
  })();
}
