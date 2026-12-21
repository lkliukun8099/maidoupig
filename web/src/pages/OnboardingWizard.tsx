// 首次启动向导（架构 §6 五步）：欢迎 → 数据文件夹 → 创建 profile → 可选 LLM Key → 完成
import React, { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Paper,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from "@mui/material";
import { onboardingApi } from "../api/onboarding";
import { useAppStore } from "../stores/appStore";
import { useSettingsStore } from "../stores/settingsStore";
import VisionPresetForm, { type LlmFormValue } from "../components/VisionPresetForm";

const STEPS = ["欢迎", "数据文件夹", "创建档案", "模型 Key（可选）", "完成"];
const AVATARS = ["🐷", "🦊", "🐰", "🐼", "🐯", "🐸"];

export default function OnboardingWizard(): React.JSX.Element {
  const bootstrap = useAppStore((s) => s.bootstrap);
  const notify = useAppStore((s) => s.notify);
  const { presets, fetchPresets } = useSettingsStore();

  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dataDir, setDataDir] = useState("");
  const [dataDirInfo, setDataDirInfo] = useState<{ created: boolean; reused: boolean; profileCount: number } | null>(null);
  const [profileName, setProfileName] = useState("");
  const [avatar, setAvatar] = useState("🐷");
  const [llm, setLlm] = useState<LlmFormValue>({ preset: "doubao", baseUrl: "", model: "", apiKey: "" });
  const [adminPassword, setAdminPassword] = useState("");

  // 预拉默认数据目录与预设（onboarding 阶段 API 白名单内）
  useEffect(() => {
    onboardingApi
      .status()
      .then((s) => setDataDir(s.dataDir))
      .catch(() => undefined);
    void fetchPresets().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initDir = async () => {
    setBusy(true);
    try {
      const r = await onboardingApi.initDataDir(dataDir);
      setDataDir(r.dataDir);
      setDataDirInfo({ created: r.created, reused: r.reused, profileCount: r.existingProfiles.length });
      // 复用已有数据库：直接跳到 ⑤
      setStep(r.existingProfiles.length > 0 ? 4 : 2);
    } catch {
      /* client 已弹错 */
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    setBusy(true);
    try {
      await onboardingApi.complete({
        profileName: profileName || "麦兜",
        avatar,
        llm: llm.apiKey ? { preset: llm.preset, baseUrl: llm.baseUrl, model: llm.model, apiKey: llm.apiKey } : undefined,
        adminPassword: adminPassword || undefined,
      });
      notify({ severity: "success", message: "初始化完成，欢迎使用麦兜错题本！" });
      await bootstrap(); // 重新拉取健康态 + profiles，进入主 Shell
    } catch (e) {
      // 竞态友好处理：服务端已完成初始化（如他端已提交过）→ 视为成功直接进入
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("1001") || msg.includes("初始化向导已完成")) {
        notify({ severity: "success", message: "初始化已完成，欢迎回来！" });
        await bootstrap();
      }
      /* 其余错误 client 已弹错 */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: "100%", display: "flex", alignItems: "center", justifyContent: "center", p: 2 }}>
      <Paper sx={{ p: { xs: 2.5, md: 4 }, maxWidth: 560, width: "100%" }}>
        <Typography variant="h5" fontWeight={700} sx={{ mb: 0.5 }}>
          麦兜错题本 🐷
        </Typography>
        <Stepper activeStep={step} alternativeLabel sx={{ mb: 3, mt: 2 }}>
          {STEPS.map((label) => (
            <Step key={label}>
              <StepLabel>{label}</StepLabel>
            </Step>
          ))}
        </Stepper>

        {/* ① 欢迎 */}
        {step === 0 && (
          <Stack spacing={2}>
            <Box
              component="img"
              src="/images/cover.png"
              alt="猪妈妈辅导猪儿子学习"
              sx={{
                width: "100%",
                borderRadius: 2,
                boxShadow: 2,
                display: "block",
              }}
            />
            <Typography variant="body1" sx={{ lineHeight: 1.9 }}>
              拍照录入错题 → AI / 规则引擎找错因 → 生成变式训练 → 艾宾浩斯复习闭环。
              所有数据保存在你自己的数据文件夹中，随时可一键导出。
            </Typography>
            <Typography variant="body2" color="text.secondary">
              没有大模型 Key 也能用：归因与变式会自动降级到本地规则引擎。
            </Typography>
            <Button variant="contained" size="large" onClick={() => setStep(1)} sx={{ minHeight: 48 }}>
              开始使用
            </Button>
          </Stack>
        )}

        {/* ② 数据文件夹 */}
        {step === 1 && (
          <Stack spacing={2}>
            <Typography variant="body1">
              错题数据（数据库 / 图片 / 备份 / 配置）统一保存在这个文件夹中：
            </Typography>
            <TextField
              fullWidth
              size="small"
              label="数据文件夹路径"
              value={dataDir}
              onChange={(e) => setDataDir(e.target.value)}
              helperText="默认 ./data（服务运行目录下）；目录不存在会自动创建"
            />
            {dataDirInfo && (
              <Alert severity={dataDirInfo.reused ? "info" : "success"}>
                {dataDirInfo.reused
                  ? `检测到已有数据库（${dataDirInfo.profileCount} 个档案），将直接复用`
                  : dataDirInfo.created
                    ? "目录已创建"
                    : "目录已就绪"}
              </Alert>
            )}
            <Button variant="contained" disabled={busy || !dataDir.trim()} onClick={() => void initDir()} sx={{ minHeight: 48 }}>
              {busy ? <CircularProgress size={20} /> : "检测并继续"}
            </Button>
          </Stack>
        )}

        {/* ③ 创建 profile */}
        {step === 2 && (
          <Stack spacing={2}>
            <Typography variant="body1">创建第一个学习档案（之后可在设置中添加家庭成员）：</Typography>
            <TextField
              fullWidth
              size="small"
              label="昵称"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="麦兜"
            />
            <Stack direction="row" spacing={1}>
              {AVATARS.map((a) => (
                <Button
                  key={a}
                  variant={avatar === a ? "contained" : "outlined"}
                  sx={{ minWidth: 44, fontSize: 20 }}
                  onClick={() => setAvatar(a)}
                >
                  {a}
                </Button>
              ))}
            </Stack>
            <Button
              variant="contained"
              disabled={!profileName.trim()}
              onClick={() => setStep(3)}
              sx={{ minHeight: 48 }}
            >
              下一步
            </Button>
          </Stack>
        )}

        {/* ④ 可选 LLM Key */}
        {step === 3 && (
          <Stack spacing={2}>
            <Typography variant="body1">
              配置大模型 Key 可解锁 AI 深判归因、智能变式与视觉 OCR（可跳过，全程规则引擎兜底）：
            </Typography>
            <VisionPresetForm presets={presets} value={llm} onChange={setLlm} />
            <TextField
              size="small"
              type="password"
              label="管理口令（可选，防止误改配置）"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              helperText="留空 = 不启用；启用后修改设置/导出数据需解锁"
            />
            <Stack direction="row" spacing={1}>
              <Button variant="text" onClick={() => setStep(4)}>
                跳过
              </Button>
              <Button variant="contained" onClick={() => setStep(4)} sx={{ minHeight: 48 }}>
                下一步
              </Button>
            </Stack>
          </Stack>
        )}

        {/* ⑤ 完成 */}
        {step === 4 && (
          <Stack spacing={2}>
            <Typography variant="body1" fontWeight={600}>
              一切就绪！
            </Typography>
            <Typography variant="body2" color="text.secondary" component="div">
              · 数据文件夹：{dataDir}
              <br />
              {dataDirInfo?.reused
                ? `· 复用已有档案（${dataDirInfo.profileCount} 个）`
                : `· 档案：${avatar} ${profileName || "麦兜"}`}
              <br />· 模型 Key：{llm.apiKey ? "已配置" : "未配置（使用本地规则引擎）"}
              <br />· 管理口令：{adminPassword ? "已启用" : "未启用"}
            </Typography>
            <Button variant="contained" size="large" disabled={busy} onClick={() => void finish()} sx={{ minHeight: 48 }}>
              {busy ? <CircularProgress size={20} /> : "进入麦兜错题本"}
            </Button>
          </Stack>
        )}
      </Paper>
    </Box>
  );
}
