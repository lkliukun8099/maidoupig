/**
 * OpenAI 兼容适配器（架构 §5）：chat_once / chat_stream（SSE 行解析）/ token 估算。
 * 使用 Node 22 内置 fetch + AbortController，零额外依赖。
 */

/** 粗略 token 估算：4 字符 ≈ 1 token（usage 缺失时兜底） */
export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(String(text).length / 4);
}

class HttpError extends Error {
  constructor(status, body) {
    super(`LLM API ${status}: ${String(body).slice(0, 200)}`);
    this.status = status;
  }
}

/** 合并超时信号与外部（客户端断连）信号 */
function combineSignals(timeoutSignal, external) {
  if (!external) return timeoutSignal;
  return AbortSignal.any([timeoutSignal, external]);
}

/** 外部触发的中止（区别于超时 AbortError，供 Gateway 跳过重试/降级） */
export function isClientAbort(err, external) {
  return Boolean(external?.aborted && err?.name === "AbortError");
}

/**
 * 单次对话（非流式）。
 * @returns {Promise<{content:string, usage:{in:number,out:number}, latencyMs:number}>}
 */
export async function chatOnce({ baseUrl, apiKey, model, messages, temperature = 0.3, timeoutMs = 45000, maxTokens = undefined, signal }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature,
        messages,
        // 仅在显式收紧时下发（如 OCR JSON 输出 2000 tokens 足够），避免截断长回答
        ...(Number.isFinite(maxTokens) && maxTokens > 0 ? { max_tokens: maxTokens } : {}),
      }),
      signal: combineSignals(controller.signal, signal),
    });
    if (!resp.ok) throw new HttpError(resp.status, await resp.text().catch(() => ""));
    const data = await resp.json();
    const content = data.choices?.[0]?.message?.content ?? "";
    const usage = {
      in: data.usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join("")),
      out: data.usage?.completion_tokens ?? estimateTokens(content),
    };
    return { content, usage, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 流式对话（SSE 行解析：data: {...} / data: [DONE]）。
 * @param {(delta:string)=>void} onDelta
 * @returns {Promise<{content:string, usage:{in:number,out:number}, latencyMs:number}>}
 */
export async function chatStream({ baseUrl, apiKey, model, messages, temperature = 0.3, timeoutMs = 90000, signal }, onDelta) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, temperature, messages, stream: true }),
      signal: combineSignals(controller.signal, signal),
    });
    if (!resp.ok) throw new HttpError(resp.status, await resp.text().catch(() => ""));
    if (!resp.body) throw new Error("LLM 响应无流式 body");

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let usageIn = 0;
    let usageOut = 0;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const json = JSON.parse(payload);
          const delta = json.choices?.[0]?.delta?.content ?? "";
          if (delta) {
            content += delta;
            onDelta?.(delta);
          }
          if (json.usage) {
            usageIn = json.usage.prompt_tokens ?? usageIn;
            usageOut = json.usage.completion_tokens ?? usageOut;
          }
        } catch {
          /* 忽略半行/心跳等不可解析行 */
        }
      }
    }
    return {
      content,
      usage: {
        in: usageIn || estimateTokens(messages.map((m) => m.content).join("")),
        out: usageOut || estimateTokens(content),
      },
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

export const openAiCompatAdapter = { chatOnce, chatStream, estimateTokens };
