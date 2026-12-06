// 问一问 API（W-F17 P1，chat-web 迁移，SSE 对话）
import { fetchSSE } from "./client";

export interface AskHandlers {
  onChunk: (delta: string) => void;
  onDone?: (info: { usage: { in: number; out: number }; degraded: boolean; model?: string }) => void;
}

export const askApi = {
  stream: async (
    profileId: number,
    question: string,
    myAnswer: string | undefined,
    handlers: AskHandlers
  ): Promise<void> => {
    await fetchSSE("/api/ask/stream", { profileId, question, myAnswer: myAnswer ?? null }, {
      onEvent: (event, data) => {
        if (event === "chunk") handlers.onChunk((data as { delta: string }).delta);
        else if (event === "done") {
          handlers.onDone?.(data as { usage: { in: number; out: number }; degraded: boolean; model?: string });
        }
      },
    });
  },
};
