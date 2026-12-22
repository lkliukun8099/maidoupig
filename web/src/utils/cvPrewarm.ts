/**
 * OpenCV WASM 预热（提速优化②）。
 *
 * 背景：裁剪页首次使用时才创建 cv.worker，浏览器此时才开始下载/编译 ~8MB WASM，
 * 用户需等待数秒。预热方案：App bootstrap 完成后于浏览器空闲期创建一次性隐藏
 * worker，发一个 8×8 像素 detectEdges 探测后 terminate —— WASM 下载与编译产物
 * 进入浏览器缓存，后续真正进入裁剪页时命中缓存、秒开。
 *
 * 纪律：全程静默失败，预热出任何错都不许打扰用户。
 */

/** 预热兜底上限：无论 worker 是否响应，到时即销毁 */
const PREWARM_TIMEOUT_MS = 30_000;

let started = false;

/** 空闲调度：优先 requestIdleCallback，不支持的 webview 用 setTimeout 兜底 */
function scheduleIdle(cb: () => void): void {
  const ric = (
    window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  if (typeof ric === "function") {
    ric(cb, { timeout: 5000 });
  } else {
    window.setTimeout(cb, 2000);
  }
}

/** 应用启动完成后调用一次；重复调用自动忽略 */
export function prewarmCvWorker(): void {
  if (started) return;
  started = true;
  scheduleIdle(() => {
    let worker: Worker | null = null;
    const timer = window.setTimeout(() => {
      worker?.terminate();
      worker = null;
    }, PREWARM_TIMEOUT_MS);
    try {
      worker = new Worker(new URL("../workers/cv.worker.ts", import.meta.url), {
        type: "module",
      });
      const done = (): void => {
        window.clearTimeout(timer);
        worker?.terminate();
        worker = null;
      };
      // 静默：预热失败（网络差/编译失败）不弹错、不留未处理事件
      worker.addEventListener("error", (e) => {
        e.preventDefault();
        done();
      });
      worker.addEventListener("message", done);
      // 探测消息：强制走完整的 WASM 下载 → 编译 → 初始化路径。
      // 8×8 保证大于内部 5×5 高斯核，detectEdges 可正常跑通。
      worker.postMessage({
        id: 0,
        action: "detectEdges",
        image: new ImageData(8, 8),
      });
    } catch {
      // Worker 构造本身失败（极老 webview）：同样静默
      window.clearTimeout(timer);
      worker?.terminate();
    }
  });
}
