// QA 严过关 独立攻击式用例（BugFix 回归加固，与工程师用例互补）：
// 1) fake timers 验证超时定时器语义（不信任真实时间等待）
// 2) 同一 worker 并发调用：一个超时、另一个必须不受影响地 resolve
// 3) 超时后 worker 迟到回包 / 迟到 error：不得抛错、不得二次 settle
// 4) ok=false 且缺 error 字段时的兜底文案
// 运行：npx vitest run src/components/ImageCropper.callWorker.qa.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callWorker } from "./ImageCropper";

type Listener = (e: Event) => void;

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
  emitMessage(data: unknown): void {
    this.listeners.get("message")?.forEach((fn) => fn(new MessageEvent("message", { data })));
  }
  emitError(): void {
    this.listeners.get("error")?.forEach((fn) => fn(new Event("error")));
  }
}

const fakeImage = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as ImageData;

describe("callWorker · QA 攻击式验证", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("永不回包的 worker：fake timers 推进到 timeoutMs 精确时刻才 reject", async () => {
    const worker = new FakeWorker();
    const p = callWorker(worker as unknown as Worker, "detectEdges", fakeImage, {}, 5000);
    const assertion = expect(p).rejects.toThrow(/超时/);

    await vi.advanceTimersByTimeAsync(4999); // 差 1ms：不得提前 reject
    let settled = false;
    void p.then(() => (settled = true), () => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1); // 到达 5000ms：reject
    await assertion;
    // 全部监听已清理
    expect(worker.listenerCount("message")).toBe(0);
    expect(worker.listenerCount("error")).toBe(0);
    expect(worker.listenerCount("messageerror")).toBe(0);
  });

  it("并发调用：A 超时 reject 不影响同 worker 上 pending 的 B 正常 resolve", async () => {
    const worker = new FakeWorker();
    const pA = callWorker<{ v: number }>(worker as unknown as Worker, "detectEdges", fakeImage, {}, 100);
    const pB = callWorker<{ v: number }>(worker as unknown as Worker, "cropRegion", fakeImage, {}, 5000);
    const idA = (worker.posted[0] as { id: number }).id;
    const idB = (worker.posted[1] as { id: number }).id;
    expect(idA).not.toBe(idB);

    const aAssert = expect(pA).rejects.toThrow(/超时/);
    await vi.advanceTimersByTimeAsync(100); // A 超时
    await aAssert;
    // A 的清理不得误伤 B 的监听
    expect(worker.listenerCount("message")).toBe(1);

    worker.emitMessage({ id: idB, ok: true, payload: { v: 42 } });
    await expect(pB).resolves.toEqual({ v: 42 });
    expect(worker.listenerCount("message")).toBe(0);
  });

  it("超时后迟到回包与迟到 error：静默忽略，无二次 settle / 无未捕获异常", async () => {
    const worker = new FakeWorker();
    const p = callWorker(worker as unknown as Worker, "detectEdges", fakeImage, {}, 100);
    const id = (worker.posted[0] as { id: number }).id;
    const assertion = expect(p).rejects.toThrow(/超时/);
    await vi.advanceTimersByTimeAsync(100);
    await assertion;

    // 迟到消息与迟到 error 均不应抛异常（监听已移除）
    expect(() => {
      worker.emitMessage({ id, ok: true, payload: { points: [] } });
      worker.emitMessage({ id, ok: false, error: "late failure" });
      worker.emitError();
    }).not.toThrow();
  });

  it("ok=false 且缺 error 字段：reject 兜底文案「图像处理失败」", async () => {
    const worker = new FakeWorker();
    const p = callWorker(worker as unknown as Worker, "cropRegion", fakeImage, {}, 1000);
    const id = (worker.posted[0] as { id: number }).id;
    worker.emitMessage({ id, ok: false });
    await expect(p).rejects.toThrow("图像处理失败");
  });
});
