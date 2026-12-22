/**
 * 错题路由（W-F01/02/04 + 标签 + 错题重做）。
 * 图片落盘 uploads/<profileId>/<mistakeId>/<uuid>.<ext>；≤10MB（W-N05）。
 */
import { Router } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { AppError, wrap, ok } from "../errors.js";
import {
  createMistake, getMistake, listMistakes, mistakeDetail, updateMistake, softDeleteMistake,
} from "../db/dao/mistake.js";
import { listTags, createTag, setMistakeTags } from "../db/dao/tag.js";
import { listForMistake as attrsForMistake } from "../db/dao/attribution.js";
import { listForMistake as variantsForMistake, getVariant } from "../db/dao/variant.js";
import { plansForTarget } from "../db/dao/review.js";
import { tagsForMistake } from "../db/dao/tag.js";
import { activeForMistake } from "../db/dao/attribution.js";
import { updateAfterAttempt } from "../engines/mastery.js";
import { schedule } from "../engines/review.js";
import { triggerAutoAnalysis } from "../engines/autoAnalysis.js";
import { judgeAnswer } from "../utils/judge.js";
import { nowUtc } from "../db/index.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const EXT_OK = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);

function saveImage(dataDir, profileId, mistakeId, file) {
  const ext = path.extname(file.originalname || "").toLowerCase();
  const safeExt = EXT_OK.has(ext) ? ext : ".jpg";
  const rel = path.join("uploads", String(profileId), String(mistakeId), `${crypto.randomUUID()}${safeExt}`);
  const abs = path.join(dataDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, file.buffer);
  return rel.split(path.sep).join("/");
}

export default function mistakesRouter(ctx) {
  const r = Router();

  // ---- 创建：图片上传（multipart） ----
  r.post(
    "/",
    upload.fields([
      { name: "image", maxCount: 1 },
      { name: "processedImage", maxCount: 1 },
    ]),
    wrap(async (req, res) => {
      const profileId = Number(req.body?.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      const image = req.files?.image?.[0];
      if (!image) throw AppError.invalidParam("缺少图片文件 image");

      const db = ctx.db.raw();
      // 先建行拿 id，再落盘图片，最后回写路径
      const created = createMistake(db, {
        profileId,
        subjectId: req.body?.subjectId ? Number(req.body.subjectId) : null,
        status: "pending_analysis",
      });
      const dataDir = ctx.config.getDataDir();
      const sourceRel = saveImage(dataDir, profileId, created.id, image);
      const processedFile = req.files?.processedImage?.[0];
      const processedRel = processedFile ? saveImage(dataDir, profileId, created.id, processedFile) : null;
      db.prepare("UPDATE mistake SET source_image = ?, processed_image = ? WHERE id = ?").run(
        sourceRel, processedRel, created.id
      );
      void ctx.backup.maybeRunDaily();
      ok(res, getMistake(db, created.id));
      // 提速优化③：响应已发出后异步触发 自动 OCR + 归因（幂等、失败仅记日志）
      triggerAutoAnalysis(ctx, created.id);
    })
  );

  // ---- 创建：手动文字录入（W-F02） ----
  r.post(
    "/text",
    wrap(async (req, res) => {
      const b = req.body ?? {};
      // 观察项②：非法类型 profileId（如字符串）统一 1001，不泄漏到 500
      const pidNum = Number(b.profileId);
      if (!b.profileId || !Number.isFinite(pidNum)) throw AppError.invalidParam("缺少合法的 profileId");
      if (!b.ocrText || String(b.ocrText).trim().length < 2) {
        throw AppError.invalidParam("请填写题目文本");
      }
      const mistake = createMistake(ctx.db.raw(), {
        profileId: pidNum,
        subjectId: b.subjectId ? Number(b.subjectId) : null,
        ocrText: String(b.ocrText).trim(),
        ocrLatex: b.ocrLatex ?? null,
        ocrEngine: "manual",
        ocrConfidence: 1,
        studentAnswer: b.studentAnswer ?? null,
        correctAnswer: b.correctAnswer ?? null,
        chapter: b.chapter ?? null,
        questionType: b.questionType ?? null,
        source: b.source ?? null,
        status: "pending_analysis",
      });
      void ctx.backup.maybeRunDaily();
      ok(res, mistake);
    })
  );

  // ---- 列表 ----
  r.get(
    "/",
    wrap(async (req, res) => {
      const profileId = Number(req.query.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      ok(res, listMistakes(ctx.db.raw(), { ...req.query, profileId }));
    })
  );

  // ---- 详情 ----
  r.get(
    "/:id",
    wrap(async (req, res) => {
      const db = ctx.db.raw();
      const detail = mistakeDetail(db, Number(req.params.id), {
        attributionDao: { listForMistake: attrsForMistake },
        variantDao: { listForMistake: variantsForMistake },
        reviewDao: { plansForTarget },
      });
      if (!detail) throw AppError.notFound("错题不存在");
      ok(res, detail);
    })
  );

  // ---- 部分更新（乐观锁） ----
  r.patch(
    "/:id",
    wrap(async (req, res) => {
      const { version, ...patch } = req.body ?? {};
      if (version === undefined) throw AppError.invalidParam("缺少 version（乐观锁）");
      const mistake = updateMistake(ctx.db.raw(), Number(req.params.id), patch, Number(version));
      ok(res, mistake);
    })
  );

  // ---- 软删 ----
  r.delete(
    "/:id",
    wrap(async (req, res) => {
      softDeleteMistake(ctx.db.raw(), Number(req.params.id));
      void ctx.backup.maybeRunDaily();
      ok(res, {});
    })
  );

  // ---- 设置标签 ----
  r.put(
    "/:id/tags",
    wrap(async (req, res) => {
      const tagIds = Array.isArray(req.body?.tagIds) ? req.body.tagIds.map(Number) : [];
      setMistakeTags(ctx.db.raw(), Number(req.params.id), tagIds);
      ok(res, tagsForMistake(ctx.db.raw(), Number(req.params.id)));
    })
  );

  // ---- 错题重做作答（判分 + EMA + 排程入队） ----
  r.post(
    "/:id/attempts",
    wrap(async (req, res) => {
      const db = ctx.db.raw();
      const mistake = getMistake(db, Number(req.params.id));
      if (!mistake) throw AppError.notFound("错题不存在");
      const { answer = "", durationMs = null, profileId, isCorrect: selfReport } = req.body ?? {};
      const pid = Number(profileId ?? mistake.profileId);
      const isCorrect = judgeAnswer(answer, mistake.correctAnswer, selfReport);

      const attr = activeForMistake(db, mistake.id);
      const result = ctx.db.transaction(() => {
        db.prepare(
          `INSERT INTO attempt(profile_id, target_type, target_id, answer, is_correct, duration_ms)
           VALUES (?, 'mistake', ?, ?, ?, ?)`
        ).run(pid, mistake.id, String(answer), isCorrect ? 1 : 0, durationMs);
        const masteryDelta = attr?.kgNodeId
          ? updateAfterAttempt(ctx.db, pid, attr.kgNodeId, isCorrect)
          : null;
        const planId = schedule(ctx.db, pid, "mistake", mistake.id);
        return { masteryDelta, planId };
      });
      void ctx.backup.maybeRunDaily();
      ok(res, {
        isCorrect,
        feedback: isCorrect
          ? "回答正确，已排入复习计划 🎉"
          : `参考答案：${mistake.correctAnswer ?? "（未录入）"}，已重置复习节奏，加油！`,
        masteryDelta: result.masteryDelta,
        reviewPlanId: result.planId,
      });
    })
  );

  return r;
}

/** 标签路由（GET /api/tags?profileId= / POST /api/tags） */
export function tagsRouter(ctx) {
  const r = Router();

  r.get(
    "/",
    wrap(async (req, res) => {
      const profileId = Number(req.query.profileId);
      if (!profileId) throw AppError.invalidParam("缺少 profileId");
      ok(res, listTags(ctx.db.raw(), profileId));
    })
  );

  r.post(
    "/",
    wrap(async (req, res) => {
      const { profileId, name, color } = req.body ?? {};
      if (!profileId || !name) throw AppError.invalidParam("缺少 profileId 或标签名");
      const id = createTag(ctx.db.raw(), Number(profileId), String(name).trim(), color ?? null);
      ok(res, { id });
    })
  );

  return r;
}
