// 错题详情：原图 / OCR 编辑 / 归因（规则/AI + 确认修改）/ 变式 SSE 生成 / 复习记录 / 标签
import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Grid,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useParams } from "react-router-dom";
import { useMistakeStore } from "../stores/mistakeStore";
import { useTrainStore } from "../stores/trainStore";
import { useAppStore } from "../stores/appStore";
import { mistakeApi } from "../api/mistake";
import { ocrApi } from "../api/ocr";
import { attributionApi } from "../api/attribution";
import { ApiError } from "../api/client";
import OcrResultEditor from "../components/OcrResultEditor";
import LatexText from "../components/LatexText";
import TagPicker from "../components/TagPicker";
import {
  difficultyText,
  fmtDateTime,
  originText,
  statusColor,
  statusText,
  validateStatusText,
  variantTypeText,
} from "../utils/format";

export default function MistakeDetailPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const mistakeId = Number(id);
  const notify = useAppStore((s) => s.notify);
  const profileId = useAppStore((s) => s.currentProfileId);
  const { detail, detailLoading, tags, fetchDetail, fetchTags } = useMistakeStore();
  const { drafts, streamText, generating, degraded, generate, clearDrafts } = useTrainStore();

  const [studentAnswer, setStudentAnswer] = useState("");
  const [correctAnswer, setCorrectAnswer] = useState("");
  const [running, setRunning] = useState<string | null>(null);
  const [ocrHint, setOcrHint] = useState<string | null>(null);
  /** 提速优化③：等待服务端自动 OCR+归因 的轮询中 */
  const [autoWaiting, setAutoWaiting] = useState(false);

  useEffect(() => {
    void fetchDetail(mistakeId);
    void fetchTags();
    clearDrafts();
    return () => clearDrafts();
  }, [mistakeId, fetchDetail, fetchTags, clearDrafts]);

  const mistake = detail?.mistake;

  // 提速优化③：建题后服务端已异步触发 OCR+归因；若进入详情页时仍在
  // pending_analysis 且无题干，则每 3s 轮询刷新（最多 10 次），
  // 用户看到的是「识别自动进行中」而非手动点按钮。
  useEffect(() => {
    const waiting =
      !!mistake &&
      mistake.status === "pending_analysis" &&
      !mistake.ocrText &&
      Boolean(mistake.processedImageUrl ?? mistake.sourceImageUrl);
    if (!waiting) {
      setAutoWaiting(false);
      return;
    }
    setAutoWaiting(true);
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts >= 10) {
        window.clearInterval(timer);
        setAutoWaiting(false);
        setOcrHint("自动识别耗时较长，可稍后刷新页面，或点击右上角「视觉识别」手动触发。");
        return;
      }
      void fetchDetail(mistakeId);
    }, 3000);
    return () => window.clearInterval(timer);
    // ocrText/status 变化即自然退出轮询；fetchDetail 本身不改变这些依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mistake?.id, mistake?.status, mistake?.ocrText, mistakeId, fetchDetail]);

  useEffect(() => {
    setStudentAnswer(mistake?.studentAnswer ?? "");
    setCorrectAnswer(mistake?.correctAnswer ?? "");
  }, [mistake?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeAttr = useMemo(
    () => detail?.attributions.find((a) => a.isActive) ?? null,
    [detail]
  );

  // 仅首屏（detail 为空）才整页转圈；后台轮询刷新不打断当前视图
  if (!detail || !mistake || (detailLoading && !detail)) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  const imageUrl = mistake.processedImageUrl ?? mistake.sourceImageUrl;

  const saveOcr = async (text: string, latex: string) => {
    await mistakeApi.update(mistakeId, {
      ocrText: text,
      ocrLatex: latex || null,
      version: mistake.version,
    });
    notify({ severity: "success", message: "OCR 结果已保存" });
    await fetchDetail(mistakeId);
  };

  const saveAnswers = async () => {
    await mistakeApi.update(mistakeId, {
      studentAnswer,
      correctAnswer,
      version: mistake.version,
    });
    notify({ severity: "success", message: "作答信息已保存" });
    await fetchDetail(mistakeId);
  };

  const runOcr = async () => {
    setRunning("ocr");
    setOcrHint(null);
    try {
      await ocrApi.run(mistakeId);
      notify({ severity: "success", message: "OCR 识别完成" });
      await fetchDetail(mistakeId);
    } catch (e) {
      // AC-W2：无视觉 Key → 引导手动录入
      if (e instanceof ApiError && e.code === 4003) {
        setOcrHint("未配置视觉模型 Key。可先在下方手动编辑题干，或到「设置 → 模型与 Key」配置 GLM-4V / Qwen-VL。");
      }
    } finally {
      setRunning(null);
    }
  };

  const runAttribution = async (mode: "auto" | "rule" | "llm") => {
    setRunning("attr");
    try {
      const attr = await attributionApi.run(mistakeId, mode);
      notify({
        severity: attr.degraded ? "warning" : "success",
        message: attr.degraded ? "已降级为本地规则引擎归因" : "归因分析完成",
      });
      await fetchDetail(mistakeId);
    } catch {
      /* client 已弹错 */
    } finally {
      setRunning(null);
    }
  };

  const confirmAttr = async (editedLabel?: string) => {
    if (!activeAttr) return;
    await attributionApi.confirm({
      attributionId: activeAttr.id,
      editedCauseLabel: editedLabel,
    });
    notify({ severity: "success", message: editedLabel ? "归因已修改" : "归因已确认" });
    await fetchDetail(mistakeId);
  };

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2, flexWrap: "wrap" }} useFlexGap>
        <Typography variant="h5" fontWeight={700}>
          错题 #{mistake.id}
        </Typography>
        <Chip size="small" color={statusColor(mistake.status)} label={statusText(mistake.status)} />
        <Chip size="small" variant="outlined" label={mistake.subjectName ?? "未分学科"} />
        <Typography variant="caption" color="warning.main">
          {difficultyText(mistake.difficulty)}
        </Typography>
      </Stack>

      <Grid container spacing={2}>
        {/* 左栏：图片 + OCR */}
        <Grid item xs={12} md={6}>
          {imageUrl && (
            <Paper sx={{ p: 2, mb: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                原图
              </Typography>
              <img
                src={imageUrl}
                alt="错题原图"
                style={{ maxWidth: "100%", borderRadius: 8, border: "1px solid #ddd" }}
              />
            </Paper>
          )}
          <Paper sx={{ p: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle2">题干（OCR / 手动）</Typography>
              {imageUrl && (
                <Button size="small" disabled={running !== null || autoWaiting} onClick={() => void runOcr()}>
                  {running === "ocr" ? "识别中…" : mistake.ocrText ? "重跑 OCR" : "视觉识别"}
                </Button>
              )}
            </Stack>
            {autoWaiting && (
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                <CircularProgress size={14} />
                <Typography variant="caption" color="text.secondary">
                  正在自动识别与分析中，完成后自动刷新…
                </Typography>
              </Stack>
            )}
            {ocrHint && (
              <Alert severity="info" sx={{ mb: 1 }}>
                {ocrHint}
              </Alert>
            )}
            {mistake.ocrEngine && (
              <Typography variant="caption" color="text.secondary">
                引擎：{mistake.ocrEngine} · 置信度：
                {mistake.ocrConfidence ? (mistake.ocrConfidence * 100).toFixed(0) + "%" : "-"}
              </Typography>
            )}
            <OcrResultEditor
              initialText={mistake.ocrText ?? ""}
              initialLatex={mistake.ocrLatex ?? ""}
              onSave={saveOcr}
            />
          </Paper>
        </Grid>

        {/* 右栏：作答 + 归因 + 变式 */}
        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2, mb: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              作答信息
            </Typography>
            <TextField
              size="small"
              fullWidth
              label="学生作答"
              value={studentAnswer}
              onChange={(e) => setStudentAnswer(e.target.value)}
            />
            <TextField
              size="small"
              fullWidth
              label="正确答案"
              sx={{ mt: 1 }}
              value={correctAnswer}
              onChange={(e) => setCorrectAnswer(e.target.value)}
            />
            <Button size="small" variant="outlined" sx={{ mt: 1 }} onClick={() => void saveAnswers()}>
              保存作答
            </Button>
          </Paper>

          <Paper sx={{ p: 2, mb: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle2">错因归因</Typography>
              <Stack direction="row" spacing={1}>
                <Button size="small" disabled={running !== null} onClick={() => void runAttribution("auto")}>
                  智能归因
                </Button>
                <Button size="small" disabled={running !== null} onClick={() => void runAttribution("llm")}>
                  AI 深判
                </Button>
              </Stack>
            </Stack>
            {activeAttr ? (
              <Box>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }} useFlexGap>
                  <Chip
                    size="small"
                    color={activeAttr.origin === "llm" ? "primary" : activeAttr.origin === "user" ? "success" : "default"}
                    label={originText(activeAttr.origin)}
                  />
                  <Typography variant="subtitle2">{activeAttr.causeLabel}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    置信度 {(activeAttr.confidence * 100).toFixed(0)}%
                  </Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  <LatexText text={activeAttr.causeDetail ?? ""} />
                </Typography>
                {activeAttr.kgPath.length > 0 && (
                  <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
                    知识点：{activeAttr.kgPath.join(" → ")}
                  </Typography>
                )}
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  <Button size="small" variant="contained" onClick={() => void confirmAttr()}>
                    认可
                  </Button>
                  <Button
                    size="small"
                    onClick={() => {
                      const label = window.prompt("修改为错因标签：", activeAttr.causeLabel);
                      if (label) void confirmAttr(label);
                    }}
                  >
                    修改
                  </Button>
                </Stack>
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">
                尚未归因，点击上方按钮运行分析（无 Key 时自动使用本地规则引擎）。
              </Typography>
            )}
            {detail.attributions.length > 1 && (
              <>
                <Divider sx={{ my: 1 }} />
                <Typography variant="caption" color="text.secondary">
                  历史版本（{detail.attributions.length - 1} 条，双版本永久保留）
                </Typography>
              </>
            )}
          </Paper>

          <Paper sx={{ p: 2 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle2">变式训练</Typography>
              <Button
                size="small"
                variant="contained"
                disabled={generating}
                onClick={() => void generate(mistakeId, 2)}
              >
                {generating ? "生成与校验中…" : "生成变式题 ×2"}
              </Button>
            </Stack>
            {degraded && (
              <Chip size="small" color="warning" label="本地规则引擎生成（未配置 Key）" sx={{ mb: 1 }} />
            )}
            {/* 流式生成过程 */}
            {generating && streamText && (
              <Box sx={{ p: 1, mb: 1, bgcolor: "action.hover", borderRadius: 1, maxHeight: 120, overflow: "auto" }}>
                <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "pre-wrap" }}>
                  {streamText.slice(-400)}
                </Typography>
              </Box>
            )}
            {drafts.map((d) => (
              <Box key={`draft-${d.id}`} sx={{ p: 1, mb: 1, bgcolor: "action.hover", borderRadius: 1 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip size="small" label={variantTypeText(d.variantType)} />
                  <Chip
                    size="small"
                    color={d.validateStatus === "passed" ? "success" : "warning"}
                    label={validateStatusText(d.validateStatus)}
                  />
                </Stack>
                <LatexText text={d.content} />
              </Box>
            ))}
            {detail.variants.map((v) => (
              <Box key={v.id} sx={{ p: 1, mb: 1, border: 1, borderColor: "divider", borderRadius: 1 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip size="small" label={variantTypeText(v.variantType)} />
                  <Chip
                    size="small"
                    color={v.validateStatus === "passed" ? "success" : "warning"}
                    label={validateStatusText(v.validateStatus)}
                  />
                  <Typography variant="caption" color="warning.main">
                    {difficultyText(v.difficulty)}
                  </Typography>
                </Stack>
                <LatexText text={v.content} />
              </Box>
            ))}
          </Paper>
        </Grid>

        {/* 底部：标签 + 复习记录 */}
        <Grid item xs={12}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              标签
            </Typography>
            <TagPicker
              allTags={tags}
              selectedIds={detail.tags.map((t) => t.id)}
              onChange={async (ids) => {
                await mistakeApi.setTags(mistakeId, ids);
                await fetchDetail(mistakeId);
              }}
              onCreate={async (name) => {
                const r = await mistakeApi.tagCreate(profileId, name);
                await fetchTags();
                return r.id;
              }}
            />
            {detail.reviewPlans.length > 0 && (
              <>
                <Typography variant="subtitle2" sx={{ mt: 2, mb: 0.5 }}>
                  复习记录
                </Typography>
                {detail.reviewPlans.map((p) => (
                  <Typography key={p.id} variant="caption" display="block">
                    阶段 {p.stage} · 下次复习 {fmtDateTime(p.nextDueAt)} · {p.status}
                  </Typography>
                ))}
              </>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
