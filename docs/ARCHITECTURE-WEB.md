# 麦兜错题软件 Web 在线版 系统架构设计

| 项目信息 | 内容 |
|---|---|
| 文档版本 | v1.0 |
| 架构师 | Bob（高见远） |
| 输入文档 | `docs/PRD-WEB.md` v1.0（唯一权威范围）、`docs/ARCHITECTURE.md` v1.0（桌面版基线）、`chat-web/server.js`（规则引擎迁移源） |
| Language | 中文 |
| 技术栈 | Node 22 + Express 4（单端口，托管静态前端 + `/api/*` + SSE）+ better-sqlite3（WAL）+ React 18 + TypeScript + Vite + MUI + Tailwind（前端复用桌面版资产） |
| Project Name | `maiduo_web`（代码目录 `maiduo-web/`，与 `chat-web/` 并存） |

> 本文档是 Web 版实现的唯一架构依据。数据模型、业务算法（归因/掌握度/复习排程/校验）最大化复用桌面版设计，仅按 PRD-WEB 决策 D-1~D-9 裁剪。冲突处以本文档与 PRD-WEB 为准。

---

## 1. 系统架构总览

### 1.1 设计要点与难点分析

| 难点 | 应对策略 |
|---|---|
| 单端口沙箱（listen `PORT` + 0.0.0.0，无 WS 依赖） | Express 同进程托管 Vite 构建产物 `dist/`、`/api/*` REST、SSE 流式端点、上传图片静态路由 `/api/files/*`；SPA history 路由 fallback 到 `index.html` |
| 多模态 OCR（GLM-4V / Qwen-VL 双预设，OpenAI 兼容协议） | 视觉请求统一封装为 OpenAI 兼容 `chat/completions`（`image_url` base64 data-URL）；`VisionOcr` 内置两个预设模板，提示词要求「忽略手写痕迹，输出 JSON {text, latex, confidence}」；无 Key 时引导手动录入（AC-W2） |
| 无 Key 全链路兜底 | chat-web 规则引擎（9 条规则 + 数值扰动变式）合并桌面版 40 条归因规则，移植为 JS 模块；归因、变式两条链路在无 Key / 模型超时时同步降级到规则引擎，界面带降级标记（AC-W2/W10） |
| 沙箱无定时器 | 复习到期「打开时懒计算」：`GET /api/review/today` 实时查询 `next_due_at <= now`，无任何后台 cron（D-4） |
| 数据文件夹统一存储 + 首次启动向导 | 服务端可配置数据目录（env `MAIDUO_DATA_DIR`，默认 `./data`），SQLite/图片/备份/配置全部在其下；`app_meta` 无 `onboarding_done` 标记时前端强制进入 Onboarding Wizard，目录不存在自动创建并初始化 schema |
| 免登录 + 可选管理口令 | 口令 scrypt 哈希存 `config.json`；`/api/auth/unlock` 换内存 token（12h）；`requireAdmin` 中间件保护设置写操作与数据导出（W-F15，AC-W6） |
| 沙箱数据易失 | 每日备份滚动 7 份（写操作时懒触发检查）+ 一键导出全量 zip（JSON + 图片）**提升为 P0**（W-F20 提前，AC-W9） |
| 万级错题检索 ≤300ms | 沿用桌面版索引设计 + FTS5 虚表 + 覆盖索引 + 分页 |

### 1.2 架构图

```mermaid
flowchart TB
    subgraph BROWSER["浏览器（SPA，React 18 + TS）"]
        UI["页面层 8 页 + Onboarding 向导<br/>MUI + Tailwind + ECharts + KaTeX"]
        API["api/client.ts：fetch 封装（REST）+ SSE 流式读取"]
        CV["OpenCV.js WASM Worker<br/>边缘检测/透视校正/圈选"]
        LS["localStorage（可选本机 Key 覆盖）"]
    end

    subgraph SERVER["Express 单端口服务（Node 22）"]
        direction TB
        MW["中间件：JSON/multipart 解析 / requireAdmin / 统一错误 / PII 脱敏日志"]
        RT["路由层 /api/*（mistakes/ocr/attribution/variants/review/report/kg/profiles/settings/export/onboarding/auth/ask）"]
        ENG["引擎层<br/>归因(规则库→LLM) / VisionOcr(GLM-4V·Qwen-VL) / 变式生成+两闸校验 / EMA掌握度 / 艾宾浩斯排程(懒计算)"]
        GW["AI Gateway JS<br/>OpenAI 兼容适配 / 路由+单级降级 / 熔断器 / 重试 / token计量 / Key掩码"]
        DAL["数据访问层 DAO（better-sqlite3 同步 API + WAL + 单写连接）"]
        CFG["ConfigStore：data/config.json 读写 + 掩码 + scrypt 口令"]
        BAK["备份(滚动7份·写触发) / 导出(zip) / Onboarding 初始化"]
    end

    subgraph DATA["数据文件夹（MAIDUO_DATA_DIR，默认 ./data）"]
        DB[("maiduo.sqlite (WAL)<br/>FTS5 / app_meta / 迁移")]
        UP["uploads/&lt;profileId&gt;/… 错题图片"]
        BK["backups/ 滚动 7 份"]
        CJ["config.json（600 权限，Key 明文仅存于此）"]
    end

    EXT["外部 LLM：GLM-4V / Qwen-VL（视觉）· DeepSeek / GLM / Kimi 等 OpenAI 兼容文本模型（BYOK）"]

    UI --> API
    CV -->|"预处理图片 multipart"| RT
    API -->|"REST / SSE(fetch流)"| MW --> RT
    RT --> ENG --> GW
    RT --> DAL
    ENG --> DAL
    GW -->|"HTTPS/SSE"| EXT
    DAL --> DB
    RT --> UP
    BAK --> DB & BK
    CFG --> CJ
    API -.->|"本机覆盖 Key 随请求头 X-LLM-Override（可选）"| MW
```

### 1.3 前后端职责划分

| 职责 | 浏览器（React SPA） | Express 服务端 |
|---|---|---|
| UI/交互/可视化/响应式 | ✅ 全部（MUI/ECharts/KaTeX） | — |
| 图像预处理 | ✅ OpenCV.js：边缘检测、透视校正、圈选裁切（移动端 `<input capture>` 调起相机） | 仅 multipart 接收、落盘 |
| 数据库读写 | — | ✅ 唯一出口（DAO） |
| AI 调用 | — | ✅ 唯一出口（Gateway），Key 不出服务端 |
| 业务算法 | — | ✅ 归因/掌握度/复习排程/校验管道（JS 移植） |
| 密钥存储 | localStorage 仅存「本机覆盖 Key」（可选，D-6 方案 B） | ✅ `config.json`（600）+ 掩码返回 |
| 复习提醒 | ✅ 打开时拉取到期队列 + 角标 | ✅ 懒计算 `next_due_at <= now` |

> 原则沿袭桌面版：**前端只做「看和点」，所有数据与外部 I/O 收敛在服务端**。隐私审计只需盯 Gateway 一个出口。

---

## 2. 技术选型明细

### 2.1 服务端（Node）

| 能力 | 选型 | 版本 | 理由 |
|---|---|---|---|
| 运行时 | Node.js | 22 LTS | 沙箱基线；内置 `fetch`/`crypto.scrypt`/`ReadableStream`，零额外依赖实现 SSE 客户端解析 |
| Web 框架 | Express | ^4.21 | chat-web 已验证，沙箱兼容；成熟中间件生态 |
| 数据库 | better-sqlite3 | ^11.10 | 同步 API（家庭 2-3 人并发无需连接池，单写连接即「单写队列」）、WAL、FTS5 内建；`node:sqlite` 在 Node 22 仍实验性故不选 |
| 文件上传 | multer | ^2.0 | multipart 解析，10MB 限制（W-N05） |
| 打包导出 | archiver | ^7.0 | 数据导出 zip（JSON + 图片） |
| 口令哈希 | node:crypto scrypt | 内置 | 管理口令哈希 + 盐，零依赖 |
| 日志 | 自研 JSON 行日志 + PII 正则脱敏 | — | 沿用桌面版红线，不引重型日志库 |
| 测试 | vitest | ^2.1 | 与前端同 runner；DAO/引擎单测用临时目录 + `:memory:` |

> **不引入**：ORM（Prisma/TypeORM 过重且 better-sqlite3 同步风格不符）、WebSocket、Redis、cron 库、SQLCipher（D-1）、Tesseract/ONNX/SymPy sidecar（D-2/D-8）。

### 2.2 前端（复用桌面版资产）

| 能力 | 选型 | 版本 | 说明 |
|---|---|---|---|
| React + TS + Vite | — | 18.3 / 5.5 / 5.4 | 团队基线，构建产物 `dist/` 由 Express 托管 |
| UI | MUI + Tailwind | ^5.16 / ^3.4 | 与桌面版一致 |
| 状态管理 | Zustand | ^4.5 | 按域拆 store |
| 图表 | ECharts | ^5.5 | 热力图/掌握度曲线/错因分布 |
| 公式 | KaTeX + react-katex | ^0.16 / ^3.0 | LaTeX 渲染 |
| 图像处理 | @techstark/opencv-js | ^4.9 | 纯前端 WASM，沙箱无限制（D-3） |
| 路由 | react-router-dom | ^6.26 | SPA history 模式，服务端 fallback |
| 日期 | dayjs | ^1.11 | UTC 存储 → 本地时区展示 |

**dev/构建**：`vite dev` 时 `server.proxy` 将 `/api` 转发到 `http://localhost:3000`；生产为 `vite build && node server/index.js`。

### 2.3 依赖清单（npm，package.json）

```text
# dependencies（服务端 + 前端同包，单 package.json）
- express@^4.21.2                # HTTP 服务
- better-sqlite3@^11.10.0        # SQLite（WAL/FTS5）
- multer@^2.0.1                  # 图片上传（10MB 上限）
- archiver@^7.0.1                # 数据导出 zip
- react@^18.3.1 / react-dom@^18.3.1
- react-router-dom@^6.26.0
- @mui/material@^5.16.0 / @mui/icons-material@^5.16.0
- @emotion/react@^11.13.0 / @emotion/styled@^11.13.0
- tailwindcss@^3.4.10            # （+ postcss@^8.4.41 / autoprefixer@^10.4.20）
- zustand@^4.5.5
- echarts@^5.5.1
- katex@^0.16.11 / react-katex@^3.0.1
- @techstark/opencv-js@^4.9.0
- dayjs@^1.11.13

# devDependencies
- vite@^5.4.0 / @vitejs/plugin-react@^4.3.1 / typescript@^5.5.4
- vitest@^2.1.0
- @types/express / @types/multer / @types/better-sqlite3（仅类型，服务端用 JSDoc+checkJs 或纯 JS）
```

> 服务端代码采用 **ESM 纯 JS + JSDoc 类型标注**（`"type": "module"`），避免双构建链；前端 TS 正常编译。引擎/DAO 层如有需要可后续平滑升 TS。

---

## 3. 数据模型（Web 裁剪版 Schema）

### 3.1 相对桌面版的裁剪

| 处理 | 表/特性 | 依据 |
|---|---|---|
| **移除** | `conflict` 表、`sync_meta` 表 | D-7：单实例单写者无冲突合并；Web 版本身在线无同步对象 |
| **移除** | SQLCipher `PRAGMA key` | D-1：普通 SQLite |
| **移出 DB → config.json** | `model_provider`、`route_policy`（含明文 Key） | D-6：BYOK 集中服务端配置文件，掩码返回 |
| **保留** | `attribution.origin` 字段 | 数据模型兼容（`rule`/`llm`/`user`），但无 conflict 流程 |
| **保留不改** | `profile/subject/kg_node/kg_edge/mistake/mistake_fts/tag/mistake_tag_rel/attribution/variant_question/attempt/mastery/mastery_history/review_config/review_plan/ocr_job/call_log/app_meta` | 全量复用 |
| **新增** | `app_meta` 键：`onboarding_done`、`data_dir`、`install_id` | 首次启动向导状态 |

### 3.2 完整 DDL（schema v1，`server/db/schema.sql`）

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT);          -- schema_version / onboarding_done / data_dir / install_id

CREATE TABLE profile (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  avatar TEXT,                            -- emoji/色板标识，顶栏切换器用
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE subject (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,              -- math/physics/chemistry/english
  name TEXT NOT NULL
);

CREATE TABLE kg_node (
  id INTEGER PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subject(id),
  parent_id INTEGER REFERENCES kg_node(id),
  code TEXT NOT NULL,                     -- e.g. MATH.SX.FUNC.QUAD.MONO
  name TEXT NOT NULL,
  level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 3),
  textbook TEXT NOT NULL DEFAULT 'sujiao',
  extra TEXT,                             -- JSON
  UNIQUE(subject_id, code)
);
CREATE TABLE kg_edge (
  id INTEGER PRIMARY KEY,
  subject_id INTEGER NOT NULL,
  from_node INTEGER NOT NULL REFERENCES kg_node(id),
  to_node INTEGER NOT NULL REFERENCES kg_node(id),
  relation TEXT NOT NULL DEFAULT 'prerequisite'
);
CREATE INDEX idx_kg_node_parent ON kg_node(parent_id);

CREATE TABLE mistake (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profile(id),
  subject_id INTEGER REFERENCES subject(id),
  source_image TEXT,                      -- 相对数据文件夹路径 uploads/...（手动录入可为 NULL）
  processed_image TEXT,
  ocr_text TEXT,
  ocr_latex TEXT,
  ocr_engine TEXT,                        -- glm4v/qwen-vl/manual
  ocr_confidence REAL,
  student_answer TEXT,
  correct_answer TEXT,
  chapter TEXT,
  question_type TEXT,
  difficulty INTEGER DEFAULT 3 CHECK(difficulty BETWEEN 1 AND 5),
  source TEXT,
  status TEXT NOT NULL DEFAULT 'pending_analysis'
         CHECK(status IN ('pending_analysis','analyzing','analyzed','archived')),  -- 去掉 conflict
  version INTEGER NOT NULL DEFAULT 1,     -- 乐观锁（保留，防多端同时编辑）
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_mistake_status ON mistake(profile_id, status, deleted);
CREATE INDEX idx_mistake_subject ON mistake(profile_id, subject_id, created_at DESC);
CREATE VIRTUAL TABLE mistake_fts USING fts5(ocr_text, content='mistake', content_rowid='id');
CREATE TRIGGER mistake_ai AFTER INSERT ON mistake BEGIN
  INSERT INTO mistake_fts(rowid, ocr_text) VALUES (new.id, coalesce(new.ocr_text,'')); END;
CREATE TRIGGER mistake_ad AFTER DELETE ON mistake BEGIN
  INSERT INTO mistake_fts(mistake_fts, rowid, ocr_text) VALUES('delete', old.id, coalesce(old.ocr_text,'')); END;
CREATE TRIGGER mistake_au AFTER UPDATE ON mistake BEGIN
  INSERT INTO mistake_fts(mistake_fts, rowid, ocr_text) VALUES('delete', old.id, coalesce(old.ocr_text,''));
  INSERT INTO mistake_fts(rowid, ocr_text) VALUES (new.id, coalesce(new.ocr_text,'')); END;

CREATE TABLE tag (id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL,
                  name TEXT NOT NULL, color TEXT, UNIQUE(profile_id, name));
CREATE TABLE mistake_tag_rel (
  mistake_id INTEGER NOT NULL REFERENCES mistake(id),
  tag_id INTEGER NOT NULL REFERENCES tag(id),
  PRIMARY KEY(mistake_id, tag_id));

CREATE TABLE attribution (
  id INTEGER PRIMARY KEY,
  mistake_id INTEGER NOT NULL REFERENCES mistake(id),
  origin TEXT NOT NULL CHECK(origin IN ('rule','llm','user')),  -- 桌面版 local/cloud/user 的 Web 语义化
  engine TEXT NOT NULL,                 -- rule/llm/manual
  cause_label TEXT NOT NULL,
  cause_detail TEXT,
  kg_node_id INTEGER REFERENCES kg_node(id),
  confidence REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  superseded_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_attr_mistake ON attribution(mistake_id, is_active);

CREATE TABLE variant_question (
  id INTEGER PRIMARY KEY,
  mistake_id INTEGER NOT NULL REFERENCES mistake(id),
  kg_node_id INTEGER REFERENCES kg_node(id),
  content TEXT NOT NULL,
  content_latex TEXT,
  answer TEXT NOT NULL,
  solution TEXT,
  difficulty INTEGER NOT NULL DEFAULT 3,
  variant_type TEXT NOT NULL DEFAULT 'isomorphic',   -- isomorphic/advanced（无 Key 兜底为 numeric）
  generator_model TEXT,                              -- 模型名或 'rule-engine'
  validate_status TEXT NOT NULL DEFAULT 'pending'
         CHECK(validate_status IN ('pending','passed','failed','manual_review')),
  validate_detail TEXT,                              -- JSON：{rule:pass/fail, llm:pass/fail, symbolic:'skipped', attempts:n}
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_variant_mistake ON variant_question(mistake_id, validate_status);

CREATE TABLE attempt (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('mistake','variant')),
  target_id INTEGER NOT NULL,
  answer TEXT,
  is_correct INTEGER NOT NULL,
  duration_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_attempt_target ON attempt(target_type, target_id);

CREATE TABLE mastery (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  kg_node_id INTEGER NOT NULL REFERENCES kg_node(id),
  score REAL NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  last_assessed_at TEXT,
  UNIQUE(profile_id, kg_node_id)
);
CREATE TABLE mastery_history (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  kg_node_id INTEGER NOT NULL,
  score REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_mastery_hist ON mastery_history(profile_id, kg_node_id, created_at);

CREATE TABLE review_config (
  profile_id INTEGER PRIMARY KEY,
  intervals TEXT NOT NULL DEFAULT '[1,3,7,15,30]'
);
CREATE TABLE review_plan (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('mistake','variant')),
  target_id INTEGER NOT NULL,
  stage INTEGER NOT NULL DEFAULT 0,
  next_due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','skipped','expired')),
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_review_due ON review_plan(profile_id, status, next_due_at);

CREATE TABLE ocr_job (
  id INTEGER PRIMARY KEY,
  mistake_id INTEGER REFERENCES mistake(id),
  engine TEXT NOT NULL,                   -- glm4v/qwen-vl
  status TEXT NOT NULL DEFAULT 'pending',
  result_text TEXT, result_latex TEXT, confidence REAL,
  latency_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE call_log (                   -- 成本计量 + 脱敏日志（Key/内容不落盘）
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL, model TEXT NOT NULL,
  task_type TEXT NOT NULL,                -- ocr_vision/attribution/variant_gen/variant_check/ask
  tokens_in INTEGER DEFAULT 0, tokens_out INTEGER DEFAULT 0,
  cost_cny REAL DEFAULT 0,
  latency_ms INTEGER, status TEXT NOT NULL,   -- ok/timeout/error/circuit_open/fallback
  error_code TEXT, request_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_calllog_time ON call_log(created_at);
```

### 3.3 迁移器与数据文件夹设计

**迁移器（`server/db/migrate.js`）**：轻量版本化迁移，复刻桌面版策略——`app_meta.schema_version` 记录当前版本；迁移数组 `[{v:1, sql:schemaV1}, {v:2, ...}]` 按序在事务中执行；失败报 `2002`。

**数据文件夹布局**（`MAIDUO_DATA_DIR`，默认 `./data`）：

```
data/
├── maiduo.sqlite / maiduo.sqlite-wal / maiduo.sqlite-shm
├── config.json                 # 600 权限：providers(含Key明文)/routePolicies/adminPasswordHash/onboarding
├── uploads/<profileId>/<mistakeId>/<uuid>.<ext>   # 错题图片（原图+processed）
├── backups/maiduo-YYYYMMDD.sqlite                  # 滚动 7 份
└── exports/                    # 导出 zip 临时目录（生成后可清理）
```

**初始化规则**：启动时 `ensureDataDir()` → 目录不存在则递归创建 → 打开/创建 DB → 跑迁移 → 检查 `onboarding_done`；无则进入「待向导」状态（仅 `/api/onboarding/*`、`/api/health` 可用，其余返回错误码 `1005 onboarding_required`）。数据文件夹路径在向导中可改：服务端关闭旧连接 → 校验/创建新目录 → 初始化 schema → 更新 `config.json.dataDir`（并写入 env 等价的持久配置）→ 重新打开。**备份**（W-F10）：每次写请求结束懒检查 `app_meta.last_backup_date != today(UTC)` 则复制 DB 到 backups 并滚动删除至 7 份。

---

## 4. REST / SSE API 契约

> 统一约定（详见 §9）：响应 `{code:0, data}` 或 `{code, message, detail?}`；DTO 全 camelCase；错误码沿用 1xxx-6xxx；SSE 用 POST + `Accept: text/event-stream`，前端 `fetch` + ReadableStream 解析（EventSource 仅 GET 不满足 body 需求）。

### 4.1 端点清单（对照桌面版 Tauri Command 的 Web 子集）

| 桌面版 Command | Method + Path | 请求 → 响应（data） | 说明 / 权限 |
|---|---|---|---|
| —（新增） | `GET /api/health` | → `{ok, version, onboardingDone}` | 探活 + 向导状态 |
| —（新增） | `GET /api/onboarding/status` | → `{needsOnboarding, dataDir, step}` | |
| —（新增） | `POST /api/onboarding/init-data-dir` | `{path}` → `{dataDir, created}` | 校验/创建/初始化 schema |
| —（新增） | `POST /api/onboarding/complete` | `{profileName, avatar?, llm?:{preset,baseUrl,model,apiKey}, adminPassword?}` → `{profile}` | 创建首个 profile + 可选 Key + 可选口令，置 `onboarding_done` |
| —（新增，W-F15） | `GET /api/auth/status` | → `{enabled, unlocked}` | 口令是否启用/当前是否已解锁 |
| —（新增，W-F15） | `POST /api/auth/unlock` | `{password}` → `{token, expiresAt}`；错误 `1004`/HTTP 403 | 内存 token，12h |
| —（新增，W-F15） | `PUT /api/auth/password` | `{oldPassword?, newPassword}` → `{}` | 🔒admin；未启用时 oldPassword 免填 |
| profile_*（F-22→W-F11） | `GET /api/profiles` | → `[Profile]` | |
| | `POST /api/profiles` | `{name, avatar?}` → `Profile` | |
| | `PATCH /api/profiles/:id` | `{name?, avatar?}` → `Profile` | 重命名 |
| mistake_create_from_image（W-F01） | `POST /api/mistakes` | multipart：`image`(≤10MB)、`processedImage?`、`subjectId?`、`profileId` → `Mistake` | 落盘 uploads，status=pending_analysis |
| —（手动录入，W-F02） | `POST /api/mistakes/text` | `{profileId, subjectId?, ocrText, ocrLatex?, studentAnswer?, correctAnswer?, chapter?, questionType?, source?}` → `Mistake` | ocr_engine='manual' |
| mistake_list（W-F04） | `GET /api/mistakes` | query：`profileId, subjectId?, status?, tagIds?, q?(FTS), page, pageSize, sort` → `{items:[MistakeSummary], total, page}` | 覆盖索引 + FTS |
| mistake_get | `GET /api/mistakes/:id` | → `MistakeDetail`（含 activeAttribution、variants、tags、复习记录） | |
| mistake_update | `PATCH /api/mistakes/:id` | 部分字段 + `version`（乐观锁） → `Mistake`；冲突 `2004` | |
| mistake_delete | `DELETE /api/mistakes/:id` | → `{}` | 软删 deleted=1 |
| tag_* | `GET /api/tags?profileId=` / `POST /api/tags` / `PUT /api/mistakes/:id/tags` | | |
| ocr_run（W-F03） | `POST /api/ocr/run` | `{mistakeId, preset?}` → `{text, latex, confidence, engine, latencyMs}`；无 Key → `4003 no_vision_key`（前端引导手动录入） | 视觉调用 P95 ≤10s |
| attribution_run（W-F05） | `POST /api/attribution/run` | `{mistakeId, mode:'auto'|'rule'|'llm'}` → `Attribution`（含 kgPath 三级路径） | 规则先行→LLM；LLM 失败自动降级规则并 `degraded:true` |
| attribution_confirm | `POST /api/attribution/:id/confirm` | `{editedCauseLabel?, editedKgNodeId?}` → `{}` | 认可/修改（origin=user） |
| kg_tree / kg_search（W-F06） | `GET /api/kg/tree?subjectId=` / `GET /api/kg/search?subjectId=&q=` | → `KgTree` / `[KgNode]` | |
| variant_generate（W-F07/08） | `POST /api/variants/generate` **SSE** | `{mistakeId, count:2}` → 流：`chunk`(题干增量) / `variant`(完整一道含校验态) / `done` / `error` | 同构+递进各 1；两闸校验；无 Key 走数值扰动（同步一次性返回，协议同） |
| variant_submit_attempt（W-F14） | `POST /api/variants/:id/attempts` | `{answer, durationMs?, profileId}` → `{isCorrect, feedback, masteryDelta, reviewPlan?}` | 判分 + EMA + 排程入队 |
| —（错题重做） | `POST /api/mistakes/:id/attempts` | 同上 | |
| review_today（W-F13，D-4） | `GET /api/review/today?profileId=` | → `{items:[ReviewItem], dueCount}` | **打开时懒计算** `next_due_at <= now` |
| review_complete | `POST /api/review/:planId/complete` | `{isCorrect}` → `{hasNext, nextPlan?, stage}` | 答对推进 / 答错重置 stage 0 |
| review 配置 | `GET/PUT /api/review/config?profileId=` | `{intervals:[1,3,7,15,30]}` | |
| mastery_report（W-F12） | `GET /api/report/mastery?profileId=&range=30d` | → `{heatmap:[{kgNodeId,name,path,score,attempts}], curve:[{date,score|byNode}], causeDist:[{label,count}]}` | |
| settings_get/set（W-F09） | `GET /api/settings` | → `{providers:[掩码], routePolicies, reviewDefaults, storageUsage}` | **Key 一律掩码** `sk-****ab12` |
| | `PUT /api/settings` | 部分更新 → `{}` | 🔒admin（启用口令后） |
| model 连通性测试（W-F09） | `POST /api/settings/llm/test` | `{preset|baseUrl, model, apiKey?}` → `{ok, latencyMs, model?}`；apiKey 缺省=用已存配置 | 不保存，仅测试 |
| —（视觉预设） | `GET /api/settings/presets` | → `[{id:'glm-4v',...},{id:'qwen-vl',...}, 文本预设...]` | 内置模板 |
| cost_stats（P1 预留） | `GET /api/stats/cost?range=` | → `{byProvider, byDay, totalCny}` | 数据已在 call_log |
| backup（W-F10） | `POST /api/backup/run` / `GET /api/backup/list` | → `{file}` / `[{file,size,createdAt}]` | 🔒admin |
| —（数据导出，提升 P0，AC-W9） | `GET /api/export/full` | → zip 流（`data.json` 全表 + `images/` 全部图片 + `manifest.json`） | 🔒admin；前端 a[download] |
| | `GET /api/export/mistakes.csv?profileId=` | → CSV | 🔒admin |
| 导入恢复（P1 预留路由桩） | `POST /api/import/full` | multipart zip → `{imported}` | 🔒admin；首版可 501 |
| ai_chat（问一问 W-F17，P1） | `POST /api/ask/stream` **SSE** | `{profileId, question, myAnswer?}` → 流式分析结果 | 复用 Gateway + 规则引擎；旧 chat-web 链接保留并存 |
| 静态图片 | `GET /api/files/<relpath>` | → 图片字节 | 仅允许 `uploads/` 前缀，防路径穿越 |

**映射说明**：桌面版 `conflict_*`（D-7）、`sync_*`（F-21 ✗）、`route_policy_list/upsert`（降 P1，首版 routePolicies 并入 `/api/settings`）、`log_clear`（并入设置）不再单列。共 **34 个端点**覆盖 P0 全部 W-F01~W-F15。

### 4.2 SSE 协议格式

```
event: chunk          data: {"delta":"已知函数 f(x)=…"}
event: variant        data: {"id":12,"content":"…","answer":"…","variantType":"isomorphic","validateStatus":"passed"}
event: done           data: {"usage":{"in":812,"out":344},"degraded":false,"model":"glm-4-flash"}
event: error          data: {"code":4001,"message":"全链路熔断不可用"}
```
- 前端封装 `fetchSSE(url, body, {onChunk,onEvent,onError})`（ReadableStream + 行缓冲解析）；断线/非 2xx 统一转 `AppError` 弹错，可重试（W-N06）。
- 无 Key 兜底路径同样走 SSE 协议（同步生成后一次性推送 `variant` + `done{degraded:true, model:'rule-engine'}`），前端渲染逻辑零分支。

### 4.3 核心 DTO（TS 镜像，与桌面版 `src/types/index.ts` 同构）

```ts
interface MistakeSummary { id:number; subjectId?:number; subjectName?:string;
  ocrText?:string; chapter?:string; questionType?:string; status:MistakeStatus;
  thumbnailUrl?:string; createdAt:string; }
interface Attribution { id:number; origin:'rule'|'llm'|'user'; causeLabel:string;
  causeDetail?:string; kgNodeId?:number; kgPath?:string[]; confidence:number;
  degraded?:boolean; }
interface VariantQuestion { id:number; mistakeId:number; content:string; contentLatex?:string;
  answer:string; solution?:string; difficulty:number; variantType:'isomorphic'|'advanced'|'numeric';
  validateStatus:'pending'|'passed'|'failed'|'manual_review';
  validateDetail?:{rule:GateResult; llm:GateResult; symbolic:'skipped'; attempts:number}; }
interface ReviewItem { planId:number; targetType:'mistake'|'variant'; targetId:number;
  title:string; stage:number; nextDueAt:string; overdueDays:number; }
```

---

## 5. 引擎移植方案（Rust → JS，逐项对照）

| 引擎 | 桌面版实现 | Web 版移植要点 |
|---|---|---|
| **归因规则引擎** | `attribution/rules.rs`（40 条数学规则，532 行）+ chat-web 9 条（数 5/理 2/化 1/英 1） | 合并为 JS 数据驱动规则表：`{id, subject, patterns:RegExp[], causeLabel, causeDetail, kgCode, confidence, variants?(q)=>[{question,hint,answer}]}`。chat-web 规则的 `variants` 生成器完整保留，供无 Key 变式兜底；桌面版规则提供 `kgCode` 供三级定位。`RuleEngine.evaluate(stem, answer)` 纯函数，命中即返，未命中返通用兜底（chat-web 未命中分支原样移植） |
| **多模态 OCR** | `ocr/cloud_ocr.rs`（SimpleTex 类） | 改为**视觉 LLM 直读**（D-2）：`VisionOcr.recognize(imagePath, preset)` → OpenAI 兼容 `chat/completions`，messages 含 `{type:'image_url', image_url:{url:'data:image/jpeg;base64,…'}}`；内置双预设：**GLM-4V**（`https://open.bigmodel.cn/api/paas/v4`，`glm-4v-flash`/`glm-4v-plus`）与 **Qwen-VL**（`https://dashscope.aliyuncs.com/compatible-mode/v1`，`qwen-vl-max`）；提示词要求忽略手写痕迹、输出严格 JSON `{text, latex, confidence}`，容错解析（去围栏、截取 `{}`，沿用 chat-web 解析器）；写 `ocr_job` 留痕；超时 45s + 重试 1 次 |
| **变式生成** | `variant/mod.rs` + `templates.rs` | 编排不变：模板匹配（按 kgNode+题型）→ LLM 生成（同构巩固 + 递进提升各 1，要求自带答案与解析）→ 两闸校验 → 落库。**无 Key 降级**：规则命中→用规则自带 `variants()`；未命中→`numericVariants()`（chat-web 数值扰动原样移植，`variant_type='numeric'`） |
| **两闸校验管道** | `validate/{rules,symbolic,llm_check}.rs` | 闸1 规则校验（题型完整/答案非空/数值合理/不与原题逐字重复/敏感内容）；闸2 LLM 交叉自校验（用备用模型判「题目可解且答案正确」）；**闸3 symbolic 固定 `skipped`**（D-8，`validate_detail.symbolic='skipped'`）。失败携带原因重试 ≤2 次 → `manual_review` |
| **EMA 掌握度** | `mastery/mod.rs` | 公式原样：`score += 0.3×(target−score)`，先验 0.5，clamp [0,1]；每次作答写 `mastery_history` 快照；返回 delta 供即时反馈 |
| **艾宾浩斯排程** | `review/mod.rs` | 逻辑原样：intervals 默认 `[1,3,7,15,30]`（`review_config` 可配）；`schedule()` 去重 pending；`complete()` 答对 stage+1 / 答错重置 0；**唯一差异：`today()` 即懒计算**（查询时 `next_due_at <= datetime('now')`，无 notify 模块、无定时器，D-4） |
| **AI Gateway** | `ai/{mod,adapter,router,circuit_breaker,meter,keychain,stream}.rs`（441+ 行） | JS 版单模块：`Gateway.chat(taskType, req, {stream})` → 查 routePolicies（config.json，`primary`+`fallbacks` 单级链）→ 熔断器检查（闭/开/半开状态机，连续 3 次失败 Open 30s，半开单探测）→ `OpenAiCompatAdapter`（Node fetch + SSE 行解析，超时 AbortController）→ 失败重试 1 次 → 沿链单级降级 → `Meter` 写 `call_log`（usage 缺失时按 chars/4 估算 token）。Key 从 ConfigStore 内存读取，**永不出现在响应/日志**；前端本机覆盖 Key 经 `X-LLM-Override` 头传入，仅当次请求使用不落盘 |
| **PII 脱敏** | `logging.rs` | `server/utils/pii.js`：手机号/姓名/学校正则打码，应用于日志与 call_log 摘要 |

---

## 6. 首次启动向导（Onboarding Wizard）与数据文件夹初始化

### 6.1 触发与状态机

- 服务端启动：`ensureDataDir(env.MAIDUO_DATA_DIR || './data')` → 打开 DB → 迁移 → 读 `app_meta.onboarding_done`。
- 未完成时：所有 `/api/*`（除 `/api/onboarding/*`、`/api/health`）返回 `{code:1005, message:'请先完成初始化向导'}`；前端 `App.tsx` 启动时拉 `/api/health`，`onboardingDone=false` 则强制渲染向导全屏路由 `/welcome`（守卫：完成后才进主 Shell）。
- 幂等：向导可重复进入（刷新不丢步，`step` 由前端 state 管理，服务端只做最终提交）。

### 6.2 五步流程（对应用户拍板）

```
欢迎 → 数据文件夹 → 创建第一个 profile → （可选）配置 LLM Key → 完成
```

| 步骤 | 界面 | 服务端动作 |
|---|---|---|
| ① 欢迎 | 产品简介 + 「开始使用」 | — |
| ② 数据文件夹 | 展示当前默认路径（`./data` 的绝对路径回显）；可自定义输入；「检测并继续」 | `POST /api/onboarding/init-data-dir {path}`：不存在→递归创建；已存在且有 DB→复用并跑迁移；返回 `{dataDir, created, existingProfiles?}`（复用时跳到 ⑤） |
| ③ 创建 profile | 昵称 + 头像 emoji（如「麦兜 🐷」） | 随 ⑤ 一次性提交 |
| ④ 可选 LLM Key | 预设下拉（文本：DeepSeek/GLM/Kimi/自定义；视觉：GLM-4V/Qwen-VL）+ baseUrl/model/apiKey + 「测试连通性」按钮（`POST /api/settings/llm/test`）；可跳过 | 跳过则全程规则引擎兜底（AC-W2） |
| ⑤ 完成 | 摘要确认 → 「进入麦兜错题本」 | `POST /api/onboarding/complete`：事务写入 profile + config.json（providers/routePolicies 默认值）+ `onboarding_done=1` + 可选口令；响应后前端进 `/` |

### 6.3 管理口令（W-F15，D-5 拍板：不强制）

- 向导 ④ 之后附加可跳过项；**首次进入设置页**若无口令则顶部显示引导横幅「设置管理口令，防止误改配置（可跳过）」。
- 启用后：写操作（`PUT /api/settings`、`PUT /api/auth/password`、备份/导出）要求 `X-Admin-Token`；未带/错误 → HTTP 403 + `{code:1004}`（AC-W6）。
- token = 内存 Map `token→expiresAt`（12h，重启失效需重新解锁）；口令存 `config.json.adminPassword = scrypt$N$salt$hash`。

---

## 7. 前端设计

### 7.1 文件结构

```
maiduo-web/
├── package.json / vite.config.ts / tsconfig.json / tsconfig.node.json
├── tailwind.config.js / postcss.config.js / index.html
├── server/                          # Express 服务端（ESM JS）
│   ├── index.js                     # 入口：PORT/0.0.0.0、中间件、路由挂载、dist 静态托管、SPA fallback、/api/files
│   ├── errors.js                    # AppError + 错误码 1xxx-6xxx + 错误中间件
│   ├── sse.js                       # SSE 写出助手（event/data 行格式）
│   ├── config.js                    # ConfigStore：config.json 读写、600 权限、Key 掩码、scrypt 口令
│   ├── auth.js                      # requireAdmin 中间件 + token Map
│   ├── onboarding.js                # 向导状态 + init-data-dir + complete
│   ├── backup.js                    # 写触发懒备份，滚动 7 份
│   ├── exporter.js                  # 全量 zip 导出 / CSV / 导入桩
│   ├── db/
│   │   ├── index.js                 # better-sqlite3 连接、WAL、PRAGMA、reopen(dataDir)
│   │   ├── migrate.js               # 版本化迁移器
│   │   ├── schema.sql               # §3.2 DDL v1
│   │   └── dao/                     # mistake/attribution/variant/kg/mastery/review/profile/tag/ocrJob/callLog（10 个 DAO）
│   ├── engines/
│   │   ├── rules/                   # index.js(合并+evaluate) + math.js(桌面40条+chat-web5条) + physics.js + chemistry.js + english.js + fallback.js(numericVariants/通用兜底)
│   │   ├── attribution.js           # 规则→LLM→降级（移植 attribution/mod.rs）
│   │   ├── visionOcr.js             # GLM-4V/Qwen-VL 视觉调用 + JSON 容错解析
│   │   ├── variant.js               # 变式编排 + 无 Key 数值扰动
│   │   ├── validate.js              # 两闸校验管道（symbolic=skipped）
│   │   ├── mastery.js               # EMA
│   │   ├── review.js                # 艾宾浩斯 + 懒计算到期
│   │   └── prompts.js               # OCR/归因/生成/自校验提示词模板
│   ├── ai/
│   │   ├── gateway.js               # 路由/重试/单级降级/熔断调度
│   │   ├── openaiCompat.js          # OpenAI 兼容适配（chat_once/chat_stream，SSE 行解析）
│   │   ├── presets.js               # 视觉双预设 + 文本预设模板
│   │   ├── breaker.js               # 熔断状态机
│   │   └── meter.js                 # token 估算 + call_log 计量
│   ├── routes/                      # mistakes/ocr/attribution/variants/review/report/kg/profiles/settings/auth/onboarding/export/ask（13 个路由文件）
│   └── utils/pii.js                 # PII 脱敏
├── resources/kg_seed/math_sujiao.json   # 苏教版数学三级图谱种子（复用桌面版）
├── src/                             # React SPA
│   ├── main.tsx / App.tsx           # App：onboarding 守卫 + 8 页路由
│   ├── theme.ts / styles/index.css  # 复用桌面版
│   ├── types/index.ts               # 复用（去 conflict/sync 类型，改 REST 语义）
│   ├── api/                         # client.ts(fetch+错误unwrap+fetchSSE) + mistake/ocr/attribution/variant/review/report/kg/profile/settings/onboarding/ask（12 文件，替代桌面版 invoke 封装）
│   ├── stores/                      # appStore(profile 切换/onboarding 态/管理解锁态) + mistakeStore + trainStore + reportStore + settingsStore
│   ├── pages/                       # 8 页 + 向导
│   │   ├── HomePage.tsx             # 今日面板：到期复习卡片+角标、待分析队列、薄弱预警
│   │   ├── NewMistakePage.tsx       # 录入：上传/拍照 Tab + 手动文字 Tab（Capture+Import 合并）
│   │   ├── MistakeListPage.tsx      # 复用（多维筛选 + FTS + 标签）
│   │   ├── MistakeDetailPage.tsx    # 复用（原图/OCR/归因/变式/复习记录）
│   │   ├── TrainPage.tsx            # 复用（变式作答 + SSE 流式 + 即时反馈）
│   │   ├── ReportPage.tsx           # 复用（热力图/掌握度曲线/错因分布）
│   │   ├── AskPage.tsx              # 问一问（P1，chat-web 迁移，SSE 对话）
│   │   ├── SettingsPage.tsx         # 模型 Key（掩码）+ 预设 + 连通性测试 + 复习间隔 + profile 管理 + 管理口令 + 备份/导出 + 存储用量
│   │   └── OnboardingWizard.tsx     # §6 五步向导
│   ├── components/                  # 复用：LatexText / OcrResultEditor / ImageCropper / StreamMarkdown / KgHeatmap / MasteryChart / TagPicker
│   │                                # 新增：ProfileSwitcher(顶栏) / DueReviewCard / AdminUnlockDialog / VisionPresetForm / StorageUsageBar
│   ├── workers/cv.worker.ts         # 复用（OpenCV.js）
│   └── utils/                       # format.ts / download.ts（pii.ts 前端不再需要，脱敏全在服务端）
└── docs/                            # 本架构文档引用
```

### 7.2 桌面版资产复用清单

| 处理 | 文件 |
|---|---|
| **直接复用**（仅 api 层换实现） | `LatexText` `OcrResultEditor` `ImageCropper` `StreamMarkdown` `KgHeatmap` `MasteryChart` `TagPicker` `cv.worker.ts` `theme.ts` `MistakeListPage` `MistakeDetailPage` `TrainPage` `ReportPage`（页面主体） |
| **改造** | `api/client.ts`（invoke→fetch/SSE）、全部 store（profileId 为全局切换态，所有请求带 `profileId`）、`App.tsx`（11 路由→8+向导）、`types/index.ts`（去 conflict/sync） |
| **合并重写** | `CapturePage`+`ImportPage` → `NewMistakePage`；`ModelSettingsPage`+`SystemSettingsPage` → `SettingsPage`；`ChatPage` → `AskPage`（P1） |
| **新增** | `OnboardingWizard` `ProfileSwitcher` `DueReviewCard` `AdminUnlockDialog` `VisionPresetForm` `StorageUsageBar` |
| **删除** | `ConflictMergePage` `ConflictDiff` `PaperPage`（P1 骨架也不建，错题本多选打印次版再加）`ReviewCalendar`（P1）`ModelRouteForm`（P1）`utils/pii.ts` |

### 7.3 移动端响应式断点策略（W-N03，AC-W7）

- 断点用 MUI 默认：`<600`(手机) / `600-900`(平板竖屏，iPad 768px 落此档) / `≥900`(桌面)。
- **导航**：`<900` 底部 BottomNavigation（今日/录入/错题本/训练/我的）；`≥900` 左侧 Drawer。报告页入口放「我的」。
- **移动优先三流程**（录入/作答/复习）：单列布局、全宽卡片、触控目标 ≥44px（MUI 默认满足）、图片上传用 `<input type="file" accept="image/*" capture="environment">`；圈选组件支持触摸事件。
- **报告页桌面优先**：图表容器 `min-width:640px` + 容器横向滚动（`overflow-x:auto`），不做图表降级。
- 首屏 ≤2s：路由级 `React.lazy` 分包（opencv/echarts/katex 动态 import），入口 chunk 只含框架 + HomePage。

---

## 8. 任务列表（按依赖排序，5 批）

> 每批内部按文件顺序实现。契约（§4）与 DDL（§3）已冻结于本文档，T04/T05 可参照契约并行推进（前端 api 层先按契约 mock）。

| Task ID | 任务名 | 源文件（创建/修改） | 依赖 | 优先级 |
|---|---|---|---|---|
| **T01** | 项目骨架与基础设施 | `package.json`、`vite.config.ts`（含 `/api` proxy）、`tsconfig.json`、`tsconfig.node.json`、`tailwind.config.js`、`postcss.config.js`、`index.html`、`server/index.js`、`server/errors.js`、`server/sse.js`、`server/utils/pii.js`、`src/main.tsx`、`src/App.tsx`（守卫+路由骨架）、`src/theme.ts`、`src/styles/index.css` | — | P0 |
| **T02** | 数据层与配置/运维 | `server/config.js`、`server/auth.js`、`server/backup.js`、`server/exporter.js`、`server/db/index.js`、`server/db/migrate.js`、`server/db/schema.sql`、`server/db/dao/`（10 个 DAO）、`resources/kg_seed/math_sujiao.json`、kg 种子导入（dao/kg.js 内） | T01 | P0 |
| **T03** | 引擎层 + AI Gateway | `server/engines/rules/`（6 文件，桌面 40 条 + chat-web 9 条合并）、`server/engines/attribution.js`、`visionOcr.js`、`variant.js`、`validate.js`、`mastery.js`、`review.js`、`prompts.js`、`server/ai/gateway.js`、`openaiCompat.js`、`presets.js`、`breaker.js`、`meter.js` | T02 | P0 |
| **T04** | REST/SSE API 路由 | `server/routes/`（mistakes/ocr/attribution/variants/review/report/kg/profiles/settings/auth/onboarding/export/ask 共 13 文件）、`server/onboarding.js`、路由挂载进 `server/index.js`；接口自测脚本（curl/vitest supertest） | T02、T03 | P0 |
| **T05** | 前端全部页面 + 向导 + 联调收尾 | `src/types/index.ts`、`src/api/`（12 文件）、`src/stores/`（5 文件）、`src/pages/`（9 个：8 页+向导）、`src/components/`（复用 7 + 新增 6）、`src/workers/cv.worker.ts`、`src/utils/`；联调：AC-W1~W-10 验收（闭环/无 Key 兜底/OCR/复习懒计算/多档隔离/掩码+403/移动端/性能/备份导出/降级） | T04（可按 §4 契约提前并行） | P0 |

### 任务依赖图

```mermaid
graph TD
    T01["T01 项目骨架与基础设施"] --> T02["T02 数据层与配置/运维"]
    T02 --> T03["T03 引擎层 + AI Gateway"]
    T02 --> T04["T04 REST/SSE API 路由"]
    T03 --> T04
    T04 --> T05["T05 前端页面 + 向导 + 联调收尾"]
```

---

## 9. 共享约定（跨端/跨文件）

1. **错误码**：沿用桌面版段位——`1xxx` 通用/参数（`1001` 参数非法、`1002` 不存在、`1003` 内部错误、`1004` 管理口令未授权[HTTP 403]、`1005` 待完成初始化向导[HTTP 428]）、`2xxx` 数据库（`2001` DB 错误、`2002` 迁移失败、`2003` 备份/恢复失败、`2004` 乐观锁冲突[HTTP 409]）、`3xxx` OCR、`4xxx` AI 接入层（`4001` 全链路熔断不可用、`4002` 预算超限、`4003` 未配置视觉 Key、`4004` 模型超时已降级）、`5xxx` 归因/校验、`6xxx` 同步（Web 版保留不用）。响应体 `{code, message, detail?}`；成功 `{code:0, data}`。
2. **DTO 命名**：DB snake_case ↔ API/TS camelCase，DAO 层统一转换函数（不依赖 ORM）。时间一律 ISO 8601 UTC 字符串，前端 dayjs 转本地。
3. **Key 掩码规则**：任何 API 响应/日志中的 API Key 只显示掩码——保留前 3 + 后 4 字符，中间 `****`（如 `sk-****ab12`）；长度 <8 时全掩码。写接口收到空字符串 = 不修改原 Key；收到 `__CLEAR__` = 删除。`config.json` 是唯一明文落盘点（600 权限），严禁打进备份外的任何响应/日志/导出包（导出 zip 中 config 以掩码形式导出）。
4. **SSE 协议**：见 §4.2；事件集固定为 `chunk / variant / done / error`（ask 端点用 `chunk / result / done / error`）；`done` 必带 `usage` 与 `degraded` 标记；服务端断线前必发 `error` 事件。
5. **profile 隔离**：除 `/api/profiles`、onboarding、auth、export 外，所有业务查询**必须**带 `profileId` 且 DAO 层强制过滤（AC-W5：列表/报告/复习/FTS 全隔离）；前端切换 profile = appStore 换 `currentProfileId` 并使各 store 缓存失效。
6. **图片访问**：仅 `/api/files/uploads/...` 前缀白名单，拒绝 `..` 路径穿越；响应禁缓存头私有（`Cache-Control: private`）；不做外链。
7. **隐私红线**：所有外发 AI 请求必须经 `server/ai/gateway.js` 单出口；`call_log` 只存 `request_hash` + 脱敏摘要；日志经 `pii.js` 打码。
8. **降级标记**：凡走规则引擎兜底（无 Key / 熔断 / 超时）的响应与 SSE `done` 事件必带 `degraded:true`，前端渲染「本地规则引擎」徽章（沿用 chat-web 交互语义，AC-W10）。
9. **并发**：better-sqlite3 同步单连接天然单写；Express 异步路由中禁止跨 await 持有「读-改-写」状态，多步写入用 `db.transaction()`（W-N01）。
10. **可测试性**：DAO/引擎接收 `db` 实例注入；vitest 单测用临时目录数据文件夹；Gateway 可注入 mock adapter；复刻桌面版关键单测（排程推进/重置、EMA 数值、FTS 同步、乐观锁）。

---

## 10. 待明确事项（假设已注明）

| # | 事项 | 当前假设/处置 |
|---|---|---|
| UW-1 | 沙箱 `data/` 持久性 | 假设**可能易失**：每日 7 份滚动备份仅防误操作，不防重建；数据导出 zip 已升 P0（AC-W9），设置页提供显著「一键导出」入口；上线前需实测重建后文件是否保留 |
| UW-2 | 视觉模型图片上传带宽 | base64 内联请求体（GLM-4V/Qwen-VL OpenAI 兼容模式均支持）；上传前前端压缩至长边 ≤1600px、JPEG q0.85（控制在 ~1MB），保证 OCR P95 ≤10s |
| UW-3 | 规则库目标 50-100 条（QW-6） | 首版移植桌面 40 条 + chat-web 9 条 = 49 条起步，其余由 PM/教研在 `rules/math.js` 追加（数据驱动，加条目即生效） |
| UW-4 | 旧 chat-web 链接 | 并存，互不干扰（用户拍板）；新系统 `/ask` 上线（P1）后可在旧链接页加引导横幅，不做 302 强制 |
| UW-5 | 存储用量上限（QW-5） | `GET /api/settings` 返回 `storageUsage{dbBytes, uploadsBytes, backupsBytes}`，超 500MB 设置页警告；暂不强制清理 |
| UW-6 | 多 profile 同时作答的掌握度竞态 | 家庭场景 2-3 人且按 profile 隔离，EMA 单条 UPSERT 由 SQLite 单写串行化保证；不做应用层锁 |
| UW-7 | Express 托管 SPA 的 history fallback | `app.get('*')` 兜底返回 `dist/index.html`（排除 `/api` 前缀）；部署时注意 vite `base:'/'` |
| UW-8 | 管理口令 token 重启失效 | 有意为之（内存 token）：服务重启后写操作需重新解锁，安全优先 |

## 附录 A：服务端类图（数据模型与服务关系）

> 独立文件：`docs/ARCHITECTURE-WEB-class.mermaid`

```mermaid
classDiagram
    class ConfigStore {
        +string dataDir
        +load()
        +save()
        +getProviders() Provider[]
        +getMasked() Object
        +verifyAdminPassword(pw) bool
    }
    class Db {
        +open(dataDir)
        +reopen(dataDir)
        +migrate()
        +transaction(fn)
    }
    class MistakeDao {
        +create(dto) Mistake
        +list(query) Page
        +get(id) MistakeDetail
        +update(id, dto, version)
        +searchFts(profileId, q) number[]
    }
    class AttributionDao {
        +insert(NewAttribution) Attribution
        +activeForMistake(mistakeId) Attribution
        +supersede(oldId, newId)
    }
    class VariantDao
    class ReviewDao {
        +intervals(profileId) number[]
        +upsertPlan(profileId, type, id, stage, due) number
        +dueToday(profileId) ReviewPlan[]
        +markDone(planId)
    }
    class MasteryDao {
        +get(profileId, kgNodeId) Mastery
        +upsertScore(profileId, kgNodeId, score, correct)
        +recordHistory(profileId, kgNodeId, score)
    }
    class KgDao {
        +tree(subjectId) KgTree
        +getByCode(subjectId, code) KgNode
    }
    class RuleEngine {
        +evaluate(stem, answer) RuleHit
        +variantsFor(ruleId, question) VariantDraft[]
        +numericVariants(question, count) VariantDraft[]
    }
    class AttributionEngine {
        +analyze(mistakeId, mode) Attribution
        -analyzeRule(mistake) Attribution
        -analyzeLlm(mistake) Attribution
    }
    class VisionOcr {
        +recognize(imagePath, preset) OcrResult
        -parseJsonLoose(text) Object
    }
    class VariantGenerator {
        +generate(mistakeId, count, emit) 
        -generateLlm(mistake, emit)
        -generateFallback(mistake, emit)
    }
    class ValidatePipeline {
        +validate(draft) ValidateReport
        -gateRule(draft) GateResult
        -gateLlm(draft) GateResult
    }
    class MasteryService {
        +updateAfterAttempt(profileId, kgNodeId, isCorrect) number
    }
    class ReviewScheduler {
        +schedule(profileId, targetType, targetId) number
        +complete(planId, isCorrect) ReviewOutcome
        +today(profileId) ReviewItem[]
    }
    class Gateway {
        +chat(taskType, req, sink) ChatResponse
        +chatVision(taskType, req) ChatResponse
        -route(taskType) Chain
        -breakerMap Map
        -meter Meter
    }
    class OpenAiCompatAdapter {
        +chatOnce(req) ChatResponse
        +chatStream(req, sink)
        +estimateTokens(text) number
    }
    class CircuitBreaker {
        +state CircuitState
        +allow() bool
        +onSuccess()
        +onFailure()
    }
    class Meter {
        +record(entry) 
    }
    class BackupService {
        +maybeRunDaily()
        +runNow() string
        +list() BackupInfo[]
    }
    class Exporter {
        +fullZip(res)
        +mistakesCsv(profileId) string
    }
    class OnboardingService {
        +status() Object
        +initDataDir(path) Object
        +complete(dto) Profile
    }

    AttributionEngine --> RuleEngine
    AttributionEngine --> Gateway
    VariantGenerator --> Gateway
    VariantGenerator --> ValidatePipeline
    VariantGenerator --> RuleEngine
    ValidatePipeline --> Gateway
    VisionOcr --> Gateway
    Gateway --> OpenAiCompatAdapter
    Gateway --> CircuitBreaker
    Gateway --> Meter
    Gateway --> ConfigStore
    AttributionEngine --> AttributionDao
    AttributionEngine --> MistakeDao
    AttributionEngine --> KgDao
    VariantGenerator --> VariantDao
    ReviewScheduler --> ReviewDao
    ReviewScheduler --> MasteryService
    MasteryService --> MasteryDao
    MistakeDao --> Db
    AttributionDao --> Db
    VariantDao --> Db
    ReviewDao --> Db
    MasteryDao --> Db
    KgDao --> Db
    BackupService --> Db
    OnboardingService --> Db
    OnboardingService --> ConfigStore
```

## 附录 B：核心流程时序图

> 独立文件：`docs/ARCHITECTURE-WEB-sequence.mermaid`

### B.1 首次启动向导 → 数据文件夹初始化

```mermaid
sequenceDiagram
    participant U as 用户(首次访问)
    participant FE as 前端 App/OnboardingWizard
    participant API as Express 路由
    participant OB as OnboardingService
    participant DB as Db+migrate
    participant CFG as ConfigStore

    U->>FE: 打开分享链接
    FE->>API: GET /api/health
    API-->>FE: {onboardingDone:false}
    FE->>FE: 强制进入 /welcome 五步向导
    FE->>API: POST /api/onboarding/init-data-dir {path}
    API->>OB: initDataDir(path)
    OB->>DB: 目录不存在则创建；open+migrate(schema v1)
    OB->>CFG: 写入 dataDir（600 权限）
    OB-->>FE: {dataDir, created}
    FE->>FE: ③ 填写首个 profile ④ 可选 LLM Key(可测试连通性/可跳过)
    FE->>API: POST /api/onboarding/complete {profileName, llm?, adminPassword?}
    API->>OB: complete(dto)
    OB->>DB: 事务 INSERT profile + 导入 kg 种子
    OB->>CFG: 写 providers/routePolicies/scrypt口令 + onboarding_done
    OB-->>FE: {profile}
    FE->>FE: 进入今日面板 /
```

### B.2 录入 → 视觉 OCR → 归因（含无 Key 降级）

```mermaid
sequenceDiagram
    participant FE as 前端 NewMistakePage
    participant CV as OpenCV.js Worker
    participant API as routes/mistakes+ocr+attribution
    participant OCR as VisionOcr
    participant GW as Gateway
    participant V as GLM-4V/Qwen-VL
    participant AT as AttributionEngine
    participant RE as RuleEngine
    participant DB as SQLite

    FE->>CV: 拍照/相册图 → 边缘检测+校正+圈选
    CV-->>FE: 处理后图片
    FE->>API: POST /api/mistakes (multipart, ≤10MB)
    API->>DB: 落盘 uploads/ + INSERT mistake(pending_analysis)
    API-->>FE: Mistake{id}
    FE->>API: POST /api/ocr/run {mistakeId}
    alt 已配置视觉 Key
        API->>OCR: recognize(image, preset)
        OCR->>GW: chatVision(task=ocr_vision)
        GW->>V: OpenAI 兼容多模态请求(忽略手写痕迹, 输出JSON)
        V-->>GW: {text, latex, confidence}
        GW-->>OCR: 结果 + call_log 计量
        OCR->>DB: UPDATE ocr_text/latex + INSERT ocr_job
    else 无 Key (4003)
        API-->>FE: {code:4003} → 引导切换手动录入 Tab
    end
    FE->>API: POST /api/attribution/run {mistakeId, mode:auto}
    API->>AT: analyze()
    AT->>RE: evaluate(stem, answer) 规则先行
    alt 规则命中且置信足够
        RE-->>AT: RuleHit(causeLabel, kgCode)
    else 未命中且有文本 Key
        AT->>GW: LLM 深判(脱敏题干) → 失败自动降级规则兜底
        GW-->>AT: 归因 JSON / degraded
    end
    AT->>DB: INSERT attribution(origin=rule/llm) + 三级节点定位 + status=analyzed
    API-->>FE: Attribution(含 kgPath, degraded 标记)
```

### B.3 变式生成（SSE 流式）→ 作答 → 掌握度/排程闭环

```mermaid
sequenceDiagram
    participant FE as 前端 TrainPage(fetchSSE)
    participant API as routes/variants
    participant VG as VariantGenerator
    participant GW as Gateway
    participant VP as ValidatePipeline
    participant MS as MasteryService
    participant RS as ReviewScheduler
    participant DB as SQLite

    FE->>API: POST /api/variants/generate {mistakeId, count:2} (SSE)
    API->>VG: generate(mistakeId, 2, emit)
    alt 有文本 Key
        VG->>GW: LLM 生成(同构+递进, 含答案解析)
        GW-->>VG: 流式草稿 → emit chunk 事件
        loop 每道草稿(重试≤2)
            VG->>VP: validate(draft) 闸1规则 + 闸2 LLM自校验(symbolic=skipped)
            alt 通过
                VP->>DB: INSERT variant(passed)
            else 仍失败
                VP->>DB: INSERT variant(manual_review)
            end
            VG-->>FE: event: variant
        end
    else 无 Key
        VG->>VG: 规则自带 variants() / numericVariants() 数值扰动
        VG->>DB: INSERT variant(variant_type=numeric)
        VG-->>FE: event: variant (degraded)
    end
    VG-->>FE: event: done {usage, degraded}
    FE->>API: POST /api/variants/:id/attempts {answer}
    API->>DB: INSERT attempt + 判分
    API->>MS: updateAfterAttempt(EMA α=0.3, 先验0.5) → mastery_history 快照
    API->>RS: schedule(1/3/7/15/30)
    API-->>FE: {isCorrect, feedback, masteryDelta}
```

### B.4 打开时懒计算到期复习（D-4，无定时器）

```mermaid
sequenceDiagram
    participant FE as 前端 HomePage
    participant API as routes/review
    participant RS as ReviewScheduler
    participant DB as SQLite

    FE->>API: GET /api/review/today?profileId=
    API->>RS: today(profileId)
    RS->>DB: SELECT … WHERE status='pending' AND next_due_at <= datetime('now')
    DB-->>RS: 到期计划(含逾期天数)
    RS-->>FE: {items, dueCount} → 顶部卡片 + 角标
    FE->>API: POST /api/review/:planId/complete {isCorrect}
    API->>RS: complete()
    alt 答对
        RS->>DB: markDone + 排下一段(stage+1, due=now+intervals[stage+1])
    else 答错
        RS->>DB: markDone + 重置 stage=0(due=明天)
    end
    RS-->>FE: {hasNext, nextPlan, stage}
```

---

*本文档与 `docs/PRD-WEB.md`、`docs/ARCHITECTURE.md` 配套使用；实现冲突以 PRD-WEB 决策 D-1~D-9 与用户拍板项（GLM-4V+Qwen-VL 双预设 / 口令不强制引导式 / chat-web 并存 / 数据文件夹 + 首启向导）为准。*
