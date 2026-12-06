// 全局应用状态：bootstrap（onboarding 守卫）/ profile 切换 / 管理解锁态 / 全局通知 / 主题
import { create } from "zustand";
import { apiGet, injectNotifier, getAdminToken, setAdminToken, getLlmOverride, setLlmOverride } from "../api/client";
import { profileApi } from "../api/profile";
import type { HealthDto, Profile } from "../types";

export interface Notice {
  severity: "success" | "info" | "warning" | "error";
  message: string;
}

const LS_PROFILE_ID = "maiduo.currentProfileId";

interface AppState {
  bootstrapped: boolean;
  onboardingDone: boolean;
  darkMode: boolean;
  notice: Notice | null;
  profiles: Profile[];
  currentProfileId: number;
  /** 管理口令是否已解锁（会话内） */
  adminUnlocked: boolean;
  llmOverrideKey: string;

  bootstrap: () => Promise<void>;
  fetchProfiles: () => Promise<void>;
  setProfile: (id: number) => void;
  notify: (notice: Notice) => void;
  closeNotice: () => void;
  toggleDarkMode: () => void;
  setAdmin: (token: string) => void;
  clearAdmin: () => void;
  setOverrideKey: (key: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  bootstrapped: false,
  onboardingDone: false,
  darkMode: localStorage.getItem("maiduo.darkMode") === "1",
  notice: null,
  profiles: [],
  currentProfileId: Number(localStorage.getItem(LS_PROFILE_ID) ?? 0),
  adminUnlocked: Boolean(getAdminToken()),
  llmOverrideKey: getLlmOverride(),

  bootstrap: async () => {
    // 注入全局弹错（避免 client ↔ store 循环依赖）
    injectNotifier((severity, message) => get().notify({ severity, message }));
    try {
      const health = await apiGet<HealthDto>("/api/health", { silent: true });
      set({ onboardingDone: health.onboardingDone });
      if (health.onboardingDone) {
        await get().fetchProfiles();
      }
    } catch {
      // 服务不可达：保持未引导态，展示加载中由用户刷新
    } finally {
      set({ bootstrapped: true });
    }
  },

  fetchProfiles: async () => {
    const profiles = await profileApi.list();
    const cur = get().currentProfileId;
    const valid = profiles.some((p) => p.id === cur);
    const nextId = valid ? cur : (profiles[0]?.id ?? 0);
    localStorage.setItem(LS_PROFILE_ID, String(nextId));
    set({ profiles, currentProfileId: nextId });
  },

  setProfile: (id) => {
    localStorage.setItem(LS_PROFILE_ID, String(id));
    set({ currentProfileId: id });
  },

  notify: (notice) => set({ notice }),
  closeNotice: () => set({ notice: null }),
  toggleDarkMode: () => {
    const next = !get().darkMode;
    localStorage.setItem("maiduo.darkMode", next ? "1" : "0");
    set({ darkMode: next });
  },

  setAdmin: (token) => {
    setAdminToken(token);
    set({ adminUnlocked: true });
  },
  clearAdmin: () => {
    setAdminToken("");
    set({ adminUnlocked: false });
  },
  setOverrideKey: (key) => {
    setLlmOverride(key);
    set({ llmOverrideKey: key });
  },
}));
