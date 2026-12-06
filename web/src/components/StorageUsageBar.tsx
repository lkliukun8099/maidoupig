// 存储用量条（UW-5：超 500MB 警告）
import React from "react";
import { Alert, Box, LinearProgress, Stack, Typography } from "@mui/material";
import { fmtBytes } from "../utils/format";
import type { StorageUsage } from "../types";

export default function StorageUsageBar({ usage }: { usage: StorageUsage }): React.JSX.Element {
  const total = usage.dbBytes + usage.uploadsBytes + usage.backupsBytes;
  const pct = Math.min(100, (total / usage.warnOverBytes) * 100);
  const over = total > usage.warnOverBytes;

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
        <Typography variant="body2">
          数据库 {fmtBytes(usage.dbBytes)} · 图片 {fmtBytes(usage.uploadsBytes)} · 备份 {fmtBytes(usage.backupsBytes)}
        </Typography>
        <Typography variant="body2" color={over ? "error.main" : "text.secondary"}>
          共 {fmtBytes(total)}
        </Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={pct}
        color={over ? "error" : pct > 80 ? "warning" : "primary"}
        sx={{ borderRadius: 1, height: 8 }}
      />
      {over && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          存储已超过 {fmtBytes(usage.warnOverBytes)}，建议导出数据后清理历史图片或备份。
        </Alert>
      )}
    </Box>
  );
}
