/**
 * OCR 路由（W-F03）：视觉识别（GLM-4V / Qwen-VL），无 Key → 4003 引导手动录入。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { recognize } from "../engines/visionOcr.js";

export default function ocrRouter(ctx) {
  const r = Router();

  r.post(
    "/run",
    wrap(async (req, res) => {
      const mistakeId = Number(req.body?.mistakeId);
      if (!mistakeId) throw AppError.invalidParam("缺少 mistakeId");
      const runCtx = { ...ctx, overrideKey: req.get("X-LLM-Override") || undefined };
      const result = await recognize(runCtx, mistakeId, req.body?.preset);
      void ctx.backup.maybeRunDaily();
      ok(res, result);
    })
  );

  return r;
}
