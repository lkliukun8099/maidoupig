// 今日训练：今日复习队列（自评推进，懒计算）+ 变式作答（判分即时反馈，W-F14 闭环）
import React, { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { reviewApi } from "../api/review";
import { useTrainStore } from "../stores/trainStore";
import { useAppStore } from "../stores/appStore";
import LatexText from "../components/LatexText";
import DueReviewCard from "../components/DueReviewCard";
import type { ReviewItem } from "../types";
import { variantTypeText, difficultyText } from "../utils/format";

/** 变式作答卡片 */
function VariantCard({ variantId }: { variantId: number }): React.JSX.Element {
  const { queue, feedbacks, submitAnswer, submitting } = useTrainStore();
  const variant = queue.find((v) => v.id === variantId);
  const [answer, setAnswer] = useState("");
  const [startedAt] = useState(Date.now());
  const feedback = feedbacks[variantId];
  if (!variant) return <></>;

  return (
    <Paper sx={{ p: 2, mb: 1.5 }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        <Chip size="small" label={variantTypeText(variant.variantType)} />
        <Typography variant="caption" color="warning.main">
          {difficultyText(variant.difficulty)}
        </Typography>
      </Stack>
      <LatexText text={variant.content} />
      {variant.contentLatex && <LatexText text={`$$${variant.contentLatex}$$`} />}
      {!feedback ? (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 1.5 }}>
          <TextField
            size="small"
            label="你的答案"
            sx={{ flex: 1 }}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && answer.trim()) {
                void submitAnswer(variantId, answer.trim(), Date.now() - startedAt);
              }
            }}
          />
          <Button
            variant="contained"
            disabled={submitting || !answer.trim()}
            onClick={() => void submitAnswer(variantId, answer.trim(), Date.now() - startedAt)}
            sx={{ minHeight: 44 }}
          >
            提交
          </Button>
        </Stack>
      ) : (
        <Alert severity={feedback.isCorrect ? "success" : "error"} sx={{ mt: 1.5 }}>
          <LatexText text={feedback.feedback} />
          {feedback.masteryDelta !== null && (
            <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
              掌握度变化：{feedback.masteryDelta >= 0 ? "+" : ""}
              {(feedback.masteryDelta * 100).toFixed(1)}%
            </Typography>
          )}
        </Alert>
      )}
    </Paper>
  );
}

export default function TrainPage(): React.JSX.Element {
  const profileId = useAppStore((s) => s.currentProfileId);
  const notify = useAppStore((s) => s.notify);
  const [tab, setTab] = useState(0);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const { queue, queueLoading, loadQueue } = useTrainStore();

  const loadReviews = async () => {
    if (!profileId) return;
    try {
      const r = await reviewApi.today(profileId);
      setReviews(r.items);
    } catch {
      /* client 已弹错 */
    }
  };

  useEffect(() => {
    void loadReviews();
    void loadQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  return (
    <Box sx={{ maxWidth: 860, mx: "auto" }}>
      <Typography variant="h5" sx={{ mb: 2, fontWeight: 700 }}>
        今日训练
      </Typography>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label={`今日复习（${reviews.length}）`} />
        <Tab label={`变式训练（${queue.length}）`} />
      </Tabs>

      {tab === 0 &&
        (reviews.length === 0 ? (
          <Paper sx={{ p: 4, textAlign: "center" }}>
            <Typography color="text.secondary">今日没有到期复习，继续保持！</Typography>
          </Paper>
        ) : (
          reviews.map((item) => (
            <DueReviewCard
              key={item.planId}
              item={item}
              onDone={() => {
                notify({ severity: "success", message: "复习进度已更新" });
                void loadReviews();
              }}
            />
          ))
        ))}

      {tab === 1 &&
        (queue.length === 0 && !queueLoading ? (
          <Paper sx={{ p: 4, textAlign: "center" }}>
            <Typography color="text.secondary">
              暂无可训练的变式题，去错题详情页生成变式题吧
            </Typography>
          </Paper>
        ) : (
          queue.map((v) => <VariantCard key={v.id} variantId={v.id} />)
        ))}
    </Box>
  );
}
