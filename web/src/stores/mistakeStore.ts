// 错题域状态：列表筛选/分页 + 详情（profileId 全局注入，切换 profile 缓存失效）
import { create } from "zustand";
import { mistakeApi } from "../api/mistake";
import { useAppStore } from "./appStore";
import type { MistakeDetail, MistakeQuery, MistakeSummary, Page, Tag } from "../types";

interface MistakeState {
  query: MistakeQuery;
  pageData: Page<MistakeSummary> | null;
  loading: boolean;
  detail: MistakeDetail | null;
  detailLoading: boolean;
  tags: Tag[];
  setQuery: (patch: Partial<MistakeQuery>) => void;
  fetchList: () => Promise<void>;
  fetchDetail: (id: number) => Promise<void>;
  clearDetail: () => void;
  fetchTags: () => Promise<void>;
  remove: (id: number) => Promise<void>;
  /** profile 切换时调用：清空缓存 */
  invalidate: () => void;
}

const DEFAULT_QUERY: MistakeQuery = { page: 1, pageSize: 20 };
const pid = (): number => useAppStore.getState().currentProfileId;

export const useMistakeStore = create<MistakeState>((set, get) => ({
  query: DEFAULT_QUERY,
  pageData: null,
  loading: false,
  detail: null,
  detailLoading: false,
  tags: [],

  setQuery: (patch) => {
    set((s) => ({ query: { ...s.query, ...patch, page: patch.page ?? 1 } }));
    void get().fetchList();
  },

  fetchList: async () => {
    if (!pid()) return;
    set({ loading: true });
    try {
      const pageData = await mistakeApi.list(pid(), get().query);
      set({ pageData });
    } finally {
      set({ loading: false });
    }
  },

  fetchDetail: async (id) => {
    set({ detailLoading: true });
    try {
      const detail = await mistakeApi.get(id);
      set({ detail });
    } finally {
      set({ detailLoading: false });
    }
  },

  clearDetail: () => set({ detail: null }),

  fetchTags: async () => {
    if (!pid()) return;
    const tags = await mistakeApi.tagList(pid());
    set({ tags });
  },

  remove: async (id) => {
    await mistakeApi.delete(id);
    await get().fetchList();
  },

  invalidate: () =>
    set({ query: DEFAULT_QUERY, pageData: null, detail: null, tags: [] }),
}));
