// 设置 API（W-F09 模型 Key 掩码 / W-F10 备份 / W-F15 管理口令 / 导出 / 成本统计）
import { apiGet, apiPost, apiPut, downloadWithAuth } from "./client";
import type {
  AuthStatus,
  BackupInfo,
  LlmPreset,
  ProviderMasked,
  RoutePolicy,
  SettingsDto,
} from "../types";

export interface ProviderInput {
  id: string;
  name?: string;
  kind?: "text" | "vision";
  baseUrl?: string;
  model?: string;
  /** '' = 不修改；'__CLEAR__' = 删除 */
  apiKey?: string;
  enabled?: boolean;
  remove?: boolean;
}

export interface SettingsPatch {
  providers?: ProviderInput[];
  routePolicies?: Record<string, RoutePolicy>;
  reviewDefaults?: { intervals: number[] };
}

export interface LlmTestResult {
  ok: boolean;
  latencyMs: number;
  model?: string;
  error?: string;
}

export const settingsApi = {
  get: () => apiGet<SettingsDto>("/api/settings"),
  update: (patch: SettingsPatch) => apiPut<SettingsDto>("/api/settings", patch),
  presets: () =>
    apiGet<{ presets: LlmPreset[]; defaultRoutePolicies: Record<string, RoutePolicy> }>(
      "/api/settings/presets"
    ),
  llmTest: (input: { preset?: string; baseUrl?: string; model?: string; apiKey?: string }) =>
    apiPost<LlmTestResult>("/api/settings/llm/test", input, { silent: true }),
  costStats: (rangeDays = 30) =>
    apiGet<{
      totalCny: number;
      totalCalls: number;
      byProvider: { provider: string; costCny: number; calls: number }[];
      byDay: { date: string; costCny: number; calls: number }[];
    }>(`/api/stats/cost?range=${rangeDays}d`),
  backupRun: () => apiPost<{ file: string }>("/api/backup/run"),
  backupList: () => apiGet<BackupInfo[]>("/api/backup/list"),
  /** 全量导出 zip（带鉴权头下载） */
  exportFull: () => downloadWithAuth("/api/export/full", `maiduo-export-${new Date().toISOString().slice(0, 10)}.zip`),
  exportCsv: (profileId: number) =>
    downloadWithAuth(`/api/export/mistakes.csv?profileId=${profileId}`, `mistakes-${profileId}.csv`),
};

export const authApi = {
  status: () => apiGet<AuthStatus>("/api/auth/status", { silent: true }),
  unlock: (password: string) =>
    apiPost<{ token: string; expiresAt: string }>("/api/auth/unlock", { password }, { silent: true }),
  setPassword: (oldPassword: string | null, newPassword: string) =>
    apiPut<{ enabled: boolean }>("/api/auth/password", { oldPassword, newPassword }),
};

export type { ProviderMasked };
