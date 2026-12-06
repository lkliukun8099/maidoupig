/**
 * 导出/备份/导入路由（AC-W9 导出 P0；备份 W-F10；导入 P1 桩 501）。
 * 全部 🔒admin。挂载于 /api/export、/api/backup、/api/import。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";

export default function exportRouter(ctx) {
  const r = Router();
  const { exporter, backup, requireAdmin } = ctx;

  // ---- 全量导出 zip（JSON + 图片 + manifest，Key 掩码） ----
  r.get(
    "/full",
    requireAdmin,
    wrap(async (req, res) => {
      await exporter.fullZip(res);
    })
  );

  // ---- 错题 CSV ----
  r.get(
    "/mistakes.csv",
    requireAdmin,
    wrap(async (req, res) => {
      const profileId = Number(req.query.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="mistakes-${profileId}.csv"`);
      res.send(exporter.mistakesCsv(profileId));
    })
  );

  // ---- 导入恢复（P1 桩） ----
  r.post(
    "/full",
    requireAdmin,
    wrap(async (req, res) => {
      throw new AppError(1003, "导入恢复将在下一版本提供，当前请使用备份文件手动恢复", {
        httpStatus: 501,
      });
    })
  );

  // ---- 备份（滚动 7 份） ----
  r.post(
    "/run",
    requireAdmin,
    wrap(async (req, res) => {
      const file = await backup.runNow();
      ok(res, { file });
    })
  );

  r.get(
    "/list",
    requireAdmin,
    wrap(async (req, res) => {
      ok(res, backup.list());
    })
  );

  return r;
}
