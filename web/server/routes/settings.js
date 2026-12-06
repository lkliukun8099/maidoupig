/**
 * 设置路由（W-F09 + W-F10 成本统计 P1 预留）：
 * 读（Key 一律掩码）/ 写（🔒admin）/ 连通性测试 / 内置预设 / 成本统计。
 * 本路由同时挂载于 /api/settings 与 /api/stats（/cost）。
 */
import { Router } from "express";
import { AppError, wrap, ok } from "../errors.js";
import { PRESETS, DEFAULT_ROUTE_POLICIES } from "../ai/presets.js";
import { chatOnce } from "../ai/openaiCompat.js";
import { costStats } from "../db/dao/callLog.js";
import { maskPii } from "../utils/pii.js";

export default function settingsRouter(ctx) {
  const r = Router();
  const { config, exporter, requireAdmin } = ctx;

  // ---- 读取设置（掩码视图 + 存储用量） ----
  r.get(
    "/",
    wrap(async (req, res) => {
      ok(res, { ...config.getMasked(), storageUsage: exporter.storageUsage() });
    })
  );

  // ---- 部分更新（🔒admin） ----
  r.put(
    "/",
    requireAdmin,
    wrap(async (req, res) => {
      const b = req.body ?? {};
      // providers: [{id, name?, kind?, baseUrl?, model?, apiKey?, enabled?}]（apiKey ''=不改 '__CLEAR__'=删除）
      if (Array.isArray(b.providers)) {
        for (const p of b.providers) {
          if (!p?.id) throw AppError.invalidParam("provider 缺少 id");
          if (p.remove) {
            config.removeProvider(p.id);
          } else {
            config.upsertProvider(p);
          }
        }
      }
      if (b.routePolicies && typeof b.routePolicies === "object") {
        for (const [taskType, policy] of Object.entries(b.routePolicies)) {
          config.setRoutePolicy(taskType, {
            primary: policy.primary ?? "",
            fallbacks: Array.isArray(policy.fallbacks) ? policy.fallbacks : [],
            timeoutMs: Number(policy.timeoutMs) || 45000,
          });
        }
      }
      if (b.reviewDefaults?.intervals) {
        config.data.reviewDefaults = { intervals: b.reviewDefaults.intervals.map(Number) };
        config.save();
      }
      ok(res, config.getMasked());
    })
  );

  // ---- 内置预设 ----
  r.get(
    "/presets",
    wrap(async (req, res) => {
      ok(res, { presets: PRESETS, defaultRoutePolicies: DEFAULT_ROUTE_POLICIES });
    })
  );

  // ---- 连通性测试（不保存，apiKey 缺省=用已存配置） ----
  r.post(
    "/llm/test",
    wrap(async (req, res) => {
      const b = req.body ?? {};
      const preset = PRESETS.find((p) => p.id === b.preset);
      const stored = b.preset ? config.getProvider(b.preset) : null;
      const baseUrl = (b.baseUrl || stored?.baseUrl || preset?.baseUrl || "").replace(/\/+$/, "");
      const model = b.model || stored?.model || preset?.model || "";
      const apiKey = b.apiKey || stored?.apiKey || req.get("X-LLM-Override") || "";
      if (!baseUrl || !model) throw AppError.invalidParam("缺少 baseUrl 或 model");
      if (!apiKey) throw new AppError(4003, "未配置 API Key，无法测试连通性");
      const started = Date.now();
      try {
        const result = await chatOnce({
          baseUrl,
          apiKey,
          model,
          messages: [{ role: "user", content: "ping，请回复 pong" }],
          temperature: 0,
          timeoutMs: 20000,
        });
        ok(res, { ok: true, latencyMs: Date.now() - started, model });
      } catch (err) {
        // B3 修复：上游错误消息可能回显完整 Key，透传前必须掩码
        const safeMsg = maskPii(String(err?.message ?? err))
          .split(apiKey).join("***") // 双保险：显式抹除本次请求使用的 Key
          .slice(0, 200);
        ok(res, { ok: false, latencyMs: Date.now() - started, error: safeMsg });
      }
    })
  );

  // ---- 成本统计（P1 预留，/api/stats/cost） ----
  r.get(
    "/cost",
    wrap(async (req, res) => {
      const days = Math.min(365, Number(req.query.rangeDays ?? req.query.range ?? 30));
      ok(res, costStats(ctx.db.raw(), days));
    })
  );

  return r;
}
