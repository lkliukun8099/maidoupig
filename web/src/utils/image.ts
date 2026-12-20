/**
 * 图像处理工具集：HEIC 检测/转换、Promise 超时保护、Blob ↔ dataURL。
 *
 * 背景（iPhone 微信内置浏览器拍照问题）：
 * - iPhone 相机默认 HEIC 格式，微信 webview 不一定会转码，
 *   canvas / createImageBitmap 无法解码 HEIC → 压缩流程静默卡死或黑图；
 * - 因此所有入口先做 HEIC 检测并用 heic2any 转 JPEG，再加超时兜底。
 */

/** 图片处理统一超时（ms）：防止解码/转换静默卡死导致无限转圈 */
export const IMAGE_PROCESS_TIMEOUT_MS = 15000;

/**
 * Promise 超时保护。
 * 超时后 reject 带明确文案的 Error，由调用方提示用户而非无限等待。
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });
}

/**
 * 判断是否为 HEIC/HEIF 图片。
 * 按 MIME 优先、扩展名兜底（iOS 微信常给出空 type 或 application/octet-stream）。
 */
export function isHeicFile(file: File | Blob): boolean {
  const type = (file.type || "").toLowerCase();
  if (
    type === "image/heic" ||
    type === "image/heif" ||
    type === "image/heic-sequence" ||
    type === "image/heif-sequence"
  ) {
    return true;
  }
  const name = file instanceof File ? (file.name || "").toLowerCase() : "";
  return name.endsWith(".heic") || name.endsWith(".heif");
}

/**
 * HEIC/HEIF → JPEG Blob。
 * heic2any 为纯 JS 解码器（libheif WASM），体积较大，故动态 import 避免拖慢首屏。
 * 多图 HEIC 序列取第一帧。整体带 15s 超时保护。
 */
export async function heicToJpeg(blob: Blob, quality = 0.9): Promise<Blob> {
  const out = await withTimeout(
    import("heic2any").then((mod) =>
      mod.default({ blob, toType: "image/jpeg", quality })
    ),
    IMAGE_PROCESS_TIMEOUT_MS,
    "HEIC 照片转换超时，请改用 JPEG/PNG 图片重试"
  );
  const result = Array.isArray(out) ? out[0] : out;
  if (!result) {
    throw new Error("HEIC 照片转换失败，请重试或换一张 JPEG/PNG 图片");
  }
  return result;
}

/** Blob/File → dataURL（用于 sessionStorage 草稿持久化与裁剪组件输入） */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("图片读取失败，请重试"));
    reader.readAsDataURL(blob);
  });
}
