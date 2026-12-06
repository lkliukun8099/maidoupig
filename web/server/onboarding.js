/**
 * OnboardingService（架构 §6）：向导状态 / init-data-dir / complete。
 * 状态位：app_meta.onboarding_done；未完成时其余 API 返回 1005。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { AppError } from "./errors.js";
import { listProfiles, createProfile } from "./db/dao/profile.js";
import { importSeed } from "./db/dao/kg.js";
import { PRESETS, DEFAULT_ROUTE_POLICIES } from "./ai/presets.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KG_SEED_PATH = path.resolve(__dirname, "../resources/kg_seed/math_sujiao.json");

export class OnboardingService {
  /**
   * @param {import('./db/index.js').Db} db
   * @param {import('./config.js').ConfigStore} config
   * @param {import('./ai/gateway.js').Gateway} gateway
   */
  constructor(db, config, gateway) {
    this.db = db;
    this.config = config;
    this.gateway = gateway;
  }

  isDone() {
    try {
      return this.db.getMeta("onboarding_done") === "1";
    } catch {
      return false;
    }
  }

  status() {
    return {
      needsOnboarding: !this.isDone(),
      dataDir: this.config.getDataDir(),
      step: this.isDone() ? "done" : "welcome",
    };
  }

  /**
   * 向导②：校验/创建数据文件夹并初始化 schema。
   * 已存在且有 DB → 复用并跑迁移，返回 existingProfiles（前端跳到 ⑤）。
   */
  initDataDir(inputPath) {
    const target = path.resolve(String(inputPath || "").trim() || "./data");
    const existed = fs.existsSync(target);
    for (const sub of ["", "uploads", "backups", "exports"]) {
      fs.mkdirSync(path.join(target, sub), { recursive: true });
    }
    const hadDb = fs.existsSync(path.join(target, "maiduo.sqlite"));

    // 切换数据文件夹：关闭旧连接 → 打开新目录并迁移（架构 §3.3）
    this.db.reopen(target);
    this.config.setDataDir(target);
    this.config.save();

    const existingProfiles = hadDb ? listProfiles(this.db.raw()) : [];
    return { dataDir: target, created: !existed, reused: hadDb, existingProfiles };
  }

  /**
   * 向导⑤：创建首个 profile + 导入 kg 种子 + 可选 LLM Key + 可选口令，置 onboarding_done。
   * @param {{profileName:string, avatar?:string,
   *          llm?:{preset:string, baseUrl?:string, model?:string, apiKey:string},
   *          adminPassword?:string}} dto
   */
  complete(dto) {
    if (this.isDone()) throw AppError.invalidParam("初始化向导已完成");
    const profileName = String(dto.profileName ?? "").trim();
    if (!profileName) throw AppError.invalidParam("请填写昵称");

    const db = this.db.raw();
    const profile = this.db.transaction(() => {
      // 已有 profile（复用数据文件夹场景）则直接使用第一个
      const existing = listProfiles(db);
      const p = existing[0] ?? createProfile(db, { name: profileName, avatar: dto.avatar ?? "🐷" });
      // 导入苏教版数学三级图谱种子（幂等）
      if (fs.existsSync(KG_SEED_PATH)) {
        const seed = JSON.parse(fs.readFileSync(KG_SEED_PATH, "utf-8"));
        importSeed(db, seed);
      }
      return p;
    });

    // LLM 配置（可选）：按预设 upsert provider + 默认路由策略
    if (dto.llm?.apiKey) {
      const preset = PRESETS.find((p) => p.id === dto.llm.preset);
      this.config.upsertProvider({
        id: preset?.id ?? dto.llm.preset ?? "custom",
        name: preset?.name ?? "自定义",
        kind: preset?.kind ?? "text",
        baseUrl: dto.llm.baseUrl || preset?.baseUrl || "",
        model: dto.llm.model || preset?.model || "",
        apiKey: dto.llm.apiKey,
        enabled: true,
      });
      // 视觉任务若用户配的是文本预设，保持默认路由（无视觉 Key → OCR 4003 引导手动录入）
      const kind = preset?.kind ?? "text";
      const policies = structuredClone(DEFAULT_ROUTE_POLICIES);
      if (kind === "text") {
        for (const t of ["attribution", "variant_gen", "variant_check", "ask"]) {
          policies[t] = { ...policies[t], primary: preset?.id ?? "custom" };
        }
      } else {
        policies.ocr_vision = { primary: preset?.id ?? "glm-4v", fallbacks: [], timeoutMs: 45000 };
      }
      this.config.data.routePolicies = policies;
      this.config.save();
    } else {
      // 无 Key：仍写入默认路由策略结构（后续设置页填 Key 即生效）
      if (!this.config.data.routePolicies || Object.keys(this.config.data.routePolicies).length === 0) {
        this.config.data.routePolicies = structuredClone(DEFAULT_ROUTE_POLICIES);
        this.config.save();
      }
    }

    if (dto.adminPassword) {
      this.config.setAdminPassword(String(dto.adminPassword));
    }

    if (!this.db.getMeta("install_id")) {
      this.db.setMeta("install_id", crypto.randomUUID());
    }
    this.db.setMeta("data_dir", this.config.getDataDir());
    this.db.setMeta("onboarding_done", "1");
    return { profile };
  }
}
