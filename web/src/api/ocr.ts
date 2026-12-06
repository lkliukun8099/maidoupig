// OCR API（W-F03：GLM-4V / Qwen-VL 视觉识别；4003 引导手动录入）
import { apiPost } from "./client";
import type { OcrResult } from "../types";

export const ocrApi = {
  run: (mistakeId: number, preset?: string) =>
    apiPost<OcrResult>("/api/ocr/run", { mistakeId, preset: preset ?? null }),
};
