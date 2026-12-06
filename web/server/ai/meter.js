/**
 * 计量器（架构 §5）：写 call_log（usage 缺失按 chars/4 估算），成本按模型价格表粗估。
 * Key/请求内容永不落盘，仅存 request_hash。
 */
import { insertCallLog } from "../db/dao/callLog.js";
import { MODEL_PRICES } from "./presets.js";
import { logLine } from "../utils/pii.js";

export function estimateCostCny(model, tokensIn, tokensOut) {
  const price = MODEL_PRICES[model];
  if (!price) return 0;
  return (tokensIn * price.in + tokensOut * price.out) / 1_000_000;
}

export class Meter {
  /** @param {import('../db/index.js').Db} db */
  constructor(db) {
    this.db = db;
  }

  /**
   * 记录一次调用（计量失败不影响业务主流程）。
   * entry: {provider, model, taskType, tokensIn, tokensOut, latencyMs, status, errorCode, requestHash}
   */
  record(entry) {
    try {
      insertCallLog(this.db.raw(), {
        ...entry,
        costCny: estimateCostCny(entry.model, entry.tokensIn ?? 0, entry.tokensOut ?? 0),
      });
    } catch (err) {
      logLine("error", "call_log 写入失败", { error: String(err?.message ?? err) });
    }
  }
}
