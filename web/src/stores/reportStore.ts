// 诊断报告数据缓存（W-F12）
import { create } from "zustand";
import { reportApi } from "../api/report";
import { useAppStore } from "./appStore";
import type { ReportDto } from "../types";

interface ReportState {
  report: ReportDto | null;
  rangeDays: number;
  loading: boolean;
  setRangeDays: (days: number) => void;
  fetchReport: () => Promise<void>;
}

export const useReportStore = create<ReportState>((set, get) => ({
  report: null,
  rangeDays: 30,
  loading: false,

  setRangeDays: (days) => {
    set({ rangeDays: days });
    void get().fetchReport();
  },

  fetchReport: async () => {
    const pid = useAppStore.getState().currentProfileId;
    if (!pid) return;
    set({ loading: true });
    try {
      const report = await reportApi.mastery(pid, get().rangeDays);
      set({ report });
    } finally {
      set({ loading: false });
    }
  },
}));
