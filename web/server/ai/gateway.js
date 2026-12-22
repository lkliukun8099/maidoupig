/**
 * AI Gateway（架构 §5，隐私红线 §9-7：所有外发 AI 请求单出口）。
 * 路由（routePolicies：primary + 单级 fallbacks）→ 熔断检查 → OpenAI 兼容适配
 * → 失败重试 1 次 → 单级降级 → Meter 计量。Key 从 ConfigStore 内存读取，永不出现在响应/日志。
 */
import crypto from "node:crypto";
import { AppError } from "../errors.js";
import { BreakerRegistry } from "./breaker.js";
import { openAiCompatAdapter } from "./openaiCompat.js";
import { Meter } from "./meter.js";
import { maskPii } from "../utils/pii.js";

function requestHash(messages) {
  const text = (messages ?? [])
    .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))
    .join("|");
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export class Gateway {
  /**
   * @param {import('../config.js').ConfigStore} config
   * @param {import('../db/index.js').Db} db
   * @param {object} [adapter] 可注入 mock adapter（测试）
   */
  constructor(config, db, adapter = openAiCompatAdapter) {
    this.config = config;
    this.db = db;
    this.adapter = adapter;
    this.breakers = new BreakerRegistry();
    this.meter = new Meter(db);
  }

  /**
   * 解析任务路由链：primary + fallbacks（单级），仅保留已启用且有 Key（或有覆盖 Key）的 provider。
   * @returns {Array<{provider:object, isFallback:boolean}>}
   */
  route(taskType, kind, overrideKey) {
    const policy = this.config.getRoutePolicy(taskType);
    const candidates = [];
    if (policy?.primary) {
      candidates.push({ id: policy.primary, isFallback: false });
      for (const fb of policy.fallbacks ?? []) candidates.push({ id: fb, isFallback: true });
    }
    // 策略未配置时：按 kind 取第一个有 Key 的 provider 兜底
    if (candidates.length === 0) {
      const any = this.config
        .getProviders()
        .find((p) => p.kind === kind && p.enabled !== false && (p.apiKey || overrideKey));
      if (any) candidates.push({ id: any.id, isFallback: false });
    }
    const chain = [];
    for (const c of candidates) {
      const provider = this.config.getProvider(c.id);
      if (!provider || provider.enabled === false) continue;
      if (provider.kind !== kind) continue;
      if (!provider.apiKey && !overrideKey) continue;
      chain.push({ provider, isFallback: c.isFallback });
    }
    return chain;
  }

  /** 任务是否有可用（有 Key 的）provider */
  hasProvider(taskType, kind, overrideKey) {
    return this.route(taskType, kind, overrideKey).length > 0;
  }

  /**
   * 统一对话入口。
   * @param {string} taskType attribution/variant_gen/variant_check/ask/ocr_vision
   * @param {{messages:Array, kind?:'text'|'vision', temperature?:number, timeoutMs?:number,
   *          maxTokens?:number, stream?:boolean, onDelta?:(d:string)=>void, overrideKey?:string}} req
   * @returns {Promise<{content:string, usage:{in:number,out:number}, model:string,
   *                    providerId:string, degraded:boolean, latencyMs:number}>}
   */
  async chat(taskType, req) {
    const kind = req.kind ?? "text";
    const chain = this.route(taskType, kind, req.overrideKey);
    if (chain.length === 0) {
      throw kind === "vision"
        ? AppError.noVisionKey()
        : new AppError(4003, "未配置文本模型 Key，全链路将使用本地规则引擎兜底");
    }

    const hash = requestHash(req.messages);
    let lastErr = null;
    let usedFallback = false;

    for (const { provider, isFallback } of chain) {
      const breaker = this.breakers.get(provider.id);
      if (!breaker.allow()) {
        this.meter.record({
          provider: provider.id, model: provider.model, taskType,
          status: "circuit_open", requestHash: hash,
        });
        continue;
      }
      const apiKey = req.overrideKey || provider.apiKey;
      const call = {
        baseUrl: provider.baseUrl,
        apiKey,
        model: provider.model,
        messages: req.messages,
        temperature: req.temperature ?? 0.3,
        timeoutMs: req.timeoutMs ?? (kind === "vision" ? 45000 : 60000),
        maxTokens: req.maxTokens, // 可选：输出 token 上限（OCR 等短输出场景收紧提速）
        signal: req.abortSignal, // 客户端断连信号透传（B4）
      };
      // 失败重试 1 次
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const result = req.stream
            ? await this.adapter.chatStream(call, req.onDelta)
            : await this.adapter.chatOnce(call);
          breaker.onSuccess();
          this.meter.record({
            provider: provider.id, model: provider.model, taskType,
            tokensIn: result.usage.in, tokensOut: result.usage.out,
            latencyMs: result.latencyMs,
            status: isFallback || attempt > 0 ? "fallback" : "ok",
            requestHash: hash,
          });
          return {
            content: result.content,
            usage: result.usage,
            model: provider.model,
            providerId: provider.id,
            degraded: usedFallback || isFallback,
            latencyMs: result.latencyMs,
          };
        } catch (err) {
          lastErr = err;
          // 客户端已断开：不重试、不降级，立即终止（B4，避免浪费 token）
          if (req.abortSignal?.aborted) {
            const e = new Error("客户端已断开连接");
            e.aborted = true;
            throw e;
          }
          const isTimeout = err?.name === "AbortError" || /aborted|timeout/i.test(String(err?.message));
          this.meter.record({
            provider: provider.id, model: provider.model, taskType,
            latencyMs: null, status: isTimeout ? "timeout" : "error",
            errorCode: String(err?.status ?? (isTimeout ? "timeout" : "unknown")),
            requestHash: hash,
          });
          if (err?.status && err.status >= 400 && err.status < 500 && err.status !== 429) break; // 4xx 不重试
        }
      }
      breaker.onFailure();
      usedFallback = true;
    }
    throw new AppError(
      4001,
      `全链路不可用：${maskPii(String(lastErr?.message ?? "所有 provider 调用失败"))}`
    );
  }

  /** 视觉任务便捷入口 */
  chatVision(taskType, req) {
    return this.chat(taskType, { ...req, kind: "vision" });
  }
}
