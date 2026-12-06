/**
 * 管理口令（W-F15，架构 §6.3）：内存 token Map（12h，重启失效），
 * requireAdmin 中间件保护设置写操作与备份/导出。
 */
import crypto from "node:crypto";
import { AppError } from "./errors.js";

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

/** token → expiresAt（模块级内存 Map，有意重启失效，UW-8） */
const tokens = new Map();

export function issueToken() {
  const token = crypto.randomBytes(24).toString("hex");
  tokens.set(token, Date.now() + TOKEN_TTL_MS);
  return { token, expiresAt: new Date(Date.now() + TOKEN_TTL_MS).toISOString() };
}

export function validateToken(token) {
  if (!token) return false;
  const exp = tokens.get(token);
  if (!exp) return false;
  if (exp < Date.now()) {
    tokens.delete(token);
    return false;
  }
  return true;
}

/** 定期清扫过期 token（懒触发即可，这里随验证顺手清理） */
function sweep() {
  const now = Date.now();
  for (const [t, exp] of tokens) if (exp < now) tokens.delete(t);
}

/**
 * requireAdmin 中间件工厂：未启用口令时直接放行；
 * 启用后要求 X-Admin-Token 头，未带/错误 → HTTP 403 + code 1004（AC-W6）。
 */
export function createRequireAdmin(config) {
  return (req, res, next) => {
    if (!config.hasAdminPassword()) return next();
    sweep();
    const token = req.get("X-Admin-Token");
    if (validateToken(token)) return next();
    return next(AppError.adminRequired());
  };
}
