/**
 * image.ts 纯函数单测（QA Round 1 独立回归，node:test 零依赖）。
 * 覆盖：isHeicFile（MIME 优先/扩展名兜底/大小写）、withTimeout（解析/拒绝/超时/迟到忽略）、
 * blobToDataUrl（FileReader polyfill 往返）、heicToJpeg 伪造 Blob 的失败路径（拒绝而非卡死）。
 * 说明：image.ts 经 esbuild 转译为 tests/.tmp/image.mjs（npm run test:image 自动完成）。
 */
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

// FileReader polyfill（Node 无此 API；用 Blob.arrayBuffer 实现最小可用版）
class FileReaderPolyfill {
  constructor() {
    this.result = null;
    this.onload = null;
    this.onerror = null;
  }
  readAsDataURL(blob) {
    blob
      .arrayBuffer()
      .then((buf) => {
        const base64 = Buffer.from(buf).toString("base64");
        this.result = `data:${blob.type || "application/octet-stream"};base64,${base64}`;
        this.onload?.();
      })
      .catch(() => this.onerror?.());
  }
}

let image; // 转译后的被测模块

before(async () => {
  globalThis.FileReader = FileReaderPolyfill;
  execSync(
    `npx esbuild src/utils/image.ts --format=esm --platform=node --outfile=tests/.tmp/image.mjs`,
    { cwd: webRoot, stdio: "pipe" }
  );
  image = await import("./.tmp/image.mjs");
});

describe("isHeicFile：MIME 优先", () => {
  it("image/heic MIME 命中", () => {
    const f = new File([new Uint8Array(4)], "photo.jpg", { type: "image/heic" });
    assert.equal(image.isHeicFile(f), true);
  });

  it("image/heif 与 sequence 变体命中", () => {
    for (const type of ["image/heif", "image/heic-sequence", "image/heif-sequence"]) {
      const f = new File([new Uint8Array(4)], "a.png", { type });
      assert.equal(image.isHeicFile(f), true, `${type} 应命中`);
    }
  });

  it("MIME 大小写不敏感（IMAGE/HEIC）", () => {
    const f = new File([new Uint8Array(4)], "a.png", { type: "IMAGE/HEIC" });
    assert.equal(image.isHeicFile(f), true);
  });

  it("普通 image/jpeg 不命中", () => {
    const f = new File([new Uint8Array(4)], "photo.jpeg", { type: "image/jpeg" });
    assert.equal(image.isHeicFile(f), false);
  });
});

describe("isHeicFile：扩展名兜底（iOS 微信空 MIME 场景）", () => {
  it("空 MIME + .heic 扩展名命中", () => {
    const f = new File([new Uint8Array(4)], "IMG_0001.heic", { type: "" });
    assert.equal(image.isHeicFile(f), true);
  });

  it("application/octet-stream + .heif 命中", () => {
    const f = new File([new Uint8Array(4)], "IMG_0002.HEIF", { type: "application/octet-stream" });
    assert.equal(image.isHeicFile(f), true);
  });

  it("空 MIME + .jpg 不命中", () => {
    const f = new File([new Uint8Array(4)], "photo.jpg", { type: "" });
    assert.equal(image.isHeicFile(f), false);
  });

  it("文件名含 heic 但扩展名为 .jpg 不命中（误报防护）", () => {
    const f = new File([new Uint8Array(4)], "heic-backup.jpg", { type: "image/jpeg" });
    assert.equal(image.isHeicFile(f), false);
  });

  it("无名称 Blob 仅靠 MIME 判定", () => {
    const heicBlob = new Blob([new Uint8Array(4)], { type: "image/heic" });
    const jpgBlob = new Blob([new Uint8Array(4)], { type: "image/jpeg" });
    assert.equal(image.isHeicFile(heicBlob), true);
    assert.equal(image.isHeicFile(jpgBlob), false);
  });
});

describe("withTimeout", () => {
  it("按时解析返回原值", async () => {
    const v = await image.withTimeout(Promise.resolve(42), 100, "超时");
    assert.equal(v, 42);
  });

  it("被包裹 Promise 拒绝时透传原始 Error", async () => {
    const orig = new Error("解码炸了");
    await assert.rejects(image.withTimeout(Promise.reject(orig), 100, "超时"), (e) => {
      assert.equal(e.message, "解码炸了");
      return true;
    });
  });

  it("非 Error 拒绝值包装为 Error", async () => {
    await assert.rejects(image.withTimeout(Promise.reject("字符串错误"), 100, "超时"), (e) => {
      assert.ok(e instanceof Error);
      assert.equal(e.message, "字符串错误");
      return true;
    });
  });

  it("超时后以指定文案拒绝", async () => {
    const slow = new Promise((resolve) => setTimeout(resolve, 5000));
    await assert.rejects(image.withTimeout(slow, 30, "HEIC 照片转换超时"), (e) => {
      assert.equal(e.message, "HEIC 照片转换超时");
      return true;
    });
  });

  it("超时拒绝后迟到的 resolve 被忽略（不产生 unhandled）", async () => {
    let resolveSlow;
    const slow = new Promise((resolve) => { resolveSlow = resolve; });
    const wrapped = image.withTimeout(slow, 20, "超时");
    await assert.rejects(wrapped, /超时/);
    resolveSlow("迟到值"); // 不应抛错或改变结果
    await assert.rejects(wrapped, /超时/);
  });
});

describe("blobToDataUrl", () => {
  it("Blob 内容正确编码为 dataURL（往返一致）", async () => {
    const payload = new TextEncoder().encode("hello-heic");
    const blob = new Blob([payload], { type: "image/jpeg" });
    const dataUrl = await image.blobToDataUrl(blob);
    assert.match(dataUrl, /^data:image\/jpeg;base64,/);
    const decoded = Buffer.from(dataUrl.split(",")[1], "base64").toString("utf8");
    assert.equal(decoded, "hello-heic");
  });

  it("空 Blob 也能产出合法 dataURL", async () => {
    const dataUrl = await image.blobToDataUrl(new Blob([], { type: "image/png" }));
    assert.match(dataUrl, /^data:image\/png;base64,/);
  });
});

describe("heicToJpeg：伪造 HEIC 数据的失败路径", () => {
  it("非法 HEIC 内容被拒绝（Error），而非静默卡死", async () => {
    const fake = new Blob([new TextEncoder().encode("这不是HEIC")], { type: "image/heic" });
    await assert.rejects(image.heicToJpeg(fake), (e) => {
      assert.ok(e instanceof Error, "必须抛 Error 而非挂起");
      assert.ok(e.message.length > 0);
      return true;
    });
    // 不限制具体文案：heic2any 解码失败 或 15s 超时兜底均为可接受拒绝
  }, { timeout: 30000 });
});
