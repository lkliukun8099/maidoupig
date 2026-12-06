/**
 * 熔断状态机（架构 §5）：连续 3 次失败 Open 30s，半开单探测。
 */

const FAILURE_THRESHOLD = 3;
const OPEN_MS = 30_000;

export class CircuitBreaker {
  constructor() {
    this.state = "closed"; // closed | open | half_open
    this.failures = 0;
    this.openedAt = 0;
    this.halfOpenInFlight = false;
  }

  /** 是否允许本次请求通过 */
  allow() {
    if (this.state === "closed") return true;
    if (this.state === "open") {
      if (Date.now() - this.openedAt >= OPEN_MS) {
        this.state = "half_open";
        this.halfOpenInFlight = false;
      } else {
        return false;
      }
    }
    // half_open：单探测
    if (this.halfOpenInFlight) return false;
    this.halfOpenInFlight = true;
    return true;
  }

  onSuccess() {
    this.state = "closed";
    this.failures = 0;
    this.halfOpenInFlight = false;
  }

  onFailure() {
    this.halfOpenInFlight = false;
    if (this.state === "half_open") {
      this.state = "open";
      this.openedAt = Date.now();
      return;
    }
    this.failures += 1;
    if (this.failures >= FAILURE_THRESHOLD) {
      this.state = "open";
      this.openedAt = Date.now();
    }
  }
}

/** 按 provider 维度的熔断器注册表 */
export class BreakerRegistry {
  constructor() {
    this.map = new Map();
  }

  get(key) {
    if (!this.map.has(key)) this.map.set(key, new CircuitBreaker());
    return this.map.get(key);
  }
}
