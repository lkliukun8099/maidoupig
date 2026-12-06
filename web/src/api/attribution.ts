// 归因 API（W-F05：规则先行→LLM，降级带 degraded 标记）
import { apiPost } from "./client";
import type { Attribution, AttributionMode } from "../types";

export const attributionApi = {
  run: (mistakeId: number, mode: AttributionMode = "auto") =>
    apiPost<Attribution>("/api/attribution/run", { mistakeId, mode }),
  confirm: (input: {
    attributionId: number;
    editedCauseLabel?: string;
    editedKgNodeId?: number;
  }) =>
    apiPost<Attribution>(`/api/attribution/${input.attributionId}/confirm`, {
      editedCauseLabel: input.editedCauseLabel ?? null,
      editedKgNodeId: input.editedKgNodeId ?? null,
    }),
};
