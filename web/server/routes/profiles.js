/**
 * Profile 路由（W-F11）：列表 / 创建 / 重命名。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { listProfiles, createProfile, updateProfile } from "../db/dao/profile.js";

export default function profilesRouter(ctx) {
  const r = Router();

  r.get(
    "/",
    wrap(async (req, res) => {
      ok(res, listProfiles(ctx.db.raw()));
    })
  );

  r.post(
    "/",
    wrap(async (req, res) => {
      const name = String(req.body?.name ?? "").trim();
      if (!name) throw AppError.invalidParam("请填写昵称");
      const profile = createProfile(ctx.db.raw(), { name, avatar: req.body?.avatar ?? "🐷" });
      ok(res, profile);
    })
  );

  r.patch(
    "/:id",
    wrap(async (req, res) => {
      const profile = updateProfile(ctx.db.raw(), Number(req.params.id), {
        name: req.body?.name,
        avatar: req.body?.avatar,
      });
      if (!profile) throw AppError.notFound("档案不存在");
      ok(res, profile);
    })
  );

  return r;
}
