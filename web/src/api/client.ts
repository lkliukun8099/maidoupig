// fetch 统一封装（替代桌面版 invoke）：错误 unwrap + 全局弹错 + fetchSSE 流式读取（架构 §4.2）
// adminToken / 本机覆盖 Key 直接读 localStorage，避免与 appStore 循环依赖。
import type { AppError } from "../types";

const LS_ADMIN_TOKEN = "maiduo.adminToken";
const LS_LLM_OVERRIDE = "maiduo.llmOverrideKey";

export function getAdminToken(): string {
  return localStorage.getItem(LS_ADMIN_TOKEN) ?? "";
}
export function setAdminToken(token: string): void {
  if (token) localStorage.setItem(LS_ADMIN_TOKEN, token);
  else localStorage.removeItem(LS_ADMIN_TOKEN);
}
export function getLlmOverride(): string {
  return localStorage.getItem(LS_LLM_OVERRIDE) ?? "";
}
export function setLlmOverride(key: string): void {
  if (key) localStorage.setItem(LS_LLM_OVERRIDE, key);
  else localStorage.removeItem(LS_LLM_OVERRIDE);
}

export class ApiError extends Error implements AppError {
  code: number;
  detail?: string;
  httpStatus: number;

  constructor(err: AppError, httpStatus: number) {
    super(err.message);
    this.code = err.code;
    this.detail = err.detail;
    this.httpStatus = httpStatus;
  }
}

/** 全局弹错回调（由 appStore 在 bootstrap 时注入，避免循环依赖） */
let notifier: ((severity: "error" | "success" | "info" | "warning", message: string) => void) | null =
  null;
export function injectNotifier(fn: typeof notifier): void {
  notifier = fn;
}

function headers(base?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { ...(base ?? {}) };
  const token = getAdminToken();
  if (token) h["X-Admin-Token"] = token;
  const override = getLlmOverride();
  if (override) h["X-LLM-Override"] = override;
  return h;
}

/**
 * REST 调用：成功返回 data；失败抛 ApiError 并全局弹错（silent=true 时不弹）。
 */
export async function apiFetch<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  opts: { silent?: boolean; formData?: FormData } = {}
): Promise<T> {
  const resp = await fetch(path, {
    method,
    headers: opts.formData ? headers() : headers({ "Content-Type": "application/json" }),
    body: opts.formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  let payload: { code?: number; data?: T; message?: string; detail?: string } | null = null;
  try {
    payload = await resp.json();
  } catch {
    /* 非 JSON 响应 */
  }
  if (!resp.ok || !payload || payload.code !== 0) {
    const err = new ApiError(
      {
        code: payload?.code ?? 1003,
        message: payload?.message ?? `请求失败（HTTP ${resp.status}）`,
        detail: payload?.detail,
      },
      resp.status
    );
    if (!opts.silent) {
      notifier?.("error", `[${err.code}] ${err.message}${err.detail ? `（${err.detail}）` : ""}`);
    }
    throw err;
  }
  return payload.data as T;
}

export const apiGet = <T>(path: string, opts?: { silent?: boolean }) =>
  apiFetch<T>("GET", path, undefined, opts);
export const apiPost = <T>(path: string, body?: unknown, opts?: { silent?: boolean; formData?: FormData }) =>
  apiFetch<T>("POST", path, body, opts);
export const apiPut = <T>(path: string, body?: unknown, opts?: { silent?: boolean }) =>
  apiFetch<T>("PUT", path, body, opts);
export const apiPatch = <T>(path: string, body?: unknown, opts?: { silent?: boolean }) =>
  apiFetch<T>("PATCH", path, body, opts);
export const apiDelete = <T>(path: string, opts?: { silent?: boolean }) =>
  apiFetch<T>("DELETE", path, undefined, opts);

export interface SseHandlers {
  onEvent: (event: string, data: unknown) => void;
  onError?: (err: ApiError) => void;
}

/**
 * SSE 调用（POST + ReadableStream 行缓冲解析，架构 §4.2）。
 * 断线/非 2xx 统一转 ApiError 弹错。
 */
export async function fetchSSE(path: string, body: unknown, handlers: SseHandlers): Promise<void> {
  let resp: Response;
  try {
    resp = await fetch(path, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json", Accept: "text/event-stream" }),
      body: JSON.stringify(body ?? {}),
    });
  } catch (e) {
    const err = new ApiError({ code: 1003, message: "网络连接失败，请检查服务是否在线" }, 0);
    notifier?.("error", err.message);
    handlers.onError?.(err);
    throw err;
  }
  if (!resp.ok || !resp.body) {
    let message = `请求失败（HTTP ${resp.status}）`;
    let code = 1003;
    try {
      const j = await resp.json();
      message = j.message ?? message;
      code = j.code ?? code;
    } catch {
      /* ignore */
    }
    const err = new ApiError({ code, message }, resp.status);
    notifier?.("error", `[${err.code}] ${err.message}`);
    handlers.onError?.(err);
    throw err;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "";
  let dataLines: string[] = [];

  const dispatch = (): void => {
    if (!event || dataLines.length === 0) {
      event = "";
      dataLines = [];
      return;
    }
    try {
      const data = JSON.parse(dataLines.join("\n"));
      handlers.onEvent(event, data);
    } catch {
      /* 忽略不可解析事件 */
    }
    event = "";
    dataLines = [];
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).replace(/\r$/, "");
      buffer = buffer.slice(idx + 1);
      if (line === "") {
        dispatch();
      } else if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
  }
  dispatch();
}

/** 图片相对路径 → 可访问 URL */
export function fileUrl(rel: string | null | undefined): string {
  return rel ? `/api/files/${rel}` : "";
}

/** 带鉴权头的文件下载（导出 zip/csv 用） */
export async function downloadWithAuth(path: string, filename: string): Promise<void> {
  const resp = await fetch(path, { headers: headers() });
  if (!resp.ok) {
    let message = `下载失败（HTTP ${resp.status}）`;
    try {
      const j = await resp.json();
      message = j.message ?? message;
    } catch {
      /* ignore */
    }
    notifier?.("error", message);
    throw new Error(message);
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
