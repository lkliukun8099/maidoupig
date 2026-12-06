// React 挂载入口：主题 + 路由 + 全局状态初始化
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./styles/index.css";
import "katex/dist/katex.min.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {/* Web 版使用 history 模式，服务端 SPA fallback 到 index.html */}
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
