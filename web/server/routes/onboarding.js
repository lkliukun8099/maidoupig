/**
 * Onboarding 路由（架构 §4.1/§6）：status / init-data-dir / complete。
 */
import { Router } from "express";
import { wrap, ok } from "../errors.js";

export default function onboardingRouter(ctx) {
  const r = Router();

  r.get(
    "/status",
    wrap(async (req, res) => {
      ok(res, ctx.onboarding.status());
    })
  );

  r.post(
    "/init-data-dir",
    wrap(async (req, res) => {
      const result = ctx.onboarding.initDataDir(req.body?.path);
      ok(res, result);
    })
  );

  r.post(
    "/complete",
    wrap(async (req, res) => {
      const result = ctx.onboarding.complete(req.body ?? {});
      void ctx.backup.maybeRunDaily();
      ok(res, result);
    })
  );

  return r;
}
