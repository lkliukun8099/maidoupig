/**
 * 内置模型预设（架构 §5：GLM-4V / Qwen-VL 视觉双预设 + 文本预设，OpenAI 兼容协议）。
 */

export const TEXT_PRESETS = [
  { id: "doubao", name: "豆包（火山方舟）", kind: "text", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seed-1-6-250615" },
  { id: "deepseek", name: "DeepSeek", kind: "text", baseUrl: "https://api.deepseek.com", model: "deepseek-chat" },
  { id: "glm", name: "智谱 GLM", kind: "text", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
  { id: "kimi", name: "Kimi（月之暗面）", kind: "text", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  { id: "custom", name: "自定义（OpenAI 兼容）", kind: "text", baseUrl: "", model: "" },
];

export const VISION_PRESETS = [
  // 提速优化①：OCR 默认走豆包极速多模态（flash），比思考型 seed-1-6 快数倍
  { id: "doubao-vision", name: "豆包视觉（火山方舟）", kind: "vision", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seed-1-6-flash-250828" },
  { id: "glm-4v", name: "GLM-4V（智谱）", kind: "vision", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4v-flash" },
  { id: "qwen-vl", name: "Qwen-VL（阿里百炼）", kind: "vision", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-vl-max" },
];

export const PRESETS = [...TEXT_PRESETS, ...VISION_PRESETS];

/** 默认路由策略：任务类型 → primary + 单级 fallbacks（全部默认接豆包，fallback 留空可在设置页自行追加） */
export const DEFAULT_ROUTE_POLICIES = {
  attribution: { primary: "doubao", fallbacks: [], timeoutMs: 45000 },
  variant_gen: { primary: "doubao", fallbacks: [], timeoutMs: 90000 },
  variant_check: { primary: "doubao", fallbacks: [], timeoutMs: 30000 },
  ask: { primary: "doubao", fallbacks: [], timeoutMs: 60000 },
  ocr_vision: { primary: "doubao-vision", fallbacks: [], timeoutMs: 45000 },
};

/** 估算价格（元 / 1M tokens，粗估用于成本展示，非账单依据） */
export const MODEL_PRICES = {
  "doubao-seed-1-6-250615": { in: 0.8, out: 8 },
  "doubao-seed-1-6-flash-250828": { in: 0.15, out: 1.5 }, // 粗估：极速版单价量级
  "deepseek-chat": { in: 1, out: 2 },
  "glm-4-flash": { in: 0.1, out: 0.1 },
  "glm-4v-flash": { in: 0.5, out: 0.5 },
  "glm-4v-plus": { in: 4, out: 4 },
  "moonshot-v1-8k": { in: 2, out: 10 },
  "qwen-vl-max": { in: 3, out: 9 },
};
