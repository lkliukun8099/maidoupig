/**
 * 复习路由（W-F13，D-4 懒计算）：today / complete / config。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { today, complete } from "../engines/review.js";
import { getIntervals, setIntervals } from "../db/dao/review.js";

export default function reviewRouter(ctx) {
  const r = Router();

  r.get(
    "/today",
    wrap(async (req, res) => {
      const profileId = Number(req.query.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      ok(res, today(ctx.db, profileId));
    })
  );

  r.post(
    "/:planId/complete",
    wrap(async (req, res) => {
      const isCorrect = Boolean(req.body?.isCorrect);
      const outcome = complete(ctx.db, Number(req.params.planId), isCorrect);
      void ctx.backup.maybeRunDaily();
      ok(res, outcome);
    })
  );

  r.get(
    "/config",
    wrap(async (req, res) => {
      const profileId = Number(req.query.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      ok(res, { intervals: getIntervals(ctx.db.raw(), profileId) });
    })
  );

  r.put(
    "/config",
    wrap(async (req, res) => {
      const profileId = Number(req.body?.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      const intervals = Array.isArray(req.body?.intervals)
        ? req.body.intervals.map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= 365)
        : null;
      if (!intervals || intervals.length === 0) throw AppError.invalidParam("复习间隔格式非法");
      setIntervals(ctx.db.raw(), profileId, intervals);
      ok(res, { intervals });
    })
  );

  return r;
}
