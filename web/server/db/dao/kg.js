/**
 * KG DAO：知识图谱树/搜索/按编码定位 + 苏教版数学种子导入（W-F06）。
 */
import { toCamel, toCamelRows } from "../index.js";

export function tree(db, subjectId) {
  const rows = toCamelRows(
    db.prepare("SELECT * FROM kg_node WHERE subject_id = ? ORDER BY code").all(subjectId)
  );
  const byId = new Map(rows.map((n) => [n.id, { ...n, children: [] }]));
  const roots = [];
  for (const n of byId.values()) {
    if (n.parentId && byId.has(n.parentId)) byId.get(n.parentId).children.push(n);
    else roots.push(n);
  }
  return { subjectId: Number(subjectId), roots };
}

export function search(db, subjectId, keyword) {
  return toCamelRows(
    db
      .prepare("SELECT * FROM kg_node WHERE subject_id = ? AND name LIKE ? ORDER BY level, code LIMIT 30")
      .all(subjectId, `%${keyword}%`)
  );
}

export function getByCode(db, subjectId, code) {
  const row = db
    .prepare("SELECT * FROM kg_node WHERE subject_id = ? AND code = ?")
    .get(subjectId, code);
  return row ? toCamel(row) : null;
}

export function getNode(db, id) {
  const row = db.prepare("SELECT * FROM kg_node WHERE id = ?").get(id);
  return row ? toCamel(row) : null;
}

/** 节点三级路径名称 [L1, L2, L3] */
export function nodePath(db, nodeId) {
  const names = [];
  let cur = db.prepare("SELECT id, parent_id, name FROM kg_node WHERE id = ?").get(nodeId);
  let guard = 0;
  while (cur && guard++ < 5) {
    names.unshift(cur.name);
    cur = cur.parent_id
      ? db.prepare("SELECT id, parent_id, name FROM kg_node WHERE id = ?").get(cur.parent_id)
      : null;
  }
  return names;
}

/**
 * 导入种子 JSON（{subject:{code,name}, nodes:[递归 children]}）。
 * 幂等：按 (subject_id, code) 去重。
 */
export function importSeed(db, seed) {
  const subject = db.prepare("SELECT id FROM subject WHERE code = ?").get(seed.subject.code);
  if (!subject) throw new Error(`学科 ${seed.subject.code} 未初始化`);
  const subjectId = subject.id;
  const findByCode = db.prepare("SELECT id FROM kg_node WHERE subject_id = ? AND code = ?");
  const insert = db.prepare(
    `INSERT INTO kg_node(subject_id, parent_id, code, name, level, textbook, extra)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  let count = 0;
  const walk = (nodes, parentId) => {
    for (const n of nodes) {
      let id = findByCode.get(subjectId, n.code)?.id;
      if (!id) {
        id = Number(
          insert.run(
            subjectId, parentId, n.code, n.name, n.level,
            seed.meta?.textbook ?? "sujiao",
            n.extra ? JSON.stringify(n.extra) : null
          ).lastInsertRowid
        );
        count++;
      }
      if (Array.isArray(n.children) && n.children.length > 0) walk(n.children, id);
    }
  };
  db.transaction(() => walk(seed.nodes ?? [], null))();
  return count;
}
