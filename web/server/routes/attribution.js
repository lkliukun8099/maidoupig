/**
 * 归因路由（W-F05）：规则先行→LLM，失败自动降级规则并 degraded:true。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { runAttribution, confirmAttribution } from "../engines/attribution.js";

export default function attributionRouter(ctx) {
  const r = Router();

  r.post(
    "/run",
    wrap(async (req, res) => {
      const mistakeId = Number(req.body?.mistakeId);
      if (!mistakeId) throw AppError.invalidParam("缺少 mistakeId");
      const mode = ["auto", "rule", "llm"].includes(req.body?.mode) ? req.body.mode : "auto";
      const runCtx = { ...ctx, overrideKey: req.get("X-LLM-Override") || undefined };
      const attribution = await runAttribution(runCtx, mistakeId, mode);
      void ctx.backup.maybeRunDaily();
      ok(res, attribution);
    })
  );

  r.post(
    "/:id/confirm",
    wrap(async (req, res) => {
      const attribution = confirmAttribution(ctx, Number(req.params.id), req.body ?? {});
      ok(res, attribution);
    })
  );

  return r;
}
