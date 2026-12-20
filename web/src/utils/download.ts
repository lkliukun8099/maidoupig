// 下载与二进制转换工具
import { IMAGE_PROCESS_TIMEOUT_MS, heicToJpeg, isHeicFile, withTimeout } from "./image";

/** dataURL → Blob（上传处理后图片用） */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, base64] = dataUrl.split(",");
  const mime = /data:(.*?);/.exec(head)?.[1] ?? "image/png";
  const binary = atob(base64 ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/** 触发浏览器下载 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * 压缩图片：长边 ≤1600px、JPEG q0.85（UW-2：控制 OCR 带宽 ~1MB）。
 *
 * 移动端加固（iPhone 微信内置浏览器）：
 * 1. HEIC/HEIF 先用 heic2any 转 JPEG（canvas/createImageBitmap 无法解码 HEIC）；
 * 2. 整体 15s 超时保护，避免解码卡死导致无限转圈；
 * 3. 失败时抛出带明确文案的 Error，由调用方提示用户。
 */
export async function compressImage(file: File | Blob, maxEdge = 1600, quality = 0.85): Promise<Blob> {
  return withTimeout(
    compressImageInner(file, maxEdge, quality),
    IMAGE_PROCESS_TIMEOUT_MS,
    "图片处理超时，请重试或选择更小的图片"
  );
}

/** 压缩实现：HEIC 预转换 → 解码 → 缩放绘制 → JPEG 编码 */
async function compressImageInner(file: File | Blob, maxEdge: number, quality: number): Promise<Blob> {
  // iPhone 拍照常见 HEIC：先转 JPEG，否则 createImageBitmap 直接失败/卡死
  const input: Blob = isHeicFile(file) ? await heicToJpeg(file) : file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(input);
  } catch {
    throw new Error("图片解码失败：可能是不支持的格式（如 HEIC），请转换为 JPEG/PNG 后重试");
  }

  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("图片处理环境初始化失败，请刷新页面后重试");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("图片编码失败，请重试"))),
        "image/jpeg",
        quality
      );
    });
  } finally {
    bitmap.close();
  }
}
