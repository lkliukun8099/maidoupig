// 顶栏档案切换器（W-F11）：头像 + 昵称下拉切换，切换后各 store 缓存失效
import React, { useState } from "react";
import { Avatar, Chip, Menu, MenuItem, Divider, ListItemIcon, ListItemText } from "@mui/material";
import PersonAddIcon from "@mui/icons-material/PersonAdd";
import { useNavigate } from "react-router-dom";
import { useAppStore } from "../stores/appStore";
import { useMistakeStore } from "../stores/mistakeStore";
import { useTrainStore } from "../stores/trainStore";
import { useReportStore } from "../stores/reportStore";

export default function ProfileSwitcher(): React.JSX.Element {
  const navigate = useNavigate();
  const { profiles, currentProfileId, setProfile } = useAppStore();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  const current = profiles.find((p) => p.id === currentProfileId);

  const switchTo = (id: number) => {
    setAnchor(null);
    if (id === currentProfileId) return;
    setProfile(id);
    // profile 隔离：切换即失效各域缓存（AC-W5）
    useMistakeStore.getState().invalidate();
    useTrainStore.setState({ queue: [], feedbacks: {}, drafts: [] });
    useReportStore.setState({ report: null });
    navigate("/");
  };

  return (
    <>
      <Chip
        avatar={<Avatar sx={{ bgcolor: "primary.main" }}>{current?.avatar ?? "🐷"}</Avatar>}
        label={current?.name ?? "未选择档案"}
        onClick={(e) => setAnchor(e.currentTarget)}
        variant="outlined"
        size="small"
        sx={{ cursor: "pointer" }}
      />
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {profiles.map((p) => (
          <MenuItem key={p.id} selected={p.id === currentProfileId} onClick={() => switchTo(p.id)}>
            <ListItemIcon sx={{ minWidth: 32 }}>{p.avatar ?? "🐷"}</ListItemIcon>
            <ListItemText>{p.name}</ListItemText>
          </MenuItem>
        ))}
        <Divider />
        <MenuItem
          onClick={() => {
            setAnchor(null);
            navigate("/settings");
          }}
        >
          <ListItemIcon sx={{ minWidth: 32 }}>
            <PersonAddIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>管理档案…</ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
