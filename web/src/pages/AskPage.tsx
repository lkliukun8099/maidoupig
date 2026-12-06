// 问一问（W-F17 P1，chat-web 迁移）：SSE 流式对话分析，无 Key 走本地规则引擎
import React, { useRef, useState } from "react";
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import SendIcon from "@mui/icons-material/Send";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import PersonIcon from "@mui/icons-material/Person";
import { askApi } from "../api/ask";
import { useAppStore } from "../stores/appStore";
import LatexText from "../components/LatexText";

interface Turn {
  question: string;
  myAnswer?: string;
  answer: string;
  done: boolean;
  degraded: boolean;
  error?: string;
}

const EXAMPLES = [
  "已知函数f(x)=x²-2ax+3在区间[1,2]上单调递减，求a的取值范围",
  "物块静止在粗糙斜面上，分析它受到的摩擦力方向",
  "求函数 y=√(x+2)/(x-1) 的定义域",
];

export default function AskPage(): React.JSX.Element {
  const profileId = useAppStore((s) => s.currentProfileId);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [myAnswer, setMyAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const scrollDown = () =>
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 60);

  const patchLast = (patch: Partial<Turn>): void => {
    setTurns((t) => {
      const next = [...t];
      next[next.length - 1] = { ...next[next.length - 1], ...patch };
      return next;
    });
  };

  const send = async () => {
    const q = question.trim();
    if (q.length < 4 || busy) return;
    const a = myAnswer.trim();
    setTurns((t) => [...t, { question: q, myAnswer: a || undefined, answer: "", done: false, degraded: false }]);
    setQuestion("");
    setMyAnswer("");
    setBusy(true);
    scrollDown();
    try {
      await askApi.stream(profileId, q, a || undefined, {
        onChunk: (delta) => {
          setTurns((t) => {
            const next = [...t];
            const last = next[next.length - 1];
            next[next.length - 1] = { ...last, answer: last.answer + delta };
            return next;
          });
          scrollDown();
        },
        onDone: (info) => patchLast({ done: true, degraded: info.degraded }),
      });
      patchLast({ done: true });
    } catch (e) {
      patchLast({ done: true, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      scrollDown();
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", gap: 2, maxWidth: 860, mx: "auto" }}>
      <Typography variant="h6" fontWeight={700}>
        问一问
        <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1.5 }}>
          发错题 → 找错因 → 给指正（无 Key 时自动用本地规则引擎）
        </Typography>
      </Typography>

      {/* 消息区 */}
      <Box sx={{ flexGrow: 1, overflow: "auto", display: "flex", flexDirection: "column", gap: 2, pr: 1 }}>
        {turns.length === 0 && (
          <Paper variant="outlined" sx={{ p: 2.5 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <SmartToyIcon color="primary" />
              <Typography fontWeight={700}>你好，我是麦兜</Typography>
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.9 }}>
              把做错的题目发给我（最好附上你的错误作答），我会给出错误点诊断、指正与巩固建议。
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: "wrap" }} useFlexGap>
              {EXAMPLES.map((e) => (
                <Chip
                  key={e}
                  label={e.slice(0, 16) + "…"}
                  variant="outlined"
                  size="small"
                  onClick={() => setQuestion(e)}
                  sx={{ cursor: "pointer" }}
                />
              ))}
            </Stack>
          </Paper>
        )}

        {turns.map((turn, i) => (
          <React.Fragment key={i}>
            <Stack direction="row" spacing={1} justifyContent="flex-end">
              <Paper sx={{ p: 1.5, maxWidth: "85%", bgcolor: "primary.main", color: "primary.contrastText" }}>
                <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                  {turn.question}
                </Typography>
                {turn.myAnswer && (
                  <Typography variant="caption" sx={{ display: "block", mt: 0.5, opacity: 0.85 }}>
                    ✏️ 我的作答：{turn.myAnswer}
                  </Typography>
                )}
              </Paper>
              <PersonIcon sx={{ mt: 0.5 }} />
            </Stack>

            <Stack direction="row" spacing={1} alignItems="flex-start">
              <SmartToyIcon color="primary" sx={{ mt: 0.5 }} />
              <Paper variant="outlined" sx={{ p: 1.5, maxWidth: "85%", flexGrow: 1 }}>
                {turn.degraded && (
                  <Chip size="small" color="warning" label="本地规则引擎" sx={{ mb: 0.5 }} />
                )}
                {turn.error ? (
                  <Typography color="error" variant="body2">
                    {turn.error}
                  </Typography>
                ) : (
                  <Typography variant="body2" component="div" sx={{ lineHeight: 1.9, whiteSpace: "pre-wrap" }}>
                    <LatexText text={turn.answer} />
                    {!turn.done && turn.answer && <CircularProgress size={12} sx={{ ml: 1 }} />}
                  </Typography>
                )}
                {!turn.answer && !turn.error && (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={14} />
                    <Typography variant="caption" color="text.secondary">
                      麦兜正在分析…
                    </Typography>
                  </Stack>
                )}
              </Paper>
            </Stack>
          </React.Fragment>
        ))}
        <div ref={bottomRef} />
      </Box>

      {/* 输入区 */}
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <TextField
          fullWidth
          multiline
          minRows={2}
          maxRows={5}
          size="small"
          placeholder="把做错的题目输入到这里…（Enter 发送，Shift+Enter 换行）"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 1 }} alignItems="center">
          <TextField
            fullWidth
            size="small"
            placeholder="（可选）你的错误作答，填了分析更准"
            value={myAnswer}
            onChange={(e) => setMyAnswer(e.target.value)}
          />
          <Button
            variant="contained"
            endIcon={<SendIcon />}
            onClick={() => void send()}
            disabled={busy || question.trim().length < 4}
            sx={{ whiteSpace: "nowrap", minHeight: 44 }}
          >
            发送分析
          </Button>
        </Stack>
      </Paper>
    </Box>
  );
}
