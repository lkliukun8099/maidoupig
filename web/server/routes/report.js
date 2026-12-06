/**
 * 诊断报告路由（W-F12）：热力图 + 掌握度曲线 + 错因分布。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { heatmap, curve, causeDistribution } from "../db/dao/mastery.js";
import { completedToday } from "../db/dao/review.js";

export default function reportRouter(ctx) {
  const r = Router();

  r.get(
    "/mastery",
    wrap(async (req, res) => {
      const profileId = Number(req.query.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      const days = [7, 30, 90].includes(Number(req.query.rangeDays ?? req.query.range))
        ? Number(req.query.rangeDays ?? req.query.range)
        : 30;
      const db = ctx.db.raw();
      const totalMistakes = db
        .prepare("SELECT COUNT(*) AS n FROM mistake WHERE profile_id = ? AND deleted = 0")
        .get(profileId).n;
      ok(res, {
        heatmap: heatmap(db, profileId),
        curve: curve(db, profileId, days),
        causeDistribution: causeDistribution(db, profileId),
        totalMistakes,
        reviewedToday: completedToday(db, profileId),
      });
    })
  );

  return r;
}
