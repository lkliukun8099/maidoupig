/**
 * 归因引擎（架构 §5，B.2 时序）：规则先行 → LLM 深判；LLM 失败自动降级规则并 degraded:true。
 * 落库：旧激活归因 supersede，新归因 is_active=1，错题状态置 analyzed。
 */
import { AppError } from "../errors.js";
import { getMistake, updateMistake } from "../db/dao/mistake.js";
import { insertAttribution, activeForMistake, supersede } from "../db/dao/attribution.js";
import { getByCode, search } from "../db/dao/kg.js";
import { ruleEngine } from "./rules/index.js";
import { ATTRIBUTION_SYSTEM, attributionUser } from "./prompts.js";
import { parseJsonLoose } from "./validate.js";

/** 解析 LLM 归因输出 → {causeLabel, causeDetail, kgNodeId, confidence} */
function parseLlmAttribution(ctx, mistake, content) {
  const parsed = parseJsonLoose(content);
  if (!parsed || !parsed.causeLabel) return null;
  const db = ctx.db.raw();
  let kgNodeId = null;
  if (parsed.kgNodeName && mistake.subjectId) {
    const hits = search(db, mistake.subjectId, String(parsed.kgNodeName).slice(0, 12));
    kgNodeId = hits.find((n) => n.level === 3)?.id ?? hits[0]?.id ?? null;
  }
  return {
    causeLabel: String(parsed.causeLabel).slice(0, 60),
    causeDetail: parsed.causeDetail ? String(parsed.causeDetail) : null,
    kgNodeId,
    confidence: Math.min(0.95, Math.max(0.3, Number(parsed.confidence) || 0.7)),
  };
}

/** 规则命中 → kg 节点定位（按 kgCode） */
function kgNodeIdForRule(ctx, mistake, kgCode) {
  if (!kgCode) return null;
  const db = ctx.db.raw();
  const subjectId = mistake.subjectId ?? 1; // kgCode 体系为数学种子，默认数学
  return getByCode(db, subjectId, kgCode)?.id ?? getByCode(db, 1, kgCode)?.id ?? null;
}

/**
 * 运行归因。
 * @param {object} ctx {db, config, gateway, overrideKey}
 * @param {number} mistakeId
 * @param {'auto'|'rule'|'llm'} mode
 * @returns {Promise<object>} Attribution（含 kgPath，可能带 degraded:true）
 */
export async function runAttribution(ctx, mistakeId, mode = "auto") {
  const db = ctx.db.raw();
  const mistake = getMistake(db, mistakeId);
  if (!mistake) throw AppError.notFound(`错题 #${mistakeId} 不存在`);
  if (!mistake.ocrText || mistake.ocrText.trim().length < 2) {
    throw AppError.invalidParam("错题尚无题干文本，请先完成 OCR 或手动录入");
  }

  const ruleHit = ruleEngine.evaluate(mistake.ocrText, mistake.studentAnswer ?? "");
  let draft = null;
  let origin = "rule";
  let degraded = false;

  const wantLlm = mode === "llm" || (mode === "auto" && !ruleHit);
  if (wantLlm && ctx.gateway.hasProvider("attribution", "text", ctx.overrideKey)) {
    try {
      const res = await ctx.gateway.chat("attribution", {
        messages: [
          { role: "system", content: ATTRIBUTION_SYSTEM },
          { role: "user", content: attributionUser(mistake) },
        ],
        temperature: 0.2,
        timeoutMs: 45000,
        overrideKey: ctx.overrideKey,
      });
      const parsed = parseLlmAttribution(ctx, mistake, res.content);
      if (parsed) {
        draft = parsed;
        origin = "llm";
        degraded = res.degraded;
      }
    } catch {
      degraded = true; // LLM 失败自动降级规则兜底（AC-W10）
    }
  } else if (wantLlm) {
    // B1 修复：auto/llm 想走 LLM 但无可用 Key 时统一标记 degraded（架构 §9-8/AC-W10）
    degraded = true;
  }

  if (!draft) {
    if (ruleHit) {
      draft = {
        causeLabel: ruleHit.causeLabel,
        causeDetail: ruleHit.causeDetail,
        kgNodeId: kgNodeIdForRule(ctx, mistake, ruleHit.kgCode),
        confidence: ruleHit.confidence,
      };
    } else {
      const generic = ruleEngine.generic(mistake.ocrText).attribution;
      draft = { ...generic, kgNodeId: null };
    }
    origin = "rule";
  }

  // 落库：supersede 旧激活 + 插入新归因 + 错题状态推进
  const attribution = ctx.db.transaction(() => {
    const old = activeForMistake(db, mistakeId);
    const inserted = insertAttribution(db, {
      mistakeId,
      origin,
      engine: origin === "llm" ? "llm" : "rule",
      causeLabel: draft.causeLabel,
      causeDetail: draft.causeDetail,
      kgNodeId: draft.kgNodeId,
      confidence: draft.confidence,
    });
    if (old) supersede(db, old.id, inserted.id);
    const cur = getMistake(db, mistakeId);
    updateMistake(db, mistakeId, { status: "analyzed" }, cur.version);
    return inserted;
  });

  return { ...attribution, degraded };
}

/**
 * 归因确认/修改（origin=user）：以人工内容插入新版本并取代当前激活。
 */
export function confirmAttribution(ctx, attributionId, edited = {}) {
  const db = ctx.db.raw();
  const old = db.prepare("SELECT * FROM attribution WHERE id = ?").get(attributionId);
  if (!old) throw AppError.notFound(`归因 #${attributionId} 不存在`);
  return ctx.db.transaction(() => {
    const inserted = insertAttribution(db, {
      mistakeId: old.mistake_id,
      origin: "user",
      engine: "manual",
      causeLabel: edited.editedCauseLabel ?? old.cause_label,
      causeDetail: edited.editedCauseDetail ?? old.cause_detail,
      kgNodeId: edited.editedKgNodeId ?? old.kg_node_id,
      confidence: 1,
    });
    supersede(db, attributionId, inserted.id);
    return inserted;
  });
}
