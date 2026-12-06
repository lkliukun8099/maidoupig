/**
 * 归因规则引擎（架构 §5：桌面 rules.rs + chat-web 9 条合并为 JS 数据驱动）。
 * 匹配策略：match() 命中计 3 分；否则题干关键词 ×1 + 作答正则 ×2，取最高分。
 * 置信度 = min(0.9, 基础值 + 0.02×score)。
 */
import { MATH_RULES } from "./math.js";
import { PHYSICS_RULES } from "./physics.js";
import { CHEMISTRY_RULES } from "./chemistry.js";
import { ENGLISH_RULES } from "./english.js";
import { genericAttribution, genericVariants, numericVariants, detectSubject } from "./fallback.js";

const ALL_RULES = [...MATH_RULES, ...PHYSICS_RULES, ...CHEMISTRY_RULES, ...ENGLISH_RULES];

/** 预编译作答正则 */
for (const r of ALL_RULES) {
  r._answerRe = (r.answerPatterns ?? [])
    .map((p) => {
      try {
        return new RegExp(p, "i");
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export class RuleEngine {
  constructor(rules = ALL_RULES) {
    this.rules = rules;
  }

  ruleCount() {
    return this.rules.length;
  }

  /**
   * 规则匹配：返回最高分命中（无命中返回 null）。
   * @returns {{ruleId:string, causeLabel:string, causeDetail:string, kgCode:string|null,
   *            confidence:number, score:number, rule:object} | null}
   */
  evaluate(stem, answer = "") {
    const s = String(stem ?? "").toLowerCase();
    const a = String(answer ?? "").toLowerCase();
    if (!s) return null;
    let best = null;
    for (const rule of this.rules) {
      let score = 0;
      if (typeof rule.match === "function") {
        try {
          if (rule.match(stem)) score = 3;
        } catch {
          score = 0;
        }
      } else {
        const stemHits = (rule.stemKeywords ?? []).filter((k) =>
          s.includes(String(k).toLowerCase())
        ).length;
        if (stemHits === 0) continue;
        const answerHits = (rule._answerRe ?? []).filter((re) => re.test(a)).length;
        score = stemHits + answerHits * 2;
      }
      if (score > 0 && score > (best?.score ?? 0)) best = { rule, score };
    }
    if (!best) return null;
    const { rule, score } = best;
    return {
      ruleId: rule.id,
      causeLabel: rule.causeLabel,
      causeDetail: rule.causeDetail,
      kgCode: rule.kgCode ?? null,
      confidence: Math.min(0.9, (rule.confidence ?? 0.6) + 0.02 * score),
      score,
      rule,
    };
  }

  /** 规则自带变式（命中规则且有 variants 生成器时） */
  variantsFor(ruleId, question, count = 3) {
    const rule = this.rules.find((r) => r.id === ruleId);
    if (rule && typeof rule.variants === "function") {
      try {
        return rule.variants(question).slice(0, count);
      } catch {
        return null;
      }
    }
    return null;
  }

  /** 数值扰动兜底（chat-web 原样移植） */
  numericVariants(question, count = 3) {
    return numericVariants(question, count);
  }

  /** 未命中兜底：归因 + 变式 */
  generic(stem, count = 3) {
    return { attribution: genericAttribution(), variants: genericVariants(stem, count) };
  }

  detectSubject(stem) {
    return detectSubject(stem);
  }
}

/** 全局单例（规则不可变，线程安全） */
export const ruleEngine = new RuleEngine();
