/**
 * ConfigStore（架构 §1.2/§9-3）：data/config.json 读写 + 600 权限 + Key 掩码 + scrypt 口令。
 * config.json 是唯一明文落盘点，严禁出现在响应/日志/导出包（导出时掩码）。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { maskKey } from "./utils/pii.js";

const SCRYPT_N = 16384;
const KEY_LEN = 32;

const DEFAULT_CONFIG = {
  dataDir: null,
  providers: [], // [{id,name,kind:'text'|'vision',baseUrl,model,apiKey,enabled}]
  routePolicies: {}, // {taskType: {primary, fallbacks:[], timeoutMs}}
  adminPassword: null, // "scrypt$N$salt$hash"
  reviewDefaults: { intervals: [1, 3, 7, 15, 30] },
};

export class ConfigStore {
  /** @param {string} dataDir */
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, "config.json");
    this.data = structuredClone(DEFAULT_CONFIG);
  }

  getDataDir() {
    return this.data.dataDir ?? this.dataDir;
  }

  setDataDir(dir) {
    this.dataDir = dir;
    this.data.dataDir = dir;
    this.filePath = path.join(dir, "config.json");
  }

  /** 加载（不存在则用默认） */
  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, "utf-8"));
        this.data = { ...structuredClone(DEFAULT_CONFIG), ...raw };
        if (raw.dataDir) this.dataDir = raw.dataDir;
      }
    } catch {
      this.data = structuredClone(DEFAULT_CONFIG);
    }
    return this.data;
  }

  /** 保存并尽量收紧权限为 600 */
  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf-8");
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      /* Windows 上 chmod 语义有限，尽力而为 */
    }
  }

  // ---- providers / 路由策略 ----

  getProviders() {
    return this.data.providers ?? [];
  }

  getProvider(id) {
    return this.getProviders().find((p) => p.id === id) ?? null;
  }

  /** 新增/更新 provider（apiKey 空串=不修改，'__CLEAR__'=删除） */
  upsertProvider(input) {
    const list = this.getProviders();
    const idx = list.findIndex((p) => p.id === input.id);
    const prev = idx >= 0 ? list[idx] : null;
    const apiKey =
      input.apiKey === "__CLEAR__"
        ? ""
        : input.apiKey === "" || input.apiKey === undefined
          ? (prev?.apiKey ?? "")
          : input.apiKey;
    const next = {
      id: input.id,
      name: input.name ?? prev?.name ?? input.id,
      kind: input.kind ?? prev?.kind ?? "text",
      baseUrl: (input.baseUrl ?? prev?.baseUrl ?? "").replace(/\/+$/, ""),
      model: input.model ?? prev?.model ?? "",
      apiKey,
      enabled: input.enabled ?? prev?.enabled ?? true,
    };
    if (idx >= 0) list[idx] = next;
    else list.push(next);
    this.data.providers = list;
    this.save();
    return next;
  }

  removeProvider(id) {
    this.data.providers = this.getProviders().filter((p) => p.id !== id);
    this.save();
  }

  getRoutePolicy(taskType) {
    return this.data.routePolicies?.[taskType] ?? null;
  }

  setRoutePolicy(taskType, policy) {
    this.data.routePolicies = { ...(this.data.routePolicies ?? {}), [taskType]: policy };
    this.save();
  }

  // ---- 掩码视图（任何响应/导出只走这里） ----

  maskProvider(p) {
    return {
      id: p.id,
      name: p.name,
      kind: p.kind,
      baseUrl: p.baseUrl,
      model: p.model,
      apiKeyMasked: p.apiKey ? maskKey(p.apiKey) : "",
      hasKey: Boolean(p.apiKey),
      enabled: p.enabled !== false,
    };
  }

  getMasked() {
    return {
      dataDir: this.getDataDir(),
      providers: this.getProviders().map((p) => this.maskProvider(p)),
      routePolicies: this.data.routePolicies ?? {},
      reviewDefaults: this.data.reviewDefaults ?? { intervals: [1, 3, 7, 15, 30] },
      adminPasswordEnabled: Boolean(this.data.adminPassword),
    };
  }

  // ---- 管理口令（scrypt 哈希） ----

  hasAdminPassword() {
    return Boolean(this.data.adminPassword);
  }

  setAdminPassword(password) {
    if (!password) {
      this.data.adminPassword = null;
    } else {
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = crypto.scryptSync(password, salt, KEY_LEN, { N: SCRYPT_N }).toString("hex");
      this.data.adminPassword = `scrypt$${SCRYPT_N}$${salt}$${hash}`;
    }
    this.save();
  }

  verifyAdminPassword(password) {
    const stored = this.data.adminPassword;
    if (!stored) return false;
    try {
      const [algo, nStr, salt, hash] = stored.split("$");
      if (algo !== "scrypt") return false;
      const calc = crypto
        .scryptSync(String(password), salt, KEY_LEN, { N: Number(nStr) })
        .toString("hex");
      return crypto.timingSafeEqual(Buffer.from(calc, "hex"), Buffer.from(hash, "hex"));
    } catch {
      return false;
    }
  }
}
