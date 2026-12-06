// 管理口令解锁对话框（W-F15）：输入口令 → 换取 12h token
import React, { useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from "@mui/material";
import { useSettingsStore } from "../stores/settingsStore";

interface AdminUnlockDialogProps {
  open: boolean;
  onClose: (unlocked: boolean) => void;
}

export default function AdminUnlockDialog({ open, onClose }: AdminUnlockDialogProps): React.JSX.Element {
  const unlock = useSettingsStore((s) => s.unlock);
  const [password, setPassword] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!password || busy) return;
    setBusy(true);
    const okUnlock = await unlock(password);
    setBusy(false);
    if (okUnlock) {
      setPassword("");
      setFailed(false);
      onClose(true);
    } else {
      setFailed(true);
    }
  };

  return (
    <Dialog open={open} onClose={() => onClose(false)} maxWidth="xs" fullWidth>
      <DialogTitle>管理口令解锁</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          修改模型配置、备份与数据导出需要管理口令（解锁后 12 小时内有效）。
        </Typography>
        {failed && (
          <Alert severity="error" sx={{ mb: 1.5 }}>
            口令错误，请重试
          </Alert>
        )}
        <TextField
          autoFocus
          fullWidth
          size="small"
          type="password"
          label="管理口令"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
          }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onClose(false)}>取消</Button>
        <Button variant="contained" disabled={!password || busy} onClick={() => void submit()}>
          解锁
        </Button>
      </DialogActions>
    </Dialog>
  );
}
