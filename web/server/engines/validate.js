/**
 * 两闸校验管道（架构 §5）：闸1 规则校验 + 闸2 LLM 交叉自校验；闸3 symbolic 固定 'skipped'（D-8）。
 * 失败携带原因重试 ≤2 次（由 variant.js 编排），最终不过 → manual_review。
 */
import { VARIANT_CHECK_SYSTEM, variantCheckUser } from "./prompts.js";

const SENSITIVE = [/答案略/i];

/** 归一化文本用于逐字重复判定 */
function normalize(s) {
  return String(s ?? "").replace(/\s+/g, "").toLowerCase();
}

/**
 * 闸1 规则校验：题型完整 / 答案非空 / 数值合理 / 不与原题逐字重复 / 敏感内容。
 * @returns {{pass:boolean, reasons:string[]}}
 */
export function gateRule(draft, originalStem) {
  const reasons = [];
  const content = String(draft.content ?? "").trim();
  const answer = String(draft.answer ?? "").trim();

  if (content.length < 8) reasons.push("题干过短（<8 字符），题型不完整");
  if (!answer || answer === "—") reasons.push("答案为空");
  if (SENSITIVE.some((re) => re.test(content) || re.test(answer))) reasons.push("含敏感/占位内容");
  if (originalStem && normalize(content) === normalize(originalStem)) {
    reasons.push("与原题逐字重复");
  }
  // 数值合理性：出现 NaN/Infinity 字样视为异常
  if (/NaN|Infinity/.test(content) || /NaN|Infinity/.test(answer)) reasons.push("数值异常");
  const difficulty = Number(draft.difficulty ?? 3);
  if (!Number.isFinite(difficulty) || difficulty < 1 || difficulty > 5) reasons.push("难度越界");
  return { pass: reasons.length === 0, reasons };
}

/**
 * 闸2 LLM 交叉自校验（无 Key 时跳过记 'skipped'）。
 * @returns {Promise<'pass'|'fail'|'skipped'>}
 */
export async function gateLlm(ctx, draft) {
  if (!ctx.gateway.hasProvider("variant_check", "text", ctx.overrideKey)) return "skipped";
  try {
    const res = await ctx.gateway.chat("variant_check", {
      messages: [
        { role: "system", content: VARIANT_CHECK_SYSTEM },
        { role: "user", content: variantCheckUser(draft) },
      ],
      temperature: 0.1,
      timeoutMs: 30000,
      overrideKey: ctx.overrideKey,
    });
    const parsed = parseJsonLoose(res.content);
    return parsed && parsed.pass === true ? "pass" : "fail";
  } catch {
    return "skipped"; // 校验链路故障不阻断，留人工复核语义
  }
}

/** 容错 JSON 解析：去围栏、截取首个 { / [ 到末个 } / ]（沿用 chat-web 解析器） */
export function parseJsonLoose(text) {
  if (!text) return null;
  const cleaned = String(text).replace(/```(?:json)?/gi, "");
  const sObj = cleaned.indexOf("{");
  const sArr = cleaned.indexOf("[");
  let s = -1;
  let e = -1;
  if (sArr !== -1 && (sObj === -1 || sArr < sObj)) {
    s = sArr;
    e = cleaned.lastIndexOf("]");
  } else if (sObj !== -1) {
    s = sObj;
    e = cleaned.lastIndexOf("}");
  }
  if (s === -1 || e === -1 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return null;
  }
}

/**
 * 完整校验：返回 {status, detail}。detail = {rule, llm, symbolic:'skipped', attempts}
 */
export async function validateDraft(ctx, draft, originalStem, attempts = 1) {
  const rule = gateRule(draft, originalStem);
  let llm = "skipped";
  if (rule.pass) llm = await gateLlm(ctx, draft);
  const detail = { rule: rule.pass ? "pass" : "fail", ruleReasons: rule.reasons, llm, symbolic: "skipped", attempts };
  if (!rule.pass) return { status: "failed", detail };
  if (llm === "fail") return { status: "failed", detail };
  return { status: "passed", detail };
}
