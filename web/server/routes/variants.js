/**
 * 变式路由（W-F07/08 SSE 生成 + W-F14 作答 + 训练队列）。
 * SSE 事件：chunk / variant / done / error；无 Key 兜底同协议（degraded:true, model:'rule-engine'）。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { sseRoute, sseFinish } from "../sse.js";
import { generateVariants } from "../engines/variant.js";
import { trainQueue, getVariant } from "../db/dao/variant.js";
import { updateAfterAttempt } from "../engines/mastery.js";
import { schedule } from "../engines/review.js";
import { judgeAnswer } from "../utils/judge.js";
import { activeForMistake } from "../db/dao/attribution.js";
import { getMistake } from "../db/dao/mistake.js";

export default function variantsRouter(ctx) {
  const r = Router();

  // ---- SSE 流式生成（断连即中止上游，B4） ----
  r.post("/generate", (req, res) => {
    sseRoute(req, res, async (emit, signal) => {
      const mistakeId = Number(req.body?.mistakeId);
      const count = Math.min(5, Math.max(1, Number(req.body?.count ?? 2)));
      if (!mistakeId) throw AppError.invalidParam("缺少 mistakeId");
      const runCtx = { ...ctx, overrideKey: req.get("X-LLM-Override") || undefined, abortSignal: signal };
      const result = await generateVariants(runCtx, mistakeId, count, emit);
      void ctx.backup.maybeRunDaily();
      sseFinish(res, result);
    });
  });

  // ---- 今日训练队列 ----
  r.get(
    "/train-queue",
    wrap(async (req, res) => {
      const profileId = Number(req.query.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      const limit = Math.min(50, Number(req.query.limit ?? 20));
      ok(res, trainQueue(ctx.db.raw(), profileId, limit));
    })
  );

  // ---- 变式作答（判分 + EMA + 排程入队） ----
  r.post(
    "/:id/attempts",
    wrap(async (req, res) => {
      const db = ctx.db.raw();
      const variant = getVariant(db, Number(req.params.id));
      if (!variant) throw AppError.notFound("变式题不存在");
      const { answer = "", durationMs = null, profileId, isCorrect: selfReport } = req.body ?? {};
      const mistake = getMistake(db, variant.mistakeId);
      const pid = Number(profileId ?? mistake?.profileId);
      if (!pid) throw AppError.invalidParam("缺少 profileId");
      const isCorrect = judgeAnswer(answer, variant.answer, selfReport);

      const kgNodeId = variant.kgNodeId ?? activeForMistake(db, variant.mistakeId)?.kgNodeId ?? null;
      const result = ctx.db.transaction(() => {
        db.prepare(
          `INSERT INTO attempt(profile_id, target_type, target_id, answer, is_correct, duration_ms)
           VALUES (?, 'variant', ?, ?, ?, ?)`
        ).run(pid, variant.id, String(answer), isCorrect ? 1 : 0, durationMs);
        const masteryDelta = kgNodeId ? updateAfterAttempt(ctx.db, pid, kgNodeId, isCorrect) : null;
        const planId = schedule(ctx.db, pid, "variant", variant.id);
        return { masteryDelta, planId };
      });
      void ctx.backup.maybeRunDaily();
      ok(res, {
        isCorrect,
        feedback: isCorrect
          ? "回答正确，掌握度提升 🎉"
          : `参考答案：${variant.answer}${variant.solution ? `\n解析：${variant.solution}` : ""}`,
        masteryDelta: result.masteryDelta,
        reviewPlanId: result.planId,
      });
    })
  );

  return r;
}
