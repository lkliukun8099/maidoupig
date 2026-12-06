/**
 * 管理口令路由（W-F15，架构 §6.3）：status / unlock / password。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { issueToken, validateToken } from "../auth.js";

export default function authRouter(ctx) {
  const r = Router();
  const { config, requireAdmin } = ctx;

  r.get(
    "/status",
    wrap(async (req, res) => {
      ok(res, {
        enabled: config.hasAdminPassword(),
        unlocked: !config.hasAdminPassword() || validateToken(req.get("X-Admin-Token")),
      });
    })
  );

  r.post(
    "/unlock",
    wrap(async (req, res) => {
      const password = String(req.body?.password ?? "");
      if (!config.hasAdminPassword()) {
        return ok(res, { token: null, expiresAt: null, note: "未启用管理口令" });
      }
      if (!config.verifyAdminPassword(password)) {
        throw new AppError(1004, "管理口令错误");
      }
      ok(res, issueToken());
    })
  );

  r.put(
    "/password",
    requireAdmin,
    wrap(async (req, res) => {
      const { oldPassword, newPassword } = req.body ?? {};
      // 已启用时必须校验旧口令
      if (config.hasAdminPassword() && !config.verifyAdminPassword(String(oldPassword ?? ""))) {
        throw new AppError(1004, "原管理口令错误");
      }
      if (!newPassword || String(newPassword).length < 4) {
        if (newPassword === "" || newPassword === null) {
          config.setAdminPassword(null); // 传空 = 关闭口令
          return ok(res, { enabled: false });
        }
        throw AppError.invalidParam("新口令至少 4 位");
      }
      config.setAdminPassword(String(newPassword));
      ok(res, { enabled: true });
    })
  );

  return r;
}
