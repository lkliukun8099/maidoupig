// 档案 API（W-F11 多成员切换）
import { apiGet, apiPatch, apiPost } from "./client";
import type { Profile } from "../types";

export const profileApi = {
  list: () => apiGet<Profile[]>("/api/profiles"),
  create: (name: string, avatar?: string) => apiPost<Profile>("/api/profiles", { name, avatar }),
  update: (id: number, patch: { name?: string; avatar?: string }) =>
    apiPatch<Profile>(`/api/profiles/${id}`, patch),
};
