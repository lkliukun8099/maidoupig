// Onboarding API（架构 §6 五步向导）
import { apiGet, apiPost } from "./client";
import type { InitDataDirResult, OnboardingStatus, Profile } from "../types";

export interface OnboardingCompleteInput {
  profileName: string;
  avatar?: string;
  llm?: { preset: string; baseUrl?: string; model?: string; apiKey: string };
  adminPassword?: string;
}

export const onboardingApi = {
  status: () => apiGet<OnboardingStatus>("/api/onboarding/status", { silent: true }),
  initDataDir: (path: string) =>
    apiPost<InitDataDirResult>("/api/onboarding/init-data-dir", { path }),
  complete: (input: OnboardingCompleteInput) =>
    apiPost<{ profile: Profile }>("/api/onboarding/complete", input),
};
