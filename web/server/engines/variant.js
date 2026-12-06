/**
 * 变式生成编排（架构 §5，B.3 时序）：
 * 有 Key：LLM 流式生成（emit chunk）→ 解析草稿 → 两闸校验（失败重试 ≤2 → manual_review）→ 落库 → emit variant。
 * 无 Key：规则自带 variants() / numericVariants() 数值扰动，一次性推送 variant + done{degraded:true}。
 */
import { AppError } from "../errors.js";
import { getMistake } from "../db/dao/mistake.js";
import { activeForMistake } from "../db/dao/attribution.js";
import { insertVariant } from "../db/dao/variant.js";
import { ruleEngine } from "./rules/index.js";
import { VARIANT_GEN_SYSTEM, variantGenUser } from "./prompts.js";
import { parseJsonLoose, validateDraft } from "./validate.js";

const MAX_VALIDATE_ATTEMPTS = 2;

/**
 * @param {object} ctx {db, config, gateway, overrideKey}
 * @param {number} mistakeId
 * @param {number} count 生成道数（默认 2：同构 + 递进）
 * @param {(event:string, data:object)=>void} emit SSE 事件推送
 * @returns {Promise<{usage:{in:number,out:number}, degraded:boolean, model:string}>}
 */
export async function generateVariants(ctx, mistakeId, count = 2, emit = () => {}) {
  const db = ctx.db.raw();
  const mistake = getMistake(db, mistakeId);
  if (!mistake) throw AppError.notFound(`错题 #${mistakeId} 不存在`);
  if (!mistake.ocrText || mistake.ocrText.trim().length < 2) {
    throw AppError.invalidParam("错题尚无题干文本，请先完成 OCR 或手动录入");
  }

  const attribution = activeForMistake(db, mistakeId);
  const kgNodeId = attribution?.kgNodeId ?? null;

  if (ctx.gateway.hasProvider("variant_gen", "text", ctx.overrideKey)) {
    return generateLlm(ctx, mistake, attribution, kgNodeId, count, emit);
  }
  return generateFallback(ctx, mistake, attribution, kgNodeId, count, emit);
}

/** LLM 路径 */
async function generateLlm(ctx, mistake, attribution, kgNodeId, count, emit) {
  const db = ctx.db.raw();
  let usage = { in: 0, out: 0 };
  let model = "unknown";
  let degraded = false;
  let drafts = null;

  try {
    const res = await ctx.gateway.chat("variant_gen", {
      messages: [
        { role: "system", content: VARIANT_GEN_SYSTEM },
        { role: "user", content: variantGenUser(mistake, attribution?.causeLabel, count) },
      ],
      temperature: 0.5,
      timeoutMs: 90000,
      stream: true,
      onDelta: (delta) => emit("chunk", { delta }),
      overrideKey: ctx.overrideKey,
      abortSignal: ctx.abortSignal,
    });
    usage = res.usage;
    model = res.model;
    degraded = res.degraded;
    const parsed = parseJsonLoose(res.content);
    if (Array.isArray(parsed)) drafts = parsed;
  } catch (err) {
    // 客户端断连：直接抛出终止，不再降级空跑（B4）
    if (err?.aborted || ctx.abortSignal?.aborted) throw err;
    degraded = true; // LLM 失败降级到规则引擎兜底
  }

  // LLM 未产出有效草稿 → 规则兜底（仍走同一 SSE 协议）
  if (!drafts || drafts.length === 0) {
    const fb = await generateFallback(ctx, mistake, attribution, kgNodeId, count, emit);
    return { usage: { in: usage.in, out: usage.out }, degraded: true, model: fb.model };
  }

  const wantedTypes = ["isomorphic", "advanced"];
  let emitted = 0;
  for (let i = 0; i < drafts.length && emitted < count; i++) {
    const raw = drafts[i];
    const draft = {
      content: String(raw.content ?? "").trim(),
      contentLatex: raw.contentLatex ? String(raw.contentLatex) : null,
      answer: String(raw.answer ?? "").trim(),
      solution: raw.solution ? String(raw.solution) : null,
      difficulty: Math.min(5, Math.max(1, Number(raw.difficulty) || 3)),
      variantType: wantedTypes.includes(raw.variantType) ? raw.variantType : wantedTypes[emitted % 2],
    };
    if (!draft.content) continue;

    // 两闸校验：失败携带原因重试 ≤2 次（重试即再校验一轮，最终 manual_review）
    let report = null;
    let attempts = 0;
    while (attempts < MAX_VALIDATE_ATTEMPTS) {
      attempts++;
      report = await validateDraft(ctx, draft, mistake.ocrText, attempts);
      if (report.status === "passed") break;
    }
    if (report.status !== "passed") report = { ...report, status: "manual_review" };

    const saved = insertVariant(db, {
      mistakeId: mistake.id,
      kgNodeId,
      ...draft,
      generatorModel: model,
      validateStatus: report.status,
      validateDetail: report.detail,
    });
    emit("variant", saved);
    emitted++;
  }

  if (emitted === 0) {
    const fb = await generateFallback(ctx, mistake, attribution, kgNodeId, count, emit);
    return { usage, degraded: true, model: fb.model };
  }
  return { usage, degraded, model };
}

/** 无 Key / LLM 失败兜底：规则自带变式 → 数值扰动 → 通用变式 */
async function generateFallback(ctx, mistake, attribution, kgNodeId, count, emit) {
  const db = ctx.db.raw();
  const ruleHit = ruleEngine.evaluate(mistake.ocrText, mistake.studentAnswer ?? "");
  let raws = ruleHit ? ruleEngine.variantsFor(ruleHit.ruleId, mistake.ocrText, count) : null;
  if (!raws || raws.length === 0) {
    raws = ruleEngine.generic(mistake.ocrText, count).variants;
  }
  const isNumeric = !ruleHit || !ruleEngine.variantsFor(ruleHit?.ruleId, mistake.ocrText, count);

  const detail = { rule: "pass", llm: "skipped", symbolic: "skipped", attempts: 0 };
  let emitted = 0;
  for (const raw of raws.slice(0, Math.max(count, 2))) {
    if (!raw?.question) continue;
    const saved = insertVariant(db, {
      mistakeId: mistake.id,
      kgNodeId,
      content: raw.question,
      contentLatex: null,
      answer: raw.answer ?? "—",
      solution: raw.hint ?? null,
      difficulty: 3,
      variantType: isNumeric ? "numeric" : "isomorphic",
      generatorModel: "rule-engine",
      validateStatus: "passed",
      validateDetail: detail,
    });
    emit("variant", saved);
    emitted++;
  }
  return { usage: { in: 0, out: 0 }, degraded: true, model: "rule-engine", emitted };
}
