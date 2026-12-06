/**
 * Profile DAO：家庭成员档案（W-F11）。
 */
import { toCamel, toCamelRows } from "../index.js";

export function listProfiles(db) {
  return toCamelRows(db.prepare("SELECT * FROM profile ORDER BY id").all());
}

export function getProfile(db, id) {
  const row = db.prepare("SELECT * FROM profile WHERE id = ?").get(id);
  return row ? toCamel(row) : null;
}

export function createProfile(db, { name, avatar = null }) {
  const info = db.prepare("INSERT INTO profile(name, avatar) VALUES (?, ?)").run(name, avatar);
  return getProfile(db, info.lastInsertRowid);
}

export function updateProfile(db, id, { name, avatar }) {
  const cur = getProfile(db, id);
  if (!cur) return null;
  db.prepare("UPDATE profile SET name = ?, avatar = ? WHERE id = ?").run(
    name ?? cur.name,
    avatar !== undefined ? avatar : cur.avatar,
    id
  );
  return getProfile(db, id);
}
