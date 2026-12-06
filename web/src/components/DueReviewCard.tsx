// 到期复习卡片：展示题干 + 自评推进（首页/训练页共用）
import React, { useState } from "react";
import { Button, Chip, Paper, Stack, Typography } from "@mui/material";
import { reviewApi } from "../api/review";
import LatexText from "./LatexText";
import type { ReviewItem } from "../types";

interface DueReviewCardProps {
  item: ReviewItem;
  onDone: () => void;
}

export default function DueReviewCard({ item, onDone }: DueReviewCardProps): React.JSX.Element {
  const [submitting, setSubmitting] = useState(false);

  const complete = async (correct: boolean) => {
    setSubmitting(true);
    try {
      await reviewApi.complete(item.planId, correct);
      onDone();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Paper sx={{ p: 2, mb: 1.5 }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        <Chip size="small" label={item.targetType === "mistake" ? "原错题" : "变式题"} />
        <Typography variant="caption" color="text.secondary">
          复习阶段 {item.stage}
        </Typography>
        {item.overdueDays > 0 && (
          <Chip size="small" color="warning" label={`逾期 ${item.overdueDays} 天`} />
        )}
      </Stack>
      <LatexText text={item.title} />
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
        请先在纸上作答并核对，然后自评：
      </Typography>
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button
          size="small"
          variant="contained"
          color="success"
          disabled={submitting}
          onClick={() => void complete(true)}
          sx={{ minHeight: 44 }} // 移动端触控目标 ≥44px
        >
          答对了
        </Button>
        <Button
          size="small"
          variant="outlined"
          color="error"
          disabled={submitting}
          onClick={() => void complete(false)}
          sx={{ minHeight: 44 }}
        >
          答错了
        </Button>
      </Stack>
    </Paper>
  );
}
