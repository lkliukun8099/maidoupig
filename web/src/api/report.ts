// 诊断报告 API（W-F12）
import { apiGet } from "./client";
import type { ReportDto } from "../types";

export const reportApi = {
  mastery: (profileId: number, rangeDays = 30) =>
    apiGet<ReportDto>(`/api/report/mastery?profileId=${profileId}&range=${rangeDays}d`),
};
