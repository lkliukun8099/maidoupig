// 知识图谱 API（W-F06）
import { apiGet } from "./client";
import type { KgNode, KgTree } from "../types";

export const kgApi = {
  tree: (subjectId: number) => apiGet<KgTree>(`/api/kg/tree?subjectId=${subjectId}`),
  search: (subjectId: number, q: string) =>
    apiGet<KgNode[]>(`/api/kg/search?subjectId=${subjectId}&q=${encodeURIComponent(q)}`),
};
