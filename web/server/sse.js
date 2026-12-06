/**
 * SSE 写出助手（架构 §4.2）：POST + text/event-stream。
 * 事件集固定为 chunk / variant / done / error（ask 端点用 chunk / result / done / error）。
 */

/** 初始化 SSE 响应头 */
export function sseBegin(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
}

/** 发送一个事件 */
export function sseSend(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

/** 发送 done 事件并结束（done 必带 usage 与 degraded 标记） */
export function sseFinish(res, payload) {
  sseSend(res, "done", {
    usage: payload.usage ?? { in: 0, out: 0 },
    degraded: payload.degraded ?? false,
    ...(payload.model ? { model: payload.model } : {}),
    ...(payload.extra ?? {}),
  });
  res.end();
}

/** 发送 error 事件并结束（服务端断线前必发 error） */
export function sseError(res, code, message) {
  if (res.writableEnded) return;
  sseSend(res, "error", { code, message });
  res.end();
}

/**
 * 通用包装：运行 producer(emit, signal)，自动处理异常 → error 事件。
 * B4：注册 req close 事件 → AbortController.abort()，客户端断连即中止上游 LLM 请求，
 * signal 透传 Gateway → 适配器 fetch，避免空跑浪费 token；emit 在断连后变为 no-op。
 */
export async function sseRoute(req, res, producer) {
  const controller = new AbortController();
  // B8 修复：必须用 res.on("close")——Node 中 req "close" 在请求体被 express.json()
  // 消费完即触发（req.complete 语义），会误 abort；res "close" 才是真实断连信号。
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  sseBegin(res);
  const emit = (event, data) => {
    if (!controller.signal.aborted) sseSend(res, event, data);
  };
  try {
    await producer(emit, controller.signal);
  } catch (err) {
    if (controller.signal.aborted || res.writableEnded) return; // 客户端已断开，静默收尾
    sseError(res, err?.code ?? 1003, err?.message ?? "内部错误");
  }
}
