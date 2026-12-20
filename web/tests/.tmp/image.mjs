const IMAGE_PROCESS_TIMEOUT_MS = 15e3;
function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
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
function isHeicFile(file) {
  const type = (file.type || "").toLowerCase();
  if (type === "image/heic" || type === "image/heif" || type === "image/heic-sequence" || type === "image/heif-sequence") {
    return true;
  }
  const name = file instanceof File ? (file.name || "").toLowerCase() : "";
  return name.endsWith(".heic") || name.endsWith(".heif");
}
async function heicToJpeg(blob, quality = 0.9) {
  const out = await withTimeout(
    import("heic2any").then(
      (mod) => mod.default({ blob, toType: "image/jpeg", quality })
    ),
    IMAGE_PROCESS_TIMEOUT_MS,
    "HEIC \u7167\u7247\u8F6C\u6362\u8D85\u65F6\uFF0C\u8BF7\u6539\u7528 JPEG/PNG \u56FE\u7247\u91CD\u8BD5"
  );
  const result = Array.isArray(out) ? out[0] : out;
  if (!result) {
    throw new Error("HEIC \u7167\u7247\u8F6C\u6362\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5\u6216\u6362\u4E00\u5F20 JPEG/PNG \u56FE\u7247");
  }
  return result;
}
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("\u56FE\u7247\u8BFB\u53D6\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5"));
    reader.readAsDataURL(blob);
  });
}
export {
  IMAGE_PROCESS_TIMEOUT_MS,
  blobToDataUrl,
  heicToJpeg,
  isHeicFile,
  withTimeout
};
