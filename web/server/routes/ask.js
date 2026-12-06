/**
 * 问一问路由（W-F17，P1；chat-web 迁移，SSE 对话）。
 * 事件集：chunk / result / done / error；无 Key 走规则引擎（degraded:true）。
 */
import { Router } from "express";
import { AppError } from "../errors.js";
import { sseRoute, sseSend, sseFinish } from "../sse.js";
import { ruleEngine } from "../engines/rules/index.js";
import { ASK_SYSTEM, askUser } from "../engines/prompts.js";

export default function askRouter(ctx) {
  const r = Router();

  r.post("/stream", (req, res) => {
    const question = String(req.body?.question ?? "").trim();
    const myAnswer = String(req.body?.myAnswer ?? "").trim();

    sseRoute(req, res, async (emit, signal) => {
      const runCtx = { ...ctx, overrideKey: req.get("X-LLM-Override") || undefined, abortSignal: signal };
      if (question.length < 4) throw AppError.invalidParam("请把题目写完整（至少 4 个字符）");

      if (ctx.gateway.hasProvider("ask", "text", runCtx.overrideKey)) {
        try {
          const result = await ctx.gateway.chat("ask", {
            messages: [
              { role: "system", content: ASK_SYSTEM },
              { role: "user", content: askUser(question, myAnswer) },
            ],
            temperature: 0.4,
            timeoutMs: 60000,
            stream: true,
            onDelta: (delta) => emit("chunk", { delta }),
            overrideKey: runCtx.overrideKey,
            abortSignal: signal,
          });
          sseSend(res, "result", { engine: "llm", model: result.model });
          sseFinish(res, { usage: result.usage, degraded: result.degraded, model: result.model });
          return;
        } catch (err) {
          // 客户端断连：直接终止；其余 LLM 失败降级规则引擎（AC-W10）
          if (err?.aborted || signal.aborted) return;
        }
      }

      // 本地规则引擎兜底：归因 + 变式建议，组织为文本一次性推送
      const hit = ruleEngine.evaluate(question, myAnswer);
      const subject = ruleEngine.detectSubject(question);
      const lines = [];
      lines.push("## 错误点诊断\n");
      if (hit) {
        lines.push(`**${hit.causeLabel}**\n\n${hit.causeDetail}\n`);
      } else {
        const g = ruleEngine.generic(question).attribution;
        lines.push(`**${g.causeLabel}**\n\n${g.causeDetail}\n`);
      }
      lines.push("\n## 巩固建议\n");
      const variants = hit
        ? (ruleEngine.variantsFor(hit.ruleId, question, 3) ?? ruleEngine.generic(question, 3).variants)
        : ruleEngine.generic(question, 3).variants;
      variants.forEach((v, i) => {
        lines.push(`${i + 1}. ${v.question}（提示：${v.hint ?? "—"}）`);
      });
      const text = lines.join("\n");
      // 模拟流式：按段推送，前端渲染零分支
      const CHUNK = 24;
      for (let i = 0; i < text.length; i += CHUNK) {
        emit("chunk", { delta: text.slice(i, i + CHUNK) });
      }
      sseSend(res, "result", { engine: "local", subject });
      sseFinish(res, { usage: { in: 0, out: 0 }, degraded: true, model: "rule-engine" });
    });
  });

  return r;
}
