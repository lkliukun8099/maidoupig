// 变式题 API（W-F07/08 SSE 生成 + W-F14 作答）
import { apiGet, apiPost, fetchSSE } from "./client";
import type { AttemptFeedback, VariantQuestion } from "../types";

export interface GenerateHandlers {
  onChunk?: (delta: string) => void;
  onVariant?: (variant: VariantQuestion) => void;
  onDone?: (info: { usage: { in: number; out: number }; degraded: boolean; model?: string }) => void;
}

export const variantApi = {
  /** SSE 流式生成：chunk(题干增量) / variant(完整一道) / done / error */
  generate: async (mistakeId: number, count: number, handlers: GenerateHandlers): Promise<void> => {
    await fetchSSE("/api/variants/generate", { mistakeId, count }, {
      onEvent: (event, data) => {
        if (event === "chunk" && handlers.onChunk) {
          handlers.onChunk((data as { delta: string }).delta);
        } else if (event === "variant" && handlers.onVariant) {
          handlers.onVariant(data as VariantQuestion);
        } else if (event === "done" && handlers.onDone) {
          handlers.onDone(data as { usage: { in: number; out: number }; degraded: boolean; model?: string });
        }
      },
    });
  },
  trainQueue: (profileId: number, limit = 20) =>
    apiGet<VariantQuestion[]>(`/api/variants/train-queue?profileId=${profileId}&limit=${limit}`),
  submitAttempt: (variantId: number, input: { answer: string; durationMs?: number; profileId: number }) =>
    apiPost<AttemptFeedback>(`/api/variants/${variantId}/attempts`, input),
};
