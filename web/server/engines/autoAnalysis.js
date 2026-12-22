/**
 * 建题后自动分析管线（提速优化③）：图片建题成功即异步触发 视觉 OCR → 归因，
 * 用户到详情页时识别往往已完成，省去手动点「识别」。
 *
 * 纪律：
 * - fire-and-forget：绝不阻塞创建响应，失败仅记日志；
 * - 幂等安全：已有 ocrText 跳过 OCR（不重复扣费）；已有激活归因跳过归因；
 * - 进程内 in-flight 去重：同一错题并发触发只跑一条管线；
 * - 无视觉 Key 时跳过 OCR；无文本则无法归因（规则/LLM 都需题干）。
 */
import { getMistake } from "../db/dao/mistake.js";
import { activeForMistake } from "../db/dao/attribution.js";
import { recognize } from "./visionOcr.js";
import { runAttribution } from "./attribution.js";
import { logLine, maskPii } from "../utils/pii.js";

/** 正在执行自动分析的 mistakeId 集合（防并发重复扣费） */
const inFlight = new Set();

/**
 * 触发自动分析（不返回 Promise，调用方 void 掉即可）。
 * @param {object} ctx {db, config, gateway, backup}
 * @param {number} mistakeId
 */
export function triggerAutoAnalysis(ctx, mistakeId) {
  if (!mistakeId || inFlight.has(mistakeId)) return;
  inFlight.add(mistakeId);
  runPipeline(ctx, mistakeId)
    .catch((err) => {
      logLine("error", `[auto-analysis] 错题 #${mistakeId} 自动分析失败：${maskPii(String(err?.message ?? err))}`, {
        mistakeId,
        code: err?.code,
      });
    })
    .finally(() => {
      inFlight.delete(mistakeId);
    });
}

async function runPipeline(ctx, mistakeId) {
  const db = ctx.db.raw();
  // 系统动作：不携带用户的 overrideKey
  const runCtx = { ...ctx, overrideKey: undefined };

  const mistake = getMistake(db, mistakeId);
  if (!mistake) return;

  const hasText = Boolean(mistake.ocrText && mistake.ocrText.trim().length >= 2);
  if (!hasText) {
    // 幂等闸：无文本且有视觉 Key 才 OCR；recognize 内部已有无 Key → 4003 保护
    if (!ctx.gateway.hasProvider("ocr_vision", "vision", undefined)) {
      logLine("info", `[auto-analysis] 错题 #${mistakeId} 无视觉 Key，跳过自动 OCR`);
      return; // 无文本无法归因，整条管线终止
    }
    await recognize(runCtx, mistakeId);
  }

  // 归因幂等：已有激活归因（如用户手快先点了）不再重复生成版本
  if (activeForMistake(db, mistakeId)) return;
  await runAttribution(runCtx, mistakeId, "auto");
}
