/**
 * 视觉 OCR（架构 §5，D-2：视觉 LLM 直读，GLM-4V / Qwen-VL 双预设）。
 * OpenAI 兼容 chat/completions，image_url base64 data-URL；
 * 提示词要求忽略手写痕迹、输出严格 JSON {text, latex, confidence}，容错解析。
 * 超时 45s + Gateway 重试 1 次；写 ocr_job 留痕。无 Key → 4003。
 */
import fs from "node:fs";
import path from "node:path";
import { AppError } from "../errors.js";
import { getMistake } from "../db/dao/mistake.js";
import { insertOcrJob } from "../db/dao/ocrJob.js";
import { OCR_VISION_PROMPT } from "./prompts.js";
import { parseJsonLoose } from "./validate.js";
import { nowUtc } from "../db/index.js";

const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".bmp": "image/bmp" };

/** 图片 → base64 data-URL */
function imageToDataUrl(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  const mime = MIME[ext] ?? "image/jpeg";
  const b64 = fs.readFileSync(absPath).toString("base64");
  return `data:${mime};base64,${b64}`;
}

/**
 * 识别错题图片。
 * @param {object} ctx {db, config, gateway, overrideKey}
 * @param {number} mistakeId
 * @param {string} [presetId] 'glm-4v' | 'qwen-vl'（缺省走路由策略）
 */
export async function recognize(ctx, mistakeId, presetId) {
  const db = ctx.db.raw();
  const mistake = getMistake(db, mistakeId);
  if (!mistake) throw AppError.notFound(`错题 #${mistakeId} 不存在`);
  const rel = mistake.processedImage ?? mistake.sourceImage;
  if (!rel) throw AppError.invalidParam("该错题没有图片（手动录入的错题无需 OCR）");
  const abs = path.join(ctx.config.getDataDir(), rel);
  if (!fs.existsSync(abs)) throw AppError.notFound("图片文件不存在");

  // 指定预设时临时调整路由（仅当次请求）：构造一次性 policy
  if (presetId) {
    const policy = ctx.config.getRoutePolicy("ocr_vision");
    const provider = ctx.config.getProvider(presetId);
    if (!provider || provider.kind !== "vision") {
      throw AppError.invalidParam(`未知视觉预设：${presetId}`);
    }
    if (!provider.apiKey && !ctx.overrideKey) throw AppError.noVisionKey();
    // 直接构造单次链：以该 provider 为 primary
    const original = policy;
    ctx.config.data.routePolicies = {
      ...(ctx.config.data.routePolicies ?? {}),
      ocr_vision: { primary: presetId, fallbacks: [], timeoutMs: 45000 },
    };
    try {
      return await doRecognize(ctx, db, mistake, abs);
    } finally {
      if (original) ctx.config.data.routePolicies.ocr_vision = original;
      else delete ctx.config.data.routePolicies.ocr_vision;
    }
  }
  return doRecognize(ctx, db, mistake, abs);
}

async function doRecognize(ctx, db, mistake, abs) {
  const dataUrl = imageToDataUrl(abs);
  const res = await ctx.gateway.chatVision("ocr_vision", {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: OCR_VISION_PROMPT },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
    temperature: 0.1,
    timeoutMs: 45000,
    maxTokens: 2000, // 提速优化①：OCR 输出为 {text,latex,confidence} JSON，2000 tokens 足够
    overrideKey: ctx.overrideKey,
  });

  const parsed = parseJsonLoose(res.content);
  if (!parsed || typeof parsed.text !== "string" || !parsed.text.trim()) {
    throw new AppError(3001, "视觉模型未返回有效识别结果，请重试或改用手动录入", {
      detail: res.content?.slice(0, 200),
    });
  }
  const result = {
    text: parsed.text.trim(),
    latex: typeof parsed.latex === "string" && parsed.latex.trim() ? parsed.latex.trim() : null,
    confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0.7)),
    engine: res.providerId,
    latencyMs: res.latencyMs,
  };

  // 留痕 + 回写错题（直接 SQL，OCR 是系统动作不走用户乐观锁）
  insertOcrJob(db, {
    mistakeId: mistake.id,
    engine: result.engine,
    status: "done",
    resultText: result.text,
    resultLatex: result.latex,
    confidence: result.confidence,
    latencyMs: result.latencyMs,
  });
  db.prepare(
    `UPDATE mistake SET ocr_text = ?, ocr_latex = ?, ocr_engine = ?, ocr_confidence = ?,
       version = version + 1, updated_at = ? WHERE id = ?`
  ).run(result.text, result.latex, result.engine, result.confidence, nowUtc(), mistake.id);

  return result;
}
