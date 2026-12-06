// 录入错题页（Capture+Import 合并）：上传/拍照 Tab + 手动文字 Tab（移动优先）
import React, { useRef, useState } from "react";
import {
  Box,
  Button,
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
import { SUBJECTS } from "../types";

type Step = "pick" | "crop";

export default function NewMistakePage(): React.JSX.Element {
  const navigate = useNavigate();
  const notify = useAppStore((s) => s.notify);
  const profileId = useAppStore((s) => s.currentProfileId);
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState(0);
  const [step, setStep] = useState<Step>("pick");
  const [imageSrc, setImageSrc] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);

  // 手动录入表单
  const [form, setForm] = useState({
    subjectId: 1,
    ocrText: "",
    studentAnswer: "",
    correctAnswer: "",
    chapter: "",
    questionType: "",
    source: "",
  });

  const pickFile = async (file: File) => {
    setImageFile(file);
    const url = URL.createObjectURL(file);
    setImageSrc(url);
    setStep("crop");
  };

  /** 圈选/校正确认 → 压缩 → 创建错题 */
  const handleConfirm = async (result: CropResult) => {
    if (!imageFile) return;
    setCreating(true);
    try {
      // UW-2：上传前压缩至长边 ≤1600px JPEG q0.85
      const source = await compressImage(imageFile);
      const processed = await compressImage(dataUrlToBlob(result.dataUrl));
      const mistake = await mistakeApi.createFromImage(source, {
        profileId,
        processedImage: processed,
      });
      notify({ severity: "success", message: `错题 #${mistake.id} 已录入，可前往详情页识别与分析` });
      navigate(`/mistakes/${mistake.id}`);
    } catch {
      /* client 已弹错 */
    } finally {
      setCreating(false);
    }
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
      notify({ severity: "success", message: `错题 #${mistake.id} 已录入` });
      navigate(`/mistakes/${mistake.id}`);
    } catch {
      /* client 已弹错 */
    } finally {
      setCreating(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 860, mx: "auto" }}>
      <Typography variant="h5" sx={{ mb: 2, fontWeight: 700 }}>
        录入错题
      </Typography>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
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
            移动端可直接调起相机；建议正面拍摄、光线均匀
          </Typography>
          {/* capture="environment"：移动端调起后置相机 */}
          <input
            ref={fileRef}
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
          <Button
            variant="contained"
            size="large"
            sx={{ mt: 3, minHeight: 48 }}
            onClick={() => fileRef.current?.click()}
          >
            拍照 / 选择图片
          </Button>
        </Paper>
      )}

      {tab === 0 && step === "crop" && (
        <Paper sx={{ p: 2 }}>
          <ImageCropper
            imageSrc={imageSrc}
            onConfirm={(r) => void handleConfirm(r)}
            onCancel={() => setStep("pick")}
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
                onChange={(e) => setForm({ ...form, subjectId: Number(e.target.value) })}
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
              onChange={(e) => setForm({ ...form, ocrText: e.target.value })}
              placeholder="把题目完整输入（支持 $LaTeX$ 公式）"
            />
            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
              <TextField
                label="学生作答"
                fullWidth
                size="small"
                value={form.studentAnswer}
                onChange={(e) => setForm({ ...form, studentAnswer: e.target.value })}
              />
              <TextField
                label="正确答案"
                fullWidth
                size="small"
                value={form.correctAnswer}
                onChange={(e) => setForm({ ...form, correctAnswer: e.target.value })}
              />
            </Stack>
            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
              <TextField
                label="章节"
                size="small"
                fullWidth
                value={form.chapter}
                onChange={(e) => setForm({ ...form, chapter: e.target.value })}
              />
              <TextField
                label="题型"
                size="small"
                fullWidth
                value={form.questionType}
                onChange={(e) => setForm({ ...form, questionType: e.target.value })}
              />
              <TextField
                label="来源"
                size="small"
                fullWidth
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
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
