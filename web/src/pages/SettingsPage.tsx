// 设置页（Model+System 合并）：模型 Key（掩码）/ 预设 / 连通性测试 / 复习间隔 /
// 档案管理 / 管理口令 / 备份与导出 / 存储用量 / 本机覆盖 Key
import React, { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import LockIcon from "@mui/icons-material/Lock";
import LockOpenIcon from "@mui/icons-material/LockOpen";
import { useSettingsStore } from "../stores/settingsStore";
import { useAppStore } from "../stores/appStore";
import { profileApi } from "../api/profile";
import { settingsApi } from "../api/settings";
import VisionPresetForm, { type LlmFormValue } from "../components/VisionPresetForm";
import AdminUnlockDialog from "../components/AdminUnlockDialog";
import StorageUsageBar from "../components/StorageUsageBar";
import { fmtBytes, fmtDateTime, fmtCny } from "../utils/format";

export default function SettingsPage(): React.JSX.Element {
  const notify = useAppStore((s) => s.notify);
  const { profiles, currentProfileId, adminUnlocked, llmOverrideKey, setOverrideKey, fetchProfiles, clearAdmin } =
    useAppStore();
  const {
    settings, presets, backups, reviewIntervals, authStatus,
    fetchSettings, fetchPresets, updateSettings, fetchBackups, runBackup,
    fetchReviewIntervals, setReviewIntervals, fetchAuthStatus, setPassword,
  } = useSettingsStore();

  const [unlockOpen, setUnlockOpen] = useState(false);
  const [llmForm, setLlmForm] = useState<LlmFormValue>({ preset: "deepseek", baseUrl: "", model: "", apiKey: "" });
  const [visionForm, setVisionForm] = useState<LlmFormValue>({ preset: "glm-4v", baseUrl: "", model: "", apiKey: "" });
  const [intervalsText, setIntervalsText] = useState("1,3,7,15,30");
  const [newProfileName, setNewProfileName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [overrideInput, setOverrideInput] = useState(llmOverrideKey);

  useEffect(() => {
    void fetchSettings();
    void fetchPresets();
    void fetchReviewIntervals();
    void fetchAuthStatus();
    void fetchBackups().catch(() => undefined); // 未解锁时 403，忽略
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setIntervalsText(reviewIntervals.join(","));
  }, [reviewIntervals]);

  const needUnlock = authStatus?.enabled && !authStatus.unlocked;

  /** 写操作前置：启用口令且未解锁时先弹解锁框 */
  const guardAdmin = (fn: () => Promise<void>) => {
    if (needUnlock) {
      setUnlockOpen(true);
      return;
    }
    void fn();
  };

  const saveProvider = async (form: LlmFormValue, kind: "text" | "vision") => {
    const preset = presets.find((p) => p.id === form.preset);
    await updateSettings({
      providers: [
        {
          id: form.preset,
          name: preset?.name,
          kind: preset?.kind ?? kind,
          baseUrl: form.baseUrl || preset?.baseUrl || "",
          model: form.model || preset?.model || "",
          apiKey: form.apiKey, // '' = 不修改
          enabled: true,
        },
      ],
    });
    notify({ severity: "success", message: "模型配置已保存（Key 已安全存储）" });
  };

  const saveIntervals = async () => {
    const arr = intervalsText.split(/[,，\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (arr.length === 0) {
      notify({ severity: "warning", message: "复习间隔格式非法" });
      return;
    }
    await setReviewIntervals(arr);
    notify({ severity: "success", message: "复习间隔已保存" });
  };

  const maskedProvider = (id: string) => settings?.providers.find((p) => p.id === id);

  return (
    <Box sx={{ maxWidth: 860, mx: "auto" }}>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
        <Typography variant="h5" fontWeight={700} sx={{ flexGrow: 1 }}>
          设置
        </Typography>
        {authStatus?.enabled ? (
          <Chip
            size="small"
            icon={adminUnlocked ? <LockOpenIcon /> : <LockIcon />}
            color={adminUnlocked ? "success" : "default"}
            label={adminUnlocked ? "已解锁" : "未解锁"}
            onClick={() => (adminUnlocked ? clearAdmin() : setUnlockOpen(true))}
          />
        ) : null}
      </Stack>

      {/* 管理口令引导横幅（未启用时） */}
      {authStatus && !authStatus.enabled && (
        <Alert severity="info" sx={{ mb: 2 }}>
          尚未设置管理口令。设置后可防止误改模型配置与数据导出（可跳过）。
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <TextField
              size="small"
              type="password"
              label="新管理口令（≥4 位）"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Button
              size="small"
              variant="outlined"
              disabled={newPassword.length < 4}
              onClick={() =>
                void setPassword(null, newPassword).then(() =>
                  notify({ severity: "success", message: "管理口令已启用" })
                )
              }
            >
              启用
            </Button>
          </Stack>
        </Alert>
      )}

      {/* 文本模型 */}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
          文本模型（归因 / 变式 / 问一问）
          {maskedProvider("deepseek")?.hasKey && (
            <Chip size="small" sx={{ ml: 1 }} label={`已配置 ${maskedProvider("deepseek")?.apiKeyMasked}`} />
          )}
        </Typography>
        <VisionPresetForm presets={presets} kind="text" value={llmForm} onChange={setLlmForm} />
        <Button
          size="small"
          variant="contained"
          sx={{ mt: 1.5 }}
          onClick={() => guardAdmin(() => saveProvider(llmForm, "text"))}
        >
          保存文本模型配置
        </Button>
      </Paper>

      {/* 视觉模型 */}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
          视觉模型（拍照 OCR：GLM-4V / Qwen-VL）
          {maskedProvider("glm-4v")?.hasKey && (
            <Chip size="small" sx={{ ml: 1 }} label={`已配置 ${maskedProvider("glm-4v")?.apiKeyMasked}`} />
          )}
        </Typography>
        <VisionPresetForm presets={presets} kind="vision" value={visionForm} onChange={setVisionForm} />
        <Button
          size="small"
          variant="contained"
          sx={{ mt: 1.5 }}
          onClick={() => guardAdmin(() => saveProvider(visionForm, "vision"))}
        >
          保存视觉模型配置
        </Button>
      </Paper>

      {/* 本机覆盖 Key */}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          本机覆盖 Key（可选，D-6 方案 B）
        </Typography>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
          仅保存在本机浏览器 localStorage，随 X-LLM-Override 请求头当次使用，不落服务端。
        </Typography>
        <Stack direction="row" spacing={1}>
          <TextField
            size="small"
            fullWidth
            type="password"
            label="覆盖 Key"
            value={overrideInput}
            onChange={(e) => setOverrideInput(e.target.value)}
          />
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              setOverrideKey(overrideInput.trim());
              notify({ severity: "success", message: overrideInput.trim() ? "本机覆盖 Key 已生效" : "已清除覆盖 Key" });
            }}
          >
            保存
          </Button>
        </Stack>
      </Paper>

      {/* 复习间隔 */}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          复习间隔（艾宾浩斯，单位：天）
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            size="small"
            fullWidth
            value={intervalsText}
            onChange={(e) => setIntervalsText(e.target.value)}
            helperText="逗号分隔，如 1,3,7,15,30"
          />
          <Button size="small" variant="contained" onClick={() => void saveIntervals()}>
            保存
          </Button>
        </Stack>
      </Paper>

      {/* 档案管理 */}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          家庭档案
        </Typography>
        <Stack spacing={1}>
          {profiles.map((p) => (
            <Stack key={p.id} direction="row" spacing={1} alignItems="center">
              <Typography sx={{ fontSize: 20 }}>{p.avatar ?? "🐷"}</Typography>
              <Typography sx={{ flexGrow: 1 }}>
                {p.name}
                {p.id === currentProfileId && (
                  <Chip size="small" color="primary" label="当前" sx={{ ml: 1 }} />
                )}
              </Typography>
              <Button
                size="small"
                onClick={() => {
                  const name = window.prompt("重命名档案：", p.name);
                  if (name?.trim()) {
                    void profileApi.update(p.id, { name: name.trim() }).then(fetchProfiles);
                  }
                }}
              >
                重命名
              </Button>
            </Stack>
          ))}
          <Stack direction="row" spacing={1}>
            <TextField
              size="small"
              label="新档案昵称"
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
            />
            <Button
              size="small"
              variant="outlined"
              disabled={!newProfileName.trim()}
              onClick={() =>
                void profileApi.create(newProfileName.trim()).then(() => {
                  setNewProfileName("");
                  void fetchProfiles();
                })
              }
            >
              添加
            </Button>
          </Stack>
        </Stack>
      </Paper>

      {/* 备份与导出（P0） */}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          备份与数据导出
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
          <Button size="small" variant="outlined" onClick={() => guardAdmin(async () => {
            await runBackup();
            notify({ severity: "success", message: "备份完成" });
          })}>
            立即备份
          </Button>
          <Button size="small" variant="contained" onClick={() => guardAdmin(async () => {
            await settingsApi.exportFull();
            notify({ severity: "success", message: "导出完成（zip 含全量数据与图片）" });
          })}>
            一键导出全量 zip
          </Button>
          <Button size="small" onClick={() => guardAdmin(() => settingsApi.exportCsv(currentProfileId))}>
            导出错题 CSV
          </Button>
        </Stack>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
          每日自动备份滚动保留 7 份；导出的 zip 中 API Key 以掩码形式导出。
        </Typography>
        {backups.length > 0 && (
          <>
            <Divider sx={{ my: 1 }} />
            {backups.slice(0, 5).map((b) => (
              <Stack key={b.file} direction="row" spacing={1} alignItems="center">
                <Typography variant="caption" sx={{ flexGrow: 1 }}>
                  {b.file}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {fmtBytes(b.size)} · {fmtDateTime(b.createdAt)}
                </Typography>
              </Stack>
            ))}
          </>
        )}
      </Paper>

      {/* 存储用量 */}
      {settings && (
        <Paper sx={{ p: 2, mb: 2 }}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            存储用量（数据文件夹：{settings.dataDir}）
          </Typography>
          <StorageUsageBar usage={settings.storageUsage} />
        </Paper>
      )}

      <AdminUnlockDialog
        open={unlockOpen}
        onClose={(unlocked) => {
          setUnlockOpen(false);
          if (unlocked) {
            void fetchAuthStatus();
            notify({ severity: "success", message: "已解锁，12 小时内可执行管理操作" });
          }
        }}
      />
    </Box>
  );
}
