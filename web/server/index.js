/**
 * 麦兜错题本 Web 版 —— Express 单端口入口。
 * 托管：dist/ 静态前端 + /api/* REST + SSE + /api/files/uploads/* 图片。
 * 监听 process.env.PORT + 0.0.0.0（架构 §1.1）。
 */
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { AppError, errorMiddleware } from "./errors.js";
import { ConfigStore } from "./config.js";
import { createRequireAdmin } from "./auth.js";
import { Db } from "./db/index.js";
import { Gateway } from "./ai/gateway.js";
import { BackupService } from "./backup.js";
import { Exporter } from "./exporter.js";
import { OnboardingService } from "./onboarding.js";
import { logLine } from "./utils/pii.js";

import profilesRouter from "./routes/profiles.js";
import mistakesRouter, { tagsRouter } from "./routes/mistakes.js";
import ocrRouter from "./routes/ocr.js";
import attributionRouter from "./routes/attribution.js";
import variantsRouter from "./routes/variants.js";
import reviewRouter from "./routes/review.js";
import reportRouter from "./routes/report.js";
import kgRouter from "./routes/kg.js";
import settingsRouter from "./routes/settings.js";
import authRouter from "./routes/auth.js";
import onboardingRouter from "./routes/onboarding.js";
import exportRouter from "./routes/export.js";
import askRouter from "./routes/ask.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

/** 确保数据文件夹存在（递归创建） */
export function ensureDataDir(dir) {
  for (const sub of ["", "uploads", "backups", "exports"]) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  return dir;
}

/**
 * 创建应用（可注入 dataDir 便于测试）。
 * @returns {{app: import('express').Express, ctx: object}}
 */
export function createApp(dataDir) {
  const resolvedDataDir = ensureDataDir(path.resolve(dataDir ?? process.env.MAIDUO_DATA_DIR ?? "./data"));

  const config = new ConfigStore(resolvedDataDir);
  config.load();

  const db = new Db(resolvedDataDir);
  db.open();

  const gateway = new Gateway(config, db);
  const backup = new BackupService(db, () => config.getDataDir());
  const exporter = new Exporter(db, config);
  const onboarding = new OnboardingService(db, config, gateway);

  const ctx = { config, db, gateway, backup, exporter, onboarding, rootDir: ROOT };
  const requireAdmin = createRequireAdmin(config);
  ctx.requireAdmin = requireAdmin;

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));

  // ---- 探活（向导未完成也可用；透出 DB 驱动名便于部署验证） ----
  app.get("/api/health", (req, res) => {
    res.json({
      code: 0,
      data: { ok: true, version: "1.0.0", onboardingDone: onboarding.isDone(), dbDriver: db.driver },
    });
  });

  // ---- Onboarding 守卫（架构 §6.1：未完成时仅 onboarding/health 可用；
  //      例外：向导④需要读取预设与测试连通性，故放行两个只读/无副作用端点） ----
  app.use("/api", (req, res, next) => {
    if (onboarding.isDone()) return next();
    if (req.path.startsWith("/onboarding") || req.path.startsWith("/health")) return next();
    if (req.path === "/settings/presets" || req.path === "/settings/llm/test") return next();
    return next(AppError.onboardingRequired());
  });

  // ---- 图片静态路由：仅 uploads/ 前缀白名单，防路径穿越（架构 §9-6） ----
  app.use("/api/files/uploads", (req, res, next) => {
    const rel = decodeURIComponent(req.path).replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next(AppError.invalidParam("非法文件路径"));
    const abs = path.join(config.getDataDir(), "uploads", rel);
    if (!abs.startsWith(path.join(config.getDataDir(), "uploads"))) {
      return next(AppError.invalidParam("非法文件路径"));
    }
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.sendFile(abs, (err) => {
      if (err && !res.headersSent) next(AppError.notFound("图片不存在"));
    });
  });

  // ---- 业务路由 ----
  app.use("/api/onboarding", onboardingRouter(ctx));
  app.use("/api/auth", authRouter(ctx));
  app.use("/api/profiles", profilesRouter(ctx));
  app.use("/api/mistakes", mistakesRouter(ctx));
  app.use("/api/tags", tagsRouter(ctx));
  app.use("/api/ocr", ocrRouter(ctx));
  app.use("/api/attribution", attributionRouter(ctx));
  app.use("/api/variants", variantsRouter(ctx));
  app.use("/api/review", reviewRouter(ctx));
  app.use("/api/report", reportRouter(ctx));
  app.use("/api/kg", kgRouter(ctx));
  app.use("/api/settings", settingsRouter(ctx));
  app.use("/api/stats", settingsRouter(ctx)); // /api/stats/cost 与 settings 同文件
  app.use("/api/backup", exportRouter(ctx));
  app.use("/api/export", exportRouter(ctx));
  app.use("/api/import", exportRouter(ctx));
  app.use("/api/ask", askRouter(ctx));

  // ---- 前端静态托管 + SPA history fallback（UW-7） ----
  const distDir = path.join(ROOT, "dist");
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: "7d", index: false }));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    // 观察项③：dist 缺失时给友好提示页（提示先 npm run build）
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      res
        .status(200)
        .type("html")
        .send(
          `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>麦兜错题本</title>` +
            `<body style="font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">` +
            `<div style="text-align:center;max-width:480px;padding:24px">` +
            `<h2>🐷 麦兜错题本</h2><p>前端尚未构建。请先在项目目录执行：</p>` +
            `<pre style="background:#f5f5f5;padding:12px;border-radius:8px">npm install\nnpm run build\nnpm start</pre>` +
            `<p style="color:#888">API 服务正常：<a href="/api/health">/api/health</a></p></div></body></html>`
        );
    });
  }

  app.use("/api", (req, res, next) => next(AppError.notFound("接口不存在")));
  app.use(errorMiddleware());

  return { app, ctx };
}

// ---- 直接启动 ----
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { app, ctx } = createApp();
  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, "0.0.0.0", () => {
    logLine("info", `maiduo-web listening on 0.0.0.0:${port}`, {
      dataDir: ctx.config.getDataDir(),
      onboardingDone: ctx.onboarding.isDone(),
    });
  });
}
