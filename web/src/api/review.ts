// 复习计划 API（W-F13，D-4 打开时懒计算）
import { apiGet, apiPost, apiPut } from "./client";
import type { ReviewOutcome, ReviewToday } from "../types";

export const reviewApi = {
  today: (profileId: number) => apiGet<ReviewToday>(`/api/review/today?profileId=${profileId}`),
  complete: (planId: number, isCorrect: boolean) =>
    apiPost<ReviewOutcome>(`/api/review/${planId}/complete`, { isCorrect }),
  getIntervals: (profileId: number) =>
    apiGet<{ intervals: number[] }>(`/api/review/config?profileId=${profileId}`),
  setIntervals: (profileId: number, intervals: number[]) =>
    apiPut<{ intervals: number[] }>("/api/review/config", { profileId, intervals }),
};
