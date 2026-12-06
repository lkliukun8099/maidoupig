// 设置域状态：模型 Key（掩码）/ 预设 / 复习间隔 / 备份 / 管理口令
import { create } from "zustand";
import { settingsApi, authApi, type SettingsPatch, type LlmTestResult } from "../api/settings";
import { reviewApi } from "../api/review";
import { useAppStore } from "./appStore";
import type { AuthStatus, BackupInfo, LlmPreset, RoutePolicy, SettingsDto } from "../types";

interface SettingsState {
  settings: SettingsDto | null;
  presets: LlmPreset[];
  defaultRoutePolicies: Record<string, RoutePolicy>;
  backups: BackupInfo[];
  reviewIntervals: number[];
  authStatus: AuthStatus | null;
  loading: boolean;

  fetchSettings: () => Promise<void>;
  fetchPresets: () => Promise<void>;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
  testLlm: (input: { preset?: string; baseUrl?: string; model?: string; apiKey?: string }) => Promise<LlmTestResult>;
  fetchBackups: () => Promise<void>;
  runBackup: () => Promise<void>;
  fetchReviewIntervals: () => Promise<void>;
  setReviewIntervals: (intervals: number[]) => Promise<void>;
  fetchAuthStatus: () => Promise<void>;
  unlock: (password: string) => Promise<boolean>;
  setPassword: (oldPassword: string | null, newPassword: string) => Promise<void>;
}

const pid = (): number => useAppStore.getState().currentProfileId;

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: null,
  presets: [],
  defaultRoutePolicies: {},
  backups: [],
  reviewIntervals: [1, 3, 7, 15, 30],
  authStatus: null,
  loading: false,

  fetchSettings: async () => {
    set({ loading: true });
    try {
      const settings = await settingsApi.get();
      set({ settings });
    } finally {
      set({ loading: false });
    }
  },
  fetchPresets: async () => {
    const r = await settingsApi.presets();
    set({ presets: r.presets, defaultRoutePolicies: r.defaultRoutePolicies });
  },
  updateSettings: async (patch) => {
    const settings = await settingsApi.update(patch);
    set({ settings });
  },
  testLlm: (input) => settingsApi.llmTest(input),
  fetchBackups: async () => {
    const backups = await settingsApi.backupList();
    set({ backups });
  },
  runBackup: async () => {
    await settingsApi.backupRun();
    await get().fetchBackups();
  },
  fetchReviewIntervals: async () => {
    if (!pid()) return;
    const r = await reviewApi.getIntervals(pid());
    set({ reviewIntervals: r.intervals });
  },
  setReviewIntervals: async (intervals) => {
    await reviewApi.setIntervals(pid(), intervals);
    set({ reviewIntervals: intervals });
  },
  fetchAuthStatus: async () => {
    const authStatus = await authApi.status();
    set({ authStatus });
  },
  unlock: async (password) => {
    try {
      const r = await authApi.unlock(password);
      if (r.token) {
        useAppStore.getState().setAdmin(r.token);
        await get().fetchAuthStatus();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },
  setPassword: async (oldPassword, newPassword) => {
    await authApi.setPassword(oldPassword, newPassword);
    await get().fetchAuthStatus();
  },
}));
