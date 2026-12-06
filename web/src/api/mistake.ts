// 错题 API（W-F01/02/04 + 标签）
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "./client";
import type {
  Mistake,
  MistakeDetail,
  MistakePatch,
  MistakeQuery,
  MistakeSummary,
  Page,
  Tag,
} from "../types";

function qs(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const mistakeApi = {
  /** 图片建题（multipart，≤10MB） */
  createFromImage: (image: File | Blob, opts: { profileId: number; subjectId?: number | null; processedImage?: File | Blob }) => {
    const fd = new FormData();
    fd.append("image", image, "source.jpg");
    if (opts.processedImage) fd.append("processedImage", opts.processedImage, "processed.png");
    fd.append("profileId", String(opts.profileId));
    if (opts.subjectId) fd.append("subjectId", String(opts.subjectId));
    return apiPost<Mistake>("/api/mistakes", undefined, { formData: fd });
  },
  /** 手动文字录入 */
  createFromText: (dto: {
    profileId: number;
    subjectId?: number | null;
    ocrText: string;
    ocrLatex?: string | null;
    studentAnswer?: string | null;
    correctAnswer?: string | null;
    chapter?: string | null;
    questionType?: string | null;
    source?: string | null;
  }) => apiPost<Mistake>("/api/mistakes/text", dto),
  list: (profileId: number, query: MistakeQuery) =>
    apiGet<Page<MistakeSummary>>(`/api/mistakes${qs({ profileId, ...query })}`),
  get: (id: number) => apiGet<MistakeDetail>(`/api/mistakes/${id}`),
  update: (id: number, patch: MistakePatch) =>
    apiPatch<Mistake>(`/api/mistakes/${id}`, patch),
  delete: (id: number) => apiDelete<Record<string, never>>(`/api/mistakes/${id}`),
  tagList: (profileId: number) => apiGet<Tag[]>(`/api/tags${qs({ profileId })}`),
  tagCreate: (profileId: number, name: string, color?: string) =>
    apiPost<{ id: number }>("/api/tags", { profileId, name, color: color ?? null }),
  setTags: (mistakeId: number, tagIds: number[]) =>
    apiPut<Tag[]>(`/api/mistakes/${mistakeId}/tags`, { tagIds }),
};
