// 应用根组件：onboarding 守卫 + 8 页路由（懒加载）+ 响应式导航（<900px 底部导航 / ≥900px Drawer）
import React, { Suspense, useEffect, useMemo } from "react";
import { Routes, Route, useNavigate, useLocation, Navigate } from "react-router-dom";
import {
  AppBar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  CircularProgress,
  CssBaseline,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Snackbar,
  Alert,
  ThemeProvider,
  Toolbar,
  Typography,
  useMediaQuery,
} from "@mui/material";
import HomeIcon from "@mui/icons-material/Home";
import AddPhotoAlternateIcon from "@mui/icons-material/AddPhotoAlternate";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import FitnessCenterIcon from "@mui/icons-material/FitnessCenter";
import InsightsIcon from "@mui/icons-material/Insights";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import SettingsIcon from "@mui/icons-material/Settings";
import { createAppTheme } from "./theme";
import { useAppStore } from "./stores/appStore";
import ProfileSwitcher from "./components/ProfileSwitcher";
import { prewarmCvWorker } from "./utils/cvPrewarm";

// 路由级懒加载（首屏只含框架 + HomePage，echarts/katex/opencv 动态分包）
const HomePage = React.lazy(() => import("./pages/HomePage"));
const NewMistakePage = React.lazy(() => import("./pages/NewMistakePage"));
const MistakeListPage = React.lazy(() => import("./pages/MistakeListPage"));
const MistakeDetailPage = React.lazy(() => import("./pages/MistakeDetailPage"));
const TrainPage = React.lazy(() => import("./pages/TrainPage"));
const ReportPage = React.lazy(() => import("./pages/ReportPage"));
const AskPage = React.lazy(() => import("./pages/AskPage"));
const SettingsPage = React.lazy(() => import("./pages/SettingsPage"));
const OnboardingWizard = React.lazy(() => import("./pages/OnboardingWizard"));

const DRAWER_WIDTH = 216;

/** 桌面侧边导航项 */
const NAV_ITEMS = [
  { path: "/", label: "今日面板", icon: <HomeIcon /> },
  { path: "/new", label: "录入错题", icon: <AddPhotoAlternateIcon /> },
  { path: "/mistakes", label: "错题本", icon: <MenuBookIcon /> },
  { path: "/train", label: "今日训练", icon: <FitnessCenterIcon /> },
  { path: "/report", label: "诊断报告", icon: <InsightsIcon /> },
  { path: "/ask", label: "问一问", icon: <SmartToyIcon /> },
  { path: "/settings", label: "设置", icon: <SettingsIcon /> },
];

/** 移动端底部导航（5 项：今日/录入/错题本/训练/我的） */
const MOBILE_NAV = [
  { path: "/", label: "今日", icon: <HomeIcon /> },
  { path: "/new", label: "录入", icon: <AddPhotoAlternateIcon /> },
  { path: "/mistakes", label: "错题本", icon: <MenuBookIcon /> },
  { path: "/train", label: "训练", icon: <FitnessCenterIcon /> },
  { path: "/settings", label: "我的", icon: <SettingsIcon /> },
];

function Loading(): React.JSX.Element {
  return (
    <Box sx={{ display: "flex", justifyContent: "center", mt: 10 }}>
      <CircularProgress />
    </Box>
  );
}

/** 主 Shell（onboarding 完成后才进入） */
function MainShell(): React.JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useMediaQuery("(max-width:899.95px)");

  const matched = MOBILE_NAV.map((n) => n.path).filter((p) =>
    p === "/" ? location.pathname === "/" : location.pathname.startsWith(p)
  );
  const selectedPath = matched[0] ?? "/";

  return (
    <Box sx={{ display: "flex", height: "100%" }}>
      <AppBar position="fixed" color="default" sx={{ zIndex: (t) => t.zIndex.drawer + 1 }}>
        <Toolbar variant="dense">
          <Typography variant="h6" sx={{ flexGrow: 1, fontWeight: 700 }}>
            麦兜错题本
          </Typography>
          <ProfileSwitcher />
        </Toolbar>
      </AppBar>

      {!isMobile && (
        <Drawer
          variant="permanent"
          sx={{
            width: DRAWER_WIDTH,
            flexShrink: 0,
            "& .MuiDrawer-paper": { width: DRAWER_WIDTH, boxSizing: "border-box" },
          }}
        >
          <Toolbar variant="dense" />
          <List dense>
            {NAV_ITEMS.map((item) => (
              <ListItemButton
                key={item.path}
                selected={
                  item.path === "/"
                    ? location.pathname === "/"
                    : location.pathname.startsWith(item.path)
                }
                onClick={() => navigate(item.path)}
              >
                <ListItemIcon sx={{ minWidth: 36 }}>{item.icon}</ListItemIcon>
                <ListItemText primary={item.label} />
              </ListItemButton>
            ))}
          </List>
        </Drawer>
      )}

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          p: { xs: 1.5, md: 2 },
          overflow: "auto",
          height: "100%",
          pb: { xs: 9, md: 2 }, // 移动端给底部导航留位
        }}
      >
        <Toolbar variant="dense" />
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/new" element={<NewMistakePage />} />
            <Route path="/mistakes" element={<MistakeListPage />} />
            <Route path="/mistakes/:id" element={<MistakeDetailPage />} />
            <Route path="/train" element={<TrainPage />} />
            <Route path="/report" element={<ReportPage />} />
            <Route path="/ask" element={<AskPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Box>

      {isMobile && (
        <Paper
          className="safe-bottom"
          sx={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: (t) => t.zIndex.appBar }}
        >
          <BottomNavigation
            showLabels
            value={selectedPath}
            onChange={(_, v) => navigate(v)}
          >
            {MOBILE_NAV.map((n) => (
              <BottomNavigationAction key={n.path} value={n.path} label={n.label} icon={n.icon} />
            ))}
          </BottomNavigation>
        </Paper>
      )}
    </Box>
  );
}

export default function App(): React.JSX.Element {
  const { darkMode, notice, closeNotice, bootstrapped, onboardingDone, bootstrap } = useAppStore();

  const theme = useMemo(() => createAppTheme(darkMode ? "dark" : "light"), [darkMode]);

  // 启动时拉取健康状态，决定进入向导还是主 Shell（架构 §6.1 守卫）
  useEffect(() => {
    void bootstrap();
    // 微信等内嵌 webview 常驻内存不触发重挂载：页面重新可见时自愈刷新守卫状态
    const onVisible = () => {
      if (document.visibilityState === "visible") void bootstrap();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [bootstrap]);

  // 提速优化②：bootstrap 完成后于空闲期预热 OpenCV WASM（下载/编译进缓存，失败静默）
  useEffect(() => {
    if (bootstrapped) prewarmCvWorker();
  }, [bootstrapped]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {!bootstrapped ? (
        <Loading />
      ) : !onboardingDone ? (
        <Suspense fallback={<Loading />}>
          <OnboardingWizard />
        </Suspense>
      ) : (
        <MainShell />
      )}
      {/* 全局通知（api/client 统一弹错也走这里） */}
      <Snackbar
        open={notice !== null}
        autoHideDuration={5000}
        onClose={closeNotice}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert onClose={closeNotice} severity={notice?.severity ?? "info"} variant="filled">
          {notice?.message ?? ""}
        </Alert>
      </Snackbar>
    </ThemeProvider>
  );
}
