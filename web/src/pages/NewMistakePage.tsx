// 录入错题页（Capture+Import 合并）：拍照/相册双入口 + 手动文字 Tab（移动优先）
//
// iPhone 微信内置浏览器专项加固：
// 1. 调起原生相机时 iOS 可能因内存压力杀掉 webview → 拍照/选图前把
//    step、表单、压缩后的图片 dataURL 写入 sessionStorage，挂载时检测恢复；
// 2. iPhone 默认 HEIC，canvas 无法解码 → 入口检测并用 heic2any 转 JPEG；
// 3. 大图先降采样（长边 ≤2000px）再进 ImageCropper / cv.worker，降低内存峰值。
import React, { useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import PhotoCameraIcon from "@mui/icons-material/PhotoCamera";
import { useNavigate } from "react-router-dom";
import ImageCropper, { type CropResult } from "../components/ImageCropper";
import { mistakeApi } from "../api/mistake";
import { useAppStore } from "../stores/appStore";
import { compressImage, dataUrlToBlob } from "../utils/download";
import { blobToDataUrl, heicToJpeg, isHeicFile } from "../utils/image";
import { SUBJECTS } from "../types";

type Step = "pick" | "crop";

/** 进 ImageCropper / cv.worker 前的降采样上限（长边 px） */
const CROP_INPUT_MAX_EDGE = 2000;

/** 录入草稿 sessionStorage key（拍照被杀 webview 后恢复用） */
const DRAFT_KEY = "maiduo.newMistake.draft";

interface DraftForm {
  subjectId: number;
  ocrText: string;
  studentAnswer: string;
  correctAnswer: string;
  chapter: string;
  questionType: string;
  source: string;
}

interface NewMistakeDraft {
  version: 1;
  tab: number;
  step: Step;
  /** 压缩后（长边 ≤2000px）JPEG dataURL，约 ≤2MB，sessionStorage 可承载 */
  imageDataUrl: string | null;
  form: DraftForm;
  savedAt: number;
}

const DEFAULT_FORM: DraftForm = {
  subjectId: 1,
  ocrText: "",
  studentAnswer: "",
  correctAnswer: "",
  chapter: "",
  questionType: "",
  source: "",
};

/** 读取草稿（异常/解析失败一律返回 null） */
function loadDraft(): NewMistakeDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as NewMistakeDraft;
    if (draft?.version !== 1) return null;
    return draft;
  } catch {
    return null;
  }
}

/** 写入草稿（quota/隐私模式失败静默忽略，不影响主流程） */
function saveDraft(draft: NewMistakeDraft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* 存储失败不阻塞录入 */
  }
}

/** 清除草稿 */
function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

export default function NewMistakePage(): React.JSX.Element {
  const navigate = useNavigate();
  const notify = useAppStore((s) => s.notify);
  const profileId = useAppStore((s) => s.currentProfileId);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState(0);
  const [step, setStep] = useState<Step>("pick");
  const [imageSrc, setImageSrc] = useState("");
  /** 已规范化（HEIC 已转 JPEG）的原始图 Blob，上传 source 用 */
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [creating, setCreating] = useState(false);
  const [picking, setPicking] = useState(false);
  /** 挂载时检测草稿期间的渲染闸门，避免 pick 页闪烁 */
  const [restoring, setRestoring] = useState(true);

  // 手动录入表单
  const [form, setForm] = useState<DraftForm>({ ...DEFAULT_FORM });

  /** 持久化当前进度（调起相机/相册前必调：iOS 可能杀掉 webview） */
  const persistDraft = (overrides: Partial<NewMistakeDraft> = {}) => {
    saveDraft({
      version: 1,
      tab,
      step,
      imageDataUrl: imageSrc || null,
      form,
      savedAt: Date.now(),
      ...overrides,
    });
  };

  // 挂载：检测并询问恢复上次未完成的录入
  useEffect(() => {
    const draft = loadDraft();
    const hasContent =
      draft !== null &&
      (Boolean(draft.imageDataUrl) || draft.form.ocrText.trim().length > 0);
    if (draft && hasContent) {
      const resume = window.confirm("检测到有上次未完成的录入，是否继续？");
      if (resume) {
        setTab(draft.tab);
        setForm({ ...DEFAULT_FORM, ...draft.form });
        if (draft.imageDataUrl) {
          setImageSrc(draft.imageDataUrl);
          setImageBlob(dataUrlToBlob(draft.imageDataUrl));
          setStep("crop");
        } else {
          setStep(draft.step);
        }
      } else {
        clearDraft();
      }
    } else if (draft) {
      clearDraft();
    }
    setRestoring(false);
    // 仅在首次挂载时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 选图/拍照入口：HEIC 转换 → 降采样 → 进裁剪，并写入草稿 */
  const pickFile = async (file: File) => {
    setPicking(true);
    try {
      // ①HEIC/HEIF → JPEG（heic2any 动态加载，内部带 15s 超时）
      const normalized: Blob = isHeicFile(file) ? await heicToJpeg(file) : file;
      // ②降采样到长边 ≤2000px 再进裁剪/worker，降低 iOS 内存峰值
      const downsampled = await compressImage(normalized, CROP_INPUT_MAX_EDGE, 0.85);
      const dataUrl = await blobToDataUrl(downsampled);
      setImageBlob(normalized);
      setImageSrc(dataUrl);
      setStep("crop");
      // ③图片已就绪，连同表单一起持久化（crop 阶段被杀也能恢复）
      persistDraft({ tab: 0, step: "crop", imageDataUrl: dataUrl });
    } catch (e) {
      notify({
        severity: "error",
        message: e instanceof Error ? e.message : "图片处理失败，请重试",
      });
    } finally {
      setPicking(false);
    }
  };

  /** 圈选/校正确认 → 压缩 → 创建错题 */
  const handleConfirm = async (result: CropResult) => {
    if (!imageBlob) return;
    setCreating(true);
    try {
      // UW-2：上传前压缩（内部已含 HEIC/超时保护）。
      // 提速优化④：source 上传图收紧至长边 ≤1280px q0.8（视觉模型内部也降采样，
      // 识别率无感，弱网上传快一倍）；processed 校正图保持 1600/q0.85 档位供展示。
      let source: Blob;
      let processed: Blob;
      try {
        source = await compressImage(imageBlob, 1280, 0.8);
        processed = await compressImage(dataUrlToBlob(result.dataUrl));
      } catch (e) {
        notify({
          severity: "error",
          message: e instanceof Error ? e.message : "图片处理失败，请重试",
        });
        return;
      }
      try {
        const mistake = await mistakeApi.createFromImage(source, {
          profileId,
          processedImage: processed,
        });
        clearDraft();
        notify({ severity: "success", message: `错题 #${mistake.id} 已录入，可前往详情页识别与分析` });
        navigate(`/mistakes/${mistake.id}`);
      } catch {
        /* client 已弹错 */
      }
    } finally {
      setCreating(false);
    }
  };

  /** 取消裁剪：回到选图并丢弃草稿中的图片 */
  const handleCancelCrop = () => {
    setStep("pick");
    setImageSrc("");
    setImageBlob(null);
    persistDraft({ step: "pick", imageDataUrl: null });
  };

  const submitText = async () => {
    setCreating(true);
    try {
      const mistake = await mistakeApi.createFromText({
        profileId,
        subjectId: form.subjectId || null,
        ocrText: form.ocrText.trim(),
        studentAnswer: form.studentAnswer.trim() || null,
        correctAnswer: form.correctAnswer.trim() || null,
        chapter: form.chapter.trim() || null,
        questionType: form.questionType.trim() || null,
        source: form.source.trim() || null,
      });
      clearDraft();
      notify({ severity: "success", message: `错题 #${mistake.id} 已录入` });
      navigate(`/mistakes/${mistake.id}`);
    } catch {
      /* client 已弹错 */
    } finally {
      setCreating(false);
    }
  };

  /** 表单变更：更新状态并同步草稿 */
  const updateForm = (next: DraftForm) => {
    setForm(next);
    persistDraft({ form: next });
  };

  if (restoring) {
    return (
      <Box sx={{ maxWidth: 860, mx: "auto", textAlign: "center", py: 6 }}>
        <CircularProgress size={32} />
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 860, mx: "auto" }}>
      <Typography variant="h5" sx={{ mb: 2, fontWeight: 700 }}>
        录入错题
      </Typography>
      <Tabs value={tab} onChange={(_, v) => { setTab(v); persistDraft({ tab: v }); }} sx={{ mb: 2 }}>
        <Tab label="拍照 / 上传图片" />
        <Tab label="手动文字录入" />
      </Tabs>

      {tab === 0 && step === "pick" && (
        <Paper sx={{ p: { xs: 3, md: 6 }, textAlign: "center" }}>
          <PhotoCameraIcon sx={{ fontSize: 56, color: "primary.main" }} />
          <Typography variant="body1" sx={{ mt: 2 }}>
            选择一张错题照片，系统将自动检测边缘、圈选题目区域
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            支持 iPhone HEIC 照片（自动转换）；建议正面拍摄、光线均匀
          </Typography>
          {/* 拍照：capture="environment" 调起后置相机 */}
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pickFile(f);
              e.target.value = "";
            }}
          />
          {/* 相册：无 capture，iOS 会弹「照片图库/拍照」选择器 */}
          <input
            ref={galleryRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pickFile(f);
              e.target.value = "";
            }}
          />
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={{ mt: 3, justifyContent: "center" }}
          >
            <Button
              variant="contained"
              size="large"
              disabled={picking}
              sx={{ minHeight: 48 }}
              onClick={() => {
                // 调起相机前先落盘当前进度：iOS 可能杀掉 webview 导致页面重载
                persistDraft({ tab: 0 });
                cameraRef.current?.click();
              }}
            >
              📷 拍照
            </Button>
            <Button
              variant="outlined"
              size="large"
              disabled={picking}
              sx={{ minHeight: 48 }}
              onClick={() => {
                persistDraft({ tab: 0 });
                galleryRef.current?.click();
              }}
            >
              🖼️ 从相册选择
            </Button>
          </Stack>
          {picking && (
            <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: "center", alignItems: "center" }}>
              <CircularProgress size={18} />
              <Typography variant="body2" color="text.secondary">
                正在处理图片（HEIC 转换/压缩）…
              </Typography>
            </Stack>
          )}
        </Paper>
      )}

      {tab === 0 && step === "crop" && (
        <Paper sx={{ p: 2 }}>
          <ImageCropper
            imageSrc={imageSrc}
            onConfirm={(r) => void handleConfirm(r)}
            onCancel={handleCancelCrop}
          />
          {creating && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              正在上传并创建错题…
            </Typography>
          )}
        </Paper>
      )}

      {tab === 1 && (
        <Paper sx={{ p: 2 }}>
          <Stack spacing={1.5}>
            <FormControl size="small" sx={{ maxWidth: 200 }}>
              <InputLabel>学科</InputLabel>
              <Select
                label="学科"
                value={form.subjectId}
                onChange={(e) => updateForm({ ...form, subjectId: Number(e.target.value) })}
              >
                {SUBJECTS.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {s.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              label="题目文本 *"
              multiline
              minRows={4}
              fullWidth
              value={form.ocrText}
              onChange={(e) => updateForm({ ...form, ocrText: e.target.value })}
              placeholder="把题目完整输入（支持 $LaTeX$ 公式）"
            />
            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
              <TextField
                label="学生作答"
                fullWidth
                size="small"
                value={form.studentAnswer}
                onChange={(e) => updateForm({ ...form, studentAnswer: e.target.value })}
              />
              <TextField
                label="正确答案"
                fullWidth
                size="small"
                value={form.correctAnswer}
                onChange={(e) => updateForm({ ...form, correctAnswer: e.target.value })}
              />
            </Stack>
            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
              <TextField
                label="章节"
                size="small"
                fullWidth
                value={form.chapter}
                onChange={(e) => updateForm({ ...form, chapter: e.target.value })}
              />
              <TextField
                label="题型"
                size="small"
                fullWidth
                value={form.questionType}
                onChange={(e) => updateForm({ ...form, questionType: e.target.value })}
              />
              <TextField
                label="来源"
                size="small"
                fullWidth
                value={form.source}
                onChange={(e) => updateForm({ ...form, source: e.target.value })}
              />
            </Stack>
            <Button
              variant="contained"
              disabled={creating || form.ocrText.trim().length < 2}
              onClick={() => void submitText()}
              sx={{ alignSelf: "flex-start", minHeight: 44 }}
            >
              保存并去分析
            </Button>
          </Stack>
        </Paper>
      )}
    </Box>
  );
}
