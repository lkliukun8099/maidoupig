# QA 独立测试报告 —— maidoupig Web 在线版

| 项目 | 内容 |
|---|---|
| 报告版本 | v2.0（Round 1 + Round 2 回归，终版） |
| QA | Edward（严过关） |
| 被测目录 | `web/`（Node 22.23.4 + Express 4 + better-sqlite3 + React） |
| 测试方式 | **真实启动实测**（PORT=3456，独立临时数据目录，curl 全闭环）+ 代码级静态审查 + `node --test` |
| 对照基准 | `docs/ARCHITECTURE-WEB.md`（34 端点/错误码/SSE/§9 约定）、`docs/PRD-WEB.md` AC-W1~W-10 |
| 测试日期 | 2026-12-06 |

## 一、总结（Round 2 终版 + B8 单点终验通过）

- **Round 1：实测 58 项，通过 51，源码 Bug 4（B1~B4）+ 观察项 4**
- **Round 2 回归：B1/B2/B3 修复验证通过 ✅；观察项①②③修复验证通过 ✅；B4 修复曾引入 P0 回归 B8（SSE 误用 `req.on("close")`）**
- **B8 单点终验（修复后）：三项场景全部通过 ✅**（详见末节）
- **`node --test` 18/18 ✅；tsc 0 错误 ✅**
- **最终路由判定：Send to NoOne** —— 全部已识别源码问题闭环，无阻断项遗留
- **遗留风险**：🔴 无；🟡 AC-W3（OCR 真实准确率）/AC-W7（移动端实机）/AC-W8 前端两项受环境所限未实测；🟢 变式变量名扰动文案轻微荒诞（质量项）

---

## B8 单点终验记录（2026-12-06 晚，修复后实测）

修复内容：`sse.js` `req.on("close")` → `res.on("close")`（响应 socket 关闭才是真实断连信号）。

| 场景 | 实测结果 | 结论 |
|---|---|---|
| ① 有 Key（无效 Key）SSE 正路径 | `variants/generate` **0.368s 完成**：LLM 401 → call_log 记录 → 降级规则引擎 → 2×variant + done{degraded:true} 正常关闭；`ask/stream` 11×chunk + result + done 完整 | ✅ 不再挂起 |
| ② 断连中止 | LLM 窗口期内（150ms）杀客户端 ×3：服务零错误零崩溃；call_log +3 中 2 条为 `circuit_open`——**熔断短路未发任何网络请求**，顺带实证熔断器（同 provider 3 连败→Open）生效 | ✅ 无空跑 |
| ③ 无 Key 兜底回归 | variants：2×variant + done{degraded:true}；ask：15×chunk + result + done | ✅ 事件流完整 |
| 全量测试 | `node --test` 18/18 | ✅ |

**B8 状态：已修复，终验通过。**

---

## Round 2 回归记录（2026-12-06 晚，修复后代码重启实测）

## Round 2 回归记录（2026-12-06 晚，修复后代码重启实测）

| 项 | 结果 | 证据 |
|---|---|---|
| B1 degraded 标记 | ✅ 修复生效 | 原复现用例（无 Key+规则不命中+auto）→ `degraded:true, origin:rule, conf:0.35` |
| B2 backup/list DTO | ✅ 修复生效 | 返回 `[{file,size,createdAt}]`，无 `path` 绝对路径泄漏；前端 `BackupInfo` 类型（types/index.ts:314）与 SettingsPage 同步对齐 |
| B3 错误消息抹除 | ✅ 修复生效 | 探针 Key `sk-PROBEKEY9999zzzz` 注入后 llm/test 401，错误消息全文 grep 无探针明文（`****zzzz`） |
| 观察① 指数扰动 | ✅ 修复生效 | 变式输出 `x^2-4x+7=1` / `x^2-3x+8=2`，指数保持 2 次不再被扰动 |
| 观察② 非法 profileId | ✅ 修复生效 | `"1; DROP TABLE..."` → 1001/400「缺少合法的 profileId」 |
| 观察③ 无 dist 引导页 | ✅ 修复生效 | `/` 返回中文引导 HTML（提示 npm run build） |
| node --test | ✅ 18/18 | 新增数值扰动回归测试通过 |
| tsc --noEmit | ✅ 0 错误 | |
| 核心闭环冒烟 | ✅ | 列表/复习/报告/kg 搜索/规则归因/无 Key SSE 兜底全部正常，万级数据完好 |
| **B4 断连清理** | ❌ **修复引入 P0 回归（B8）** | 见下 |

### B8【P0 阻断 → 已修复并终验通过】B4 修复误用 `req.on("close")`，SSE 在配置 Key 后全面挂起

- **位置**：`server/sse.js:49-51`
- **现象**：配置任意文本模型 Key 后，`POST /api/variants/generate` 与 `POST /api/ask/stream` 挂起——SSE 响应头发出后 **0 字节事件流**，响应永不结束（客户端等到超时）；服务端无报错、`call_log` 无任何记录（abort 分支在 meter.record 之前 return）。
- **根因**：Node ≥16 中 `req(IncomingMessage)` 的 `'close'` 事件在**请求体被完整消费后**即触发（`req.complete`），并非「客户端断开连接」。QA 用最小探针实证：Express + express.json() 的 POST，`req.on('close')` 在 body 解析完毕立即触发且此刻 `res.writableEnded=false`、连接完全正常。
  于是每个 SSE POST 的 AbortController 在首个 `await`（LLM fetch）让出事件循环时被 abort → `emit` 变 no-op → Gateway 走 `abortSignal.aborted` 分支抛「客户端已断开」→ sseRoute 静默收尾且不 `res.end()` → 挂起。
  **无 Key 路径幸免的原因**：规则兜底为纯同步执行，全部 emit 在 `'close'` 事件派发前完成（竞态侥幸），不代表逻辑正确。
- **复现**：`PUT /api/settings` 配任意 Key（无效即可）→ `curl -N -X POST /api/variants/generate -d '{"mistakeId":2,"count":2}'` → 收到响应头后 10s+ 零字节。
- **修法**：`req.on("close")` 改为 **`res.on("close")`**（响应 socket 关闭才是真实的连接终止信号），即：
  ```js
  res.on("close", () => { if (!res.writableEnded) controller.abort(); });
  ```
  建议补一个集成测试：起真实 http server，POST SSE 端点后验证事件流正常发出（防 req/res 事件语义回归）。
- **影响面**：AC-W1（有 Key 完整闭环）、AC-W10（LLM 失败降级路径在有 Key 时根本走不到）均被阻断；无 Key 兜底（AC-W2）当前可用但依赖竞态时序。

### Round 2 结论

修复质量整体良好（5/6 项一次通过），但 B4 修复未做「配置 Key 后的 SSE 正路径」验证即交付，暴露测试盲区。B8 修复成本极低（一行），修复后建议仅回归：有 Key SSE 正路径 + 断连中止两个场景。

---

## 二、实测闭环记录（全部亲手执行，非引用工程师结论）

| # | 场景 | 结果 |
|---|---|---|
| 1 | onboarding 未完成时普通 API | ✅ `{code:1005}` + HTTP 428，健康检查/向导/预设/连通性测试正确放行 |
| 2 | 五步向导（init-data-dir 复用检测 + complete 建 profile + 口令） | ✅ `onboarding_done` 状态翻转正确 |
| 3 | init-data-dir 全新深层目录 | ✅ 递归创建、`created:true`、重置向导态；切回原目录 `reused:true` 且 `existingProfiles` 正确回显、数据完好 |
| 4 | 文字建题 → `ocr_engine=manual` | ✅ DTO 全 camelCase |
| 5 | 图片上传建题（multipart） | ✅ 落盘 `uploads/<pid>/<mid>/<uuid>.png`，URL 正确 |
| 6 | 规则归因 5 学科抽样（数学×3/物理/化学/英语 6 用例） | ✅ 全部命中，置信度公式 `min(0.9, base+0.02×score)` 数值复核一致 |
| 7 | kgPath 三级路径 | ✅ `["数与代数","方程与不等式","根与系数的关系（韦达定理）"]`，kgNodeId=36 |
| 8 | 规则库规模 | ✅ 52 条（math 48 / physics 2 / chemistry 1 / english 1），≥架构 49 条起步要求 |
| 9 | SSE 变式（无 Key 兜底） | ✅ `variant`×2 + `done{degraded:true, model:"rule-engine"}`，协议格式与 §4.2 逐字节一致；`validateDetail.symbolic="skipped"`（D-8）✓ |
| 10 | ask/stream SSE | ✅ `chunk/result/done` 事件集正确、每行合法 JSON、done 带 `degraded:true`（曾疑乱码，已用字节级校验排除——系测试终端 GBK 码页假象） |
| 11 | **EMA 数值链** | ✅ 首答错 0.5→0.35（Δ=-0.15）→ 再错 0.245（Δ=-0.105）→ 答对 0.4715（Δ=+0.2265）→ 答对 0.63005（Δ=+0.15855），与 `score+=0.3×(target−score)` 理论值逐位吻合；report heatmap 回读一致 |
| 12 | 艾宾浩斯排程 | ✅ 答对 stage 0→1、due=+3 天（intervals[1]）；答错重置 stage 0、due=明天；`schedule()` 同目标 pending 去重 ✓ |
| 13 | 到期懒计算（AC-W4） | ✅ 构造 `next_due_at=-2天` → `dueCount=1, overdueDays=2, completedToday=2`，无定时器纯查询 |
| 14 | profile 隔离（AC-W5） | ✅ 列表/FTS/复习/报告四路全隔离，A 3 题 B 1 题互不串档 |
| 15 | FTS 中文检索 | ✅ ≥3 字符 MATCH 命中；2 字符回退 LIKE 命中；unicode61 不分词问题由 LIKE 兜底覆盖 |
| 16 | 管理口令（AC-W6） | ✅ 错误口令 1004/403；无 token 写设置 1004/403；改口令后旧口令失效新口令可解锁；token 12h TTL 代码核验（`auth.js:8` 惰性过期清理） |
| 17 | Key 掩码（AC-W6） | ✅ `sk-****abcd`（前 3 后 4）贯穿 GET settings / PUT 回显；`grep` 全响应无明文；**导出 zip 的 `config.masked.json` 同为掩码** ✓ |
| 18 | 备份（AC-W9） | ✅ 连跑 9 次 → 恰 7 份滚动；无 token → 403；写操作懒触发备份 observed |
| 19 | 导出 zip（AC-W9） | ✅ `data.json` 覆盖全部 17 表（含 mistakes/attribution/variant/mastery/review_plan）+ `images/` + `manifest.json` |
| 20 | 路径穿越 | ✅ `../` 与 URL 编码 `..%2F` 双路拦截，1001/400 |
| 21 | SQL 注入 | ✅ 查询串/JSON body 三路注入全部参数化拦截，表完好 |
| 22 | 乐观锁 | ✅ 过期 version → 2004/409；正确 version 链式 +1 |
| 23 | 软删 | ✅ DELETE 后列表排除 |
| 24 | OCR 无 Key | ✅ 4003 + 引导手动录入文案 |
| 25 | 错误码段位 | ✅ 1001→400 / 1002→404 / 1004→403 / 1005→428 / 2004→409 / 4003 语义正确 |
| 26 | 归因 confirm（origin=user） | ✅ supersede 旧归因、新版本激活 |
| 27 | 复习间隔配置 PUT | ✅ `[1,2,4,7,15]` 生效 |
| 28 | tags 建/绑/查 | ✅ |
| 29 | **AC-W8 性能（灌入 1 万条实测）** | ✅ 列表 17ms / 深分页 p500 22ms / FTS 60ms / LIKE 兜底 57ms，全部 ≪300ms |
| 30 | 导入桩 | ✅ HTTP 501（见 Bug-B5 小瑕疵） |
| 31 | 前端 dist 未构建 | ⚠️ `/` 返回 Express 默认 404 `Cannot GET /`（裸提示不美观但不影响 API；见观察项） |
| 32 | `npm run build` | ⚠️ **WDAC 实锤拦截** `@rollup/rollup-win32-x64-msvc.node`（ERR_DLOPEN_FAILED），本机无法构建前端；`tsc --noEmit` 先行通过（0 错误），失败点确为 vite/rollup 原生模块，与工程师所述一致 |

## 三、API 契约核对（§4.1，34 端点）

- **34/34 契约端点全部实现**（逐条比对路由文件与实际挂载，含 `/api/stats/cost` 复用 settings 路由、`/api/backup|export|import` 复用 export 路由）。
- 额外多实现 1 个 `GET /api/variants/train-queue`（契约外，供训练页队列，无冲突）。
- DTO camelCase ✓；SSE 事件集 `chunk/variant/done/error` 与 ask 的 `chunk/result/done/error` ✓；`done` 必带 `usage`+`degraded` ✓。

## 四、源码 Bug（路由 Engineer）

### B1【中】auto 归因 + 规则未命中 + 无 Key 时 `degraded:false`，违反架构 §9-8
- **位置**：`server/engines/attribution.js:59-82`
- **复现**：无 Key 状态下 `POST /api/attribution/run {"mistakeId":<规则不命中的题>, "mode":"auto"}` → 响应 `degraded:false`（走了通用兜底却未标记）。
- **根因**：第 80 行 `else if (mode === "llm" && !hasProvider)` 只覆盖 `llm` 模式；`auto` 模式 `wantLlm=true` 但无 provider 时落入静默 else，`degraded` 保持 false。
- **契约依据**：§9-8「凡走规则引擎兜底（无 Key/熔断/超时）的响应必带 degraded:true」；AC-W10。
- **修法建议**：`wantLlm && !hasProvider` 时统一置 `degraded=true`。

### B2【低】备份列表 DTO 与契约不符且泄漏服务器绝对路径
- **位置**：`server/backup.js:82`
- **契约**：`GET /api/backup/list → [{file, size, createdAt}]`；**实际**：`[{path, name, sizeBytes, createdAt}]`，其中 `path` 为服务器绝对路径（`C:\Users\...\backups\...`），属不必要的信息暴露。
- **修法建议**：改为 `{file: name, size: sizeBytes, createdAt}`，去掉 `path`。

### B3【低】`/api/settings/llm/test` 原样透传上游错误消息（Key 回显泄漏面）
- **位置**：`server/routes/settings.js:90`
- **现象**：`error: String(err?.message).slice(0,200)` 直接回吐上游响应。本次实测 DeepSeek 401 自行掩码（`****abcd`）未造成泄漏，但若某上游在错误体中回显完整 Bearer Key，将穿透到前端。
- **修法建议**：透传前对 `apiKey` 字面值做替换抹除（`err.message.split(apiKey).join("****")` 或统一正则掩码）。

### B4【低】SSE 无客户端断连清理
- **位置**：`server/routes/variants.js:20-30`、`server/routes/ask.js`、`server/sse.js`
- **现象**：全工程无 `req.on("close")` 处理；客户端中途断开时，LLM 生成继续跑完（浪费 token/成本），`res.write` 静默失败。不会崩溃（`sseSend` 有 `writableEnded` 守卫），但长流式任务资源浪费。
- **修法建议**：`req.on("close")` 内置 `aborted` 标记，emit/生成循环检查提前退出，或 AbortController 级联到 gateway fetch。

## 五、观察项（不路由，记录在案）

| # | 项 | 说明 |
|---|---|---|
| O1 | 数值扰动变式数学质量 | 兜底把 `x^2` 扰动为 `x^3/x^4` 却仍称「两根」「韦达定理求 x1+x2」（三次方程两根不适用韦达），且参考答案为占位文案导致自动判分只能依赖「长参考包含学生答案」路径。系 chat-web 原样移植（架构 §5 要求原样），属**题库质量问题而非代码 Bug**，建议 PM/教研后续优化扰动规则（只扰系数不扰次数）。 |
| O2 | 非法类型参数返回 1003 而非 1001 | `POST /api/mistakes/text {"profileId":"1; DROP TABLE..."}` → NOT NULL 约束错误被包成 1003 内部错误（无注入风险，仅段位语义偏差）。建议 DAO 前加数值校验。 |
| O3 | dist 缺失时根路径裸 404 | Express 默认 `Cannot GET /`，建议在无 dist 时返回友好提示页（「前端未构建，请运行 npm run build」）。 |
| O4 | 置信度浮点尾数 | `0.6599999999999999`、`masteryDelta -0.15000000000000002` 落 API，建议输出层 `toFixed(4)`。 |

## 六、AC-W1~W-10 对照表（Round 2 终版）

| AC | 内容 | 验证方式 | 结论 |
|---|---|---|---|
| AC-W1 | 完整闭环 | **实测**：无 Key 全链路一次走通；B8 修复后有 Key 路径（401→降级→规则引擎）终验通过 | ✅ 达标（真实 Key 正向生成路径待生产环境首验） |
| AC-W2 | 无 Key 兜底 | **实测**：手动录入→规则归因→数值扰动变式（R2 复验指数不再被改）→作答全通；OCR 4003 引导手动录入 | ✅ 达标 |
| AC-W3 | OCR 质量 | 无真实视觉 Key，**无法实测** 95% 准确率；链路（4003/预设/请求构造）代码级审查通过 | ⬜ 未验证（需真实 Key 环境） |
| AC-W4 | 复习提醒 | **实测**：构造逾期项即刻出现于到期队列 + 计数 + 完成后推进 | ✅ 达标 |
| AC-W5 | 多档案隔离 | **实测**：2 profile 列表/报告/复习/FTS 全隔离 | ✅ 达标 |
| AC-W6 | 密钥安全 | **实测**：全响应 grep 无明文 Key、导出掩码、写操作 403、R2 探针 Key 穿透测试通过（B3 已修） | ✅ 达标 |
| AC-W7 | 移动端 | 本机无浏览器/设备环境，**未实测**；断点策略代码级存在（MUI 默认） | ⬜ 未验证 |
| AC-W8 | 性能 | **实测**：万级数据列表 17ms/FTS 60ms ≪300ms；首屏/SSE 首块因 dist 无法构建未测 | ✅ 服务端检索达标（前端两项未验证） |
| AC-W9 | 数据安全 | **实测**：滚动 7 份 + 导出 17 表全覆盖 + 图片入包；R2 复验 backup/list 契约 | ✅ 达标 |
| AC-W10 | 降级 | **实测**：B1 修复后 auto+无 Key 正确带 degraded:true；SSE done 带标记；B8 修复后 LLM 401→规则降级全链路实测通过；熔断 3 连败→Open 实测生效 | ✅ 达标 |

## 七、环境记录

- `node --test tests/engines.test.js`：17/17 ✅（独立复跑）
- `npm run build`：WDAC 拦截 rollup `.node` 原生模块，本机不可构建（如实记录，非代码问题）；`tsc --noEmit` 0 错误 ✅
- 测试数据目录：`%TEMP%/qa-data`（含 1 万条性能灌库数据），测试服务 PORT=3456
