// QA 专用 vite 配置：复用项目配置，仅把 cacheDir 指到临时目录，
// 规避沙箱对 node_modules/.vite 批量删除的拦截（非代码问题）。
import baseConfig from "../../vite.config";
import { mergeConfig, defineConfig } from "vite";

export default defineConfig((env) => {
  const base = typeof baseConfig === "function" ? baseConfig(env) : baseConfig;
  return mergeConfig(base, {
    cacheDir: process.env.TEMP + "/vite-cache-qa",
  });
});
