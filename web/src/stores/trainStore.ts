// 训练域状态：变式 SSE 流式生成 + 今日训练作答反馈（只存会话态）
import { create } from "zustand";
import { variantApi } from "../api/variant";
import { useAppStore } from "./appStore";
import type { AttemptFeedback, VariantQuestion } from "../types";

interface TrainState {
  /** 流式生成中的变式（逐条到达） */
  drafts: VariantQuestion[];
  /** 流式题干增量（chunk 累积，展示生成过程） */
  streamText: string;
  generating: boolean;
  degraded: boolean;
  queue: VariantQuestion[];
  queueLoading: boolean;
  feedbacks: Record<number, AttemptFeedback>;
  submitting: boolean;

  generate: (mistakeId: number, count: number) => Promise<void>;
  clearDrafts: () => void;
  loadQueue: () => Promise<void>;
  submitAnswer: (variantId: number, answer: string, durationMs?: number) => Promise<AttemptFeedback | null>;
}

const pid = (): number => useAppStore.getState().currentProfileId;

export const useTrainStore = create<TrainState>((set, get) => ({
  drafts: [],
  streamText: "",
  generating: false,
  degraded: false,
  queue: [],
  queueLoading: false,
  feedbacks: {},
  submitting: false,

  generate: async (mistakeId, count) => {
    set({ generating: true, drafts: [], streamText: "", degraded: false });
    try {
      await variantApi.generate(mistakeId, count, {
        onChunk: (delta) => set((s) => ({ streamText: s.streamText + delta })),
        onVariant: (variant) => set((s) => ({ drafts: [...s.drafts, variant] })),
        onDone: (info) => set({ degraded: info.degraded }),
      });
    } finally {
      set({ generating: false });
    }
  },

  clearDrafts: () => set({ drafts: [], streamText: "", degraded: false }),

  loadQueue: async () => {
    if (!pid()) return;
    set({ queueLoading: true });
    try {
      const queue = await variantApi.trainQueue(pid(), 20);
      set({ queue });
    } finally {
      set({ queueLoading: false });
    }
  },

  submitAnswer: async (variantId, answer, durationMs) => {
    set({ submitting: true });
    try {
      const feedback = await variantApi.submitAttempt(variantId, {
        answer,
        durationMs,
        profileId: pid(),
      });
      set((s) => ({ feedbacks: { ...s.feedbacks, [variantId]: feedback } }));
      return feedback;
    } catch {
      return null; // 统一弹错已由 client 处理
    } finally {
      set({ submitting: false });
    }
  },
}));
