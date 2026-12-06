// 今日面板：到期复习（懒计算 + 角标）/ 待分析队列 / 薄弱预警
import React, { useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
  Stack,
  Typography,
} from "@mui/material";
import { useNavigate } from "react-router-dom";
import { reviewApi } from "../api/review";
import { mistakeApi } from "../api/mistake";
import { reportApi } from "../api/report";
import { useAppStore } from "../stores/appStore";
import DueReviewCard from "../components/DueReviewCard";
import type { HeatCell, ReviewToday } from "../types";

export default function HomePage(): React.JSX.Element {
  const navigate = useNavigate();
  const profileId = useAppStore((s) => s.currentProfileId);
  const [loading, setLoading] = useState(true);
  const [today, setToday] = useState<ReviewToday | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [weakCells, setWeakCells] = useState<HeatCell[]>([]);

  const load = async () => {
    if (!profileId) return;
    setLoading(true);
    try {
      const [reviews, pendingPage, report] = await Promise.all([
        reviewApi.today(profileId).catch(() => null),
        mistakeApi
          .list(profileId, { status: "pending_analysis", page: 1, pageSize: 1 })
          .catch(() => ({ total: 0 })),
        reportApi.mastery(profileId, 30).catch(() => null),
      ]);
      setToday(reviews);
      setPendingCount(pendingPage.total);
      setWeakCells(report?.heatmap.filter((c) => c.score < 0.5).slice(0, 5) ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  if (loading && !today) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  const dueCount = today?.dueCount ?? 0;

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 2 }}>
        <Typography variant="h5" fontWeight={700}>
          今日面板
        </Typography>
        {dueCount > 0 && (
          <Badge badgeContent={dueCount} color="error">
            <Chip size="small" color="primary" label="到期复习" />
          </Badge>
        )}
      </Stack>

      <Grid container spacing={2}>
        {/* 今日复习 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="subtitle1" fontWeight={600}>
                  今日复习
                </Typography>
                <Chip color={dueCount > 0 ? "error" : "default"} size="small" label={`${dueCount} 项到期`} />
              </Stack>
              {dueCount === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  今天没有到期复习{today?.completedToday ? `，已完成 ${today.completedToday} 项` : ""}，去录入新错题吧。
                </Typography>
              ) : (
                <>
                  {(today?.items ?? []).slice(0, 3).map((item) => (
                    <DueReviewCard key={item.planId} item={item} onDone={() => void load()} />
                  ))}
                  {dueCount > 3 && (
                    <Button size="small" onClick={() => navigate("/train")}>
                      查看全部 {dueCount} 项 →
                    </Button>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* 待分析队列 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle1" fontWeight={600}>
                  待深度分析
                </Typography>
                <Chip size="small" color={pendingCount > 0 ? "warning" : "default"} label={`${pendingCount} 题`} />
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {pendingCount > 0
                  ? "进入错题详情可触发 AI 深判；未配置 Key 时自动使用本地规则引擎。"
                  : "所有错题均已完成分析。"}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                <Button size="small" variant="contained" onClick={() => navigate("/new")}>
                  录入错题
                </Button>
                <Button size="small" onClick={() => navigate("/mistakes")}>
                  查看错题本
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        {/* 薄弱预警 */}
        <Grid item xs={12}>
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1 }}>
                薄弱知识点预警（Top 5）
              </Typography>
              {weakCells.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  暂无作答数据，完成几次变式训练后这里会给出薄弱预警。
                </Typography>
              ) : (
                <Stack spacing={0.5}>
                  {weakCells.map((cell) => (
                    <Stack key={cell.kgNodeId} direction="row" spacing={1} alignItems="center">
                      <Chip
                        size="small"
                        color={cell.score < 0.4 ? "error" : "warning"}
                        label={`${(cell.score * 100).toFixed(0)}%`}
                        sx={{ width: 64 }}
                      />
                      <Typography variant="body2">
                        {cell.nodePath.join(" → ") || cell.nodeName}（作答 {cell.attempts} 次）
                      </Typography>
                    </Stack>
                  ))}
                  <Button size="small" sx={{ alignSelf: "flex-start", mt: 1 }} onClick={() => navigate("/report")}>
                    查看完整诊断报告
                  </Button>
                </Stack>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
}
