// callWorker 超时 / error / messageerror 分支测试（微信安卓弱网卡死回归防护）。
// 运行：npx vitest run src/components/ImageCropper.callWorker.test.ts
import { describe, expect, it } from "vitest";
import { callWorker } from "./ImageCropper";

type Listener = (e: Event) => void;

/** 最小 Worker 假实现：只实现 callWorker 用到的事件接口 */
class FakeWorker {
  private listeners = new Map<string, Set<Listener>>();
  posted: unknown[] = [];

  addEventListener(type: string, fn: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  postMessage(msg: unknown): void {
    this.posted.push(msg);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  /** 模拟 worker 回消息 */
  emitMessage(data: unknown): void {
    this.listeners.get("message")?.forEach((fn) => fn(new MessageEvent("message", { data })));
  }

  /** 模拟 worker 运行时错误 */
  emitError(): void {
    this.listeners.get("error")?.forEach((fn) => fn(new Event("error")));
  }

  /** 模拟消息反序列化失败 */
  emitMessageError(): void {
    this.listeners.get("messageerror")?.forEach((fn) => fn(new Event("messageerror")));
  }
}

const fakeImage = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as ImageData;

describe("callWorker", () => {
  it("正常回包时 resolve payload，并清理全部监听", async () => {
    const worker = new FakeWorker();
    const p = callWorker<{ points: unknown[] }>(
      worker as unknown as Worker,
      "detectEdges",
      fakeImage,
      {},
      1000
    );
    const req = worker.posted[0] as { id: number };
    worker.emitMessage({ id: 999, ok: true, payload: { points: [] } }); // 非本请求 id，忽略
    worker.emitMessage({ id: req.id, ok: true, payload: { points: [{ x: 0, y: 0 }] } });
    const result = await p;
    expect(result.points).toHaveLength(1);
    expect(worker.listenerCount("message")).toBe(0);
    expect(worker.listenerCount("error")).toBe(0);
    expect(worker.listenerCount("messageerror")).toBe(0);
  });

  it("worker 回 ok=false 时 reject 业务错误", async () => {
    const worker = new FakeWorker();
    const p = callWorker(worker as unknown as Worker, "cropRegion", fakeImage, {}, 1000);
    const req = worker.posted[0] as { id: number };
    worker.emitMessage({ id: req.id, ok: false, error: "裁切区域非法" });
    await expect(p).rejects.toThrow("裁切区域非法");
  });

  it("worker 永不回包时按超时 reject，不再无限等待", async () => {
    const worker = new FakeWorker();
    const p = callWorker(worker as unknown as Worker, "detectEdges", fakeImage, {}, 50);
    await expect(p).rejects.toThrow(/超时/);
    expect(worker.listenerCount("message")).toBe(0);
  });

  it("worker 触发 error 事件时 reject 而不是挂起", async () => {
    const worker = new FakeWorker();
    const p = callWorker(worker as unknown as Worker, "perspectiveCorrect", fakeImage, {}, 1000);
    worker.emitError();
    await expect(p).rejects.toThrow(/引擎运行出错/);
    expect(worker.listenerCount("message")).toBe(0);
  });

  it("worker 触发 messageerror 事件时 reject", async () => {
    const worker = new FakeWorker();
    const p = callWorker(worker as unknown as Worker, "detectEdges", fakeImage, {}, 1000);
    worker.emitMessageError();
    await expect(p).rejects.toThrow(/无法解析/);
  });
});
