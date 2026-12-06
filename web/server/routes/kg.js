/**
 * 知识图谱路由（W-F06）：树 / 搜索。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { tree, search } from "../db/dao/kg.js";

export default function kgRouter(ctx) {
  const r = Router();

  r.get(
    "/tree",
    wrap(async (req, res) => {
      const subjectId = Number(req.query.subjectId ?? 1);
      ok(res, tree(ctx.db.raw(), subjectId));
    })
  );

  r.get(
    "/search",
    wrap(async (req, res) => {
      const subjectId = Number(req.query.subjectId ?? 1);
      const q = String(req.query.q ?? "").trim();
      if (!q) throw AppError.invalidParam("缺少搜索关键词 q");
      ok(res, search(ctx.db.raw(), subjectId, q));
    })
  );

  return r;
}
