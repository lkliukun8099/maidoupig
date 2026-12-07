// LLM 预设表单（向导④与设置页共用）：预设下拉 + baseUrl/model/apiKey + 连通性测试
import React, { useState } from "react";
import {
  Alert,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useSettingsStore } from "../stores/settingsStore";
import type { LlmPreset } from "../types";

export interface LlmFormValue {
  preset: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

interface VisionPresetFormProps {
  presets: LlmPreset[];
  value: LlmFormValue;
  onChange: (v: LlmFormValue) => void;
  /** 显示的预设类型（text/vision/all） */
  kind?: "text" | "vision" | "all";
}

export default function VisionPresetForm({
  presets,
  value,
  onChange,
  kind = "all",
}: VisionPresetFormProps): React.JSX.Element {
  const testLlm = useSettingsStore((s) => s.testLlm);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const options = presets.filter((p) => kind === "all" || p.kind === kind);

  const applyPreset = (presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    onChange({
      preset: presetId,
      baseUrl: preset?.baseUrl ?? value.baseUrl,
      model: preset?.model ?? value.model,
      apiKey: value.apiKey,
    });
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const r = await testLlm({
        preset: value.preset || undefined,
        baseUrl: value.baseUrl || undefined,
        model: value.model || undefined,
        apiKey: value.apiKey || undefined,
      });
      setTestResult(
        r.ok
          ? { ok: true, text: `连通正常（${r.latencyMs}ms，模型 ${r.model}）` }
          : { ok: false, text: `连通失败：${r.error ?? "未知错误"}` }
      );
    } finally {
      setTesting(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      <FormControl size="small" fullWidth>
        <InputLabel>模型预设</InputLabel>
        <Select label="模型预设" value={value.preset} onChange={(e) => applyPreset(String(e.target.value))}>
          {options.map((p) => (
            <MenuItem key={p.id} value={p.id}>
              {p.name}（{p.kind === "vision" ? "视觉" : "文本"}）
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <TextField
        size="small"
        label="Base URL"
        fullWidth
        value={value.baseUrl}
        onChange={(e) => onChange({ ...value, baseUrl: e.target.value })}
        placeholder="https://api.deepseek.com"
      />
      <TextField
        size="small"
        label="模型名"
        fullWidth
        value={value.model}
        onChange={(e) => onChange({ ...value, model: e.target.value })}
        placeholder="doubao-seed-1-6-250615"
      />
      <TextField
        size="small"
        label="API Key"
        fullWidth
        type="password"
        value={value.apiKey}
        onChange={(e) => onChange({ ...value, apiKey: e.target.value })}
        placeholder="sk-..."
        helperText="Key 仅保存在服务端 config.json（600 权限），界面只显示掩码"
      />
      <Stack direction="row" spacing={1} alignItems="center">
        <Button size="small" variant="outlined" disabled={testing || !value.apiKey} onClick={() => void runTest()}>
          {testing ? "测试中…" : "测试连通性"}
        </Button>
        {testResult && (
          <Typography variant="caption" color={testResult.ok ? "success.main" : "error.main"}>
            {testResult.text}
          </Typography>
        )}
      </Stack>
      {testResult && !testResult.ok && (
        <Alert severity="warning" variant="outlined">
          测试不通过也可以先跳过：无 Key 时归因与变式会自动使用本地规则引擎兜底。
        </Alert>
      )}
    </Stack>
  );
}
