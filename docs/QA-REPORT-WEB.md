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

---

# BugFix 章节：拍照三 Bug 修复独立回归（2026-12-20，QA 严过关）

| 项目 | 内容 |
|---|---|
| 被测修复 | ①拍照被杀丢进度→sessionStorage 草稿恢复；②HEIC 卡死→image.ts 检测/转换/超时；③加相册入口→双按钮双 input |
| 测试方式 | 代码审查式验证（重点）+ 新增可执行单测实跑 + 后端真实启动回归 + vite dev 编译验证 |
| 环境 | Node 22.23.4；后端 PORT=3456（`%TEMP%/qa-bugfix-data`）；vite 5173（临时 cacheDir） |
| 最终路由判定 | **Send to NoOne**（无源码级 Bug；观察项 4 条记录在案） |

## BF-一、可执行测试（新增 tests/image.test.js，esbuild 转译被测源码后真实 import）

- 合计 **35/35 通过**：既有 engines 18/18 ✅ + 新增 image.ts **17/17** ✅
- 覆盖：`isHeicFile`（MIME 4 变体/大小写不敏感/空 MIME+扩展名兜底/octet-stream+`.HEIF`/无名称 Blob/`heic-backup.jpg` 误报防护）、`withTimeout`（按时解析/透传原始 Error/非 Error 包装/超时文案/迟到 resolve 忽略）、`blobToDataUrl`（往返一致/空 Blob）、`heicToJpeg` 伪造 HEIC 数据失败路径
- 关键实测：`heicToJpeg` 传入非法 HEIC 内容 **57ms 内快速拒绝**（heic2any 解码失败即抛），不存在静默卡死
- `tsc --noEmit` 0 错误（独立复跑确认工程师声称属实）

## BF-二、代码审查式验证结论

### NewMistakePage.tsx（草稿生命周期逐项推演）

| 检查点 | 结论 |
|---|---|
| 双 input capture 差异 | ✅ 拍照 `capture="environment"`（:291）；相册无 capture（:300-310），iOS 弹图库/拍照选择器 |
| 调起相机/相册前落盘 | ✅ 两按钮 onClick 先 `persistDraft({tab:0})` 再 `.click()`（:321-337） |
| 拍照完成草稿写入 | ✅ `pickFile` HEIC→降采样→`persistDraft({step:"crop", imageDataUrl})`（:177） |
| 恢复后再次拍照草稿覆盖 | ✅ 取消→重拍走同一 `persistDraft` 覆盖旧 dataUrl，无叠加 |
| 取消后残留 | ✅ `handleCancelCrop` 置 `imageDataUrl:null`（:227）；空内容草稿下次挂载经 `hasContent` 检查静默清除（:138-158），无误弹窗 |
| 上传成功后清除 | ✅ `handleConfirm` 成功路径 `clearDraft()` 后 `navigate`（:211-213）；`submitText` 同（:243） |
| 压缩失败路径 | ✅ 内层 try/catch 提示并 return，草稿保留可重试（:199-205） |
| 版本/损坏防护 | ✅ `loadDraft` version!==1 或 JSON 异常一律返回 null（:72-82） |
| 恢复弹窗闸门 | ✅ `restoring` 渲染闸门避免 pick 页闪烁（:259-265） |

### image.ts

| 检查点 | 结论 |
|---|---|
| HEIC 检测空 MIME 兜底 | ✅ MIME 优先、`.heic/.heif` 扩展名兜底，Blob 无名称安全降级（:47-48） |
| heic2any 动态 import | ✅ 避免拖慢首屏；失败/超时均 reject 带文案（:56-69） |
| 超时是否真正生效 | ✅ `withTimeout` 为真 setTimeout 实现且 `clearTimeout` 成对（:17-31），实测超时分支 30ms 触发 |

### download.ts compressImage

| 检查点 | 结论 |
|---|---|
| HEIC 分支 | ✅ 进入 `createImageBitmap` 前先 `heicToJpeg`（:47） |
| 异常不再静默 | ✅ 解码失败/ctx 缺失/编码失败均显式 throw 文案（:53/:62/:66） |
| 超时覆盖 | ✅ 整体 `withTimeout` 15s 包裹（:37-42） |
| 资源释放 | ✅ `bitmap.close()` 在 finally（:71-73） |

## BF-三、实跑回归（后端真实启动，无前端回归）

1. onboarding/complete 建档案 ✅
2. `POST /api/mistakes/text` 文字录入（含 LaTeX 题目+作答+章节+来源）→ `id:1` ✅
3. 详情 `GET /api/mistakes/1` 全字段回读一致 ✅
4. 列表 `GET /api/mistakes/?profileId=1` 含新记录 ✅
5. 参数校验：非法 profileId / 过短文本均 `1001` ✅
6. `POST /api/mistakes/` multipart 图片上传（1x1 PNG + processedImage）→ 双图落盘回写路径 ✅（本次 BugFix 相关服务端链路无回归）
7. `POST /api/attribution/run`（rule 模式）→ 命中「对称轴与区间位置关系」规则、kgPath 完整 ✅
8. vite dev 可起：`index`/`NewMistakePage.tsx`/`image.ts`/`download.ts` 均 200 编译通过（需 `--config tests/.tmp/vite.qa.config.ts` 把 cacheDir 指到临时目录，规避沙箱对 `node_modules/.vite` 批量删除的拦截；原 WDAC rollup 原生模块问题本轮未复现）

## BF-四、观察项（不路由，记录在案）

| # | 项 | 说明 |
|---|---|---|
| O-BF1 | 恢复成功后草稿不清除 | 恢复后草稿仍留 sessionStorage（后续 persistDraft 持续重写）。同会话内离开再进录入页会**再次弹恢复确认窗**；若此时误点「取消」会 clearDraft 丢弃草稿。UX 瑕疵非数据错误，建议恢复成功后改为内存态工作、首次变更再重写草稿 |
| O-BF2 | StrictMode 开发双跑 | `main.tsx` 启用 StrictMode，dev 下挂载 effect 双跑 → 恢复确认窗连弹两次；生产构建无影响 |
| O-BF3 | 恢复未校验 step 与 imageDataUrl 一致性 | 仅存储被篡改/损坏可达（version 校验已挡常态），ImageCropper 可能收空 src。极低风险 |
| O-BF4 | 恢复路径图源为降采样 JPEG | 恢复后 `imageBlob` 为 ≤2000px 降采样图（原图随 webview 被杀已不可得），与新鲜路径原始图有质量差。注释已声明，属设计取舍 |

## BF-五、iPhone 微信真机实测清单（转用户执行）

> 本机无 iPhone 微信环境，以下步骤请真机验证（重点复现三个原 Bug 场景）：

1. **拍照丢进度恢复**：微信内打开录入页 → 填若干文字（切到手动 Tab 打几个字）→ 切回拍照 Tab → 点「📷 拍照」→ 拍完后若页面重载，应弹「检测到有上次未完成的录入，是否继续？」→ 点确定应恢复到裁剪页/已填文字
2. **拒绝恢复**：重复步骤 1，弹窗点「取消」→ 再次进入录入页**不应**再弹窗（草稿已清除）
3. **HEIC 不卡死**：iPhone 相机设为「高效」（HEIC）→ 「🖼️ 从相册选择」选 HEIC 照片 → 应出现「正在处理图片」转圈并在 15 秒内进裁剪页或给出明确错误提示，**不得无限转圈**
4. **双入口行为**：「📷 拍照」应直接调起后置相机；「🖼️ 从相册选择」应弹「照片图库/拍摄」选择器（无 capture）
5. **取消不残留**：拍照进裁剪页 → 点取消 → 杀进程重进 → 不应弹恢复窗
6. **成功即清草稿**：完整走通拍照→裁剪→确认上传 → 杀进程重进 → 不应弹恢复窗
7. **大图内存**：连拍 3~5 张 1200 万像素照片走完整流程，观察微信 webview 是否仍被杀（降采样至长边 2000px 后应明显改善）

## BF-六、本章结论

- **新增/复跑测试：35/35 ✅；tsc 0 错误 ✅；后端 7 项实跑回归 ✅；vite 编译验证 ✅**
- **源码级 Bug：0 → Send to NoOne**
- 真机验证（BF-五）为剩余唯一风险敞口，重点为 HEIC 真样本与 webview 内存峰值

---

# BugFix 章节（BF2）：裁剪页无限转圈（callWorker 无超时）— QA 严过关独立回归

> 验证人：QA 严过关（Edward）｜方式：代码审查推演 + 全量复跑 + 自写攻击式动态用例（不信任工程师自检）
> 改动范围（git diff 确认）：仅 `web/src/components/ImageCropper.tsx`（+84/-21）、`web/src/workers/cv.worker.ts`（+43）、新增 2 个测试文件。文本录入链路（NewMistakePage submitText）零触碰，后端零改动。

## BF2-一、代码审查推演（三条 reject 路径 + 降级路径）

| 检查点 | 结论 | 依据 |
|---|---|---|
| timeout reject 是否清理定时器与监听 | ✅ 无泄漏 | `ImageCropper.tsx:68-73` 超时回调首句 `cleanup()`；cleanup 清 timer + 摘 message/error/messageerror 三个监听（45-50 行）。已用 fake timers 动态验证监听计数归零 |
| error / messageerror reject 是否清理 | ✅ 无泄漏 | 58-67 行两回调均先 `cleanup()` 后 reject；error 回调 `preventDefault()` 阻止冒泡 |
| 正常回包（ok/!ok）是否清理 | ✅ | 51-57 行 handler 匹配 id 后先 cleanup 再 settle；非本请求 id 直接 return 不清理（正确——并发调用互不干扰，已动态验证） |
| 超时后迟到回包/迟到 error | ✅ 静默忽略 | 监听已摘除，迟到事件无处理器；已动态验证不抛异常、不二次 settle |
| 降级后 points=整图四角，能否拖角点/框选/确认 | ✅ 无状态残留 | fallback 四点（0.05~0.95）满足 `points.length===4`，「透视校正」按钮解锁；handleMouseDown 命中半径 0.03 可抓住角点；矩形框选走同一 handleMouseUp→doCrop 链路 |
| 降级路径再失败是否卡死 | ✅ 不卡死 | doCorrect/doCrop catch 均降级整图 `onConfirm` + finally `setProcessing(false)`，转圈必消失 |
| notice 与 error 是否互斥干净 | ✅ 实践互斥 | error 仅由 img.onerror 设置（图片未加载，进不了后续流程）；notice 仅由 worker 失败路径设置。两状态独立渲染无冲突 |
| cv.worker getCv 重试竞态 | ✅ 安全 | 重置 catch（72-74 行）在 promise 创建时同步注册，先于任何 await 者执行；消息循环语义下不会出现旧 promise 的 catch 误清新 promise |
| doCrop 降级传「整图 + region」是否误伤下游 | ✅ 无害 | 下游 `NewMistakePage.tsx:189 handleConfirm` 只消费 `result.dataUrl`，完全忽略 `region` |

## BF2-二、实跑复跑（QA 亲手执行，非转述工程师结果）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | ✅ 0 错误 |
| `npx vitest run src/components/ImageCropper.callWorker.test.ts` | ✅ 5/5 通过 |
| `npx vitest run src/components/ImageCropper.callWorker.qa.test.ts`（QA 自写攻击式用例，已入库） | ✅ 4/4 通过 |
| `node --test tests/engines.test.js tests/image.test.js` | ✅ 35/35 通过 |
| 本地 3000/5173 | 均未运行 → 按约定以后端单测级验证为准（35/35 已覆盖） |

## BF2-三、QA 攻击式动态用例（新增 `ImageCropper.callWorker.qa.test.ts`，4 例）

1. **fake timers 验证超时语义**：永不回包 worker，推进 4999ms 不 reject、第 5000ms 精确 reject，且三类监听全部归零
2. **并发调用隔离**：同一 worker 上 A（100ms 超时）与 B（5000ms）并发，A 超时 reject 后 B 的 message 监听仍在（计数=1），B 正常 resolve
3. **超时后迟到回包 + 迟到 error**：静默忽略，不抛异常、不二次 settle
4. **ok=false 缺 error 字段**：reject 兜底文案「图像处理失败」

## BF2-四、观察项（不路由，记录在案）

| # | 项 | 说明 |
|---|---|---|
| O-BF2-1 | img.onload 内 canvas/ctx 为 null 时早退，`loading` 永真 | `ImageCropper.tsx:146,150`。理论上会无限转圈，但 canvas 无条件渲染且图片加载为异步，实践中不可达。**非本次修复引入**，建议后续在早退分支补 `setLoading(false)` |
| O-BF2-2 | notice 设置后不自动清除 | detectEdges 降级提示在用户成功透视校正后仍残留显示；组件随 onConfirm 卸载，影响仅限提示文案滞留，UX 瑕疵非功能错误 |
| O-BF2-3 | 25s 超时上限仍偏长 | 极端弱网下用户需等 25s 才见降级框。属设计取舍（WASM 冷启动确需余量），不构成 Bug |

## BF2-五、真机复验建议（转用户执行）

1. 安卓微信内拍照进裁剪页：正常网络应 2~5s 出四角框；断网/弱网应 ≤25s 出现整图默认框 + 「自动边缘检测不可用」提示，**橙色转圈必须消失**
2. 降级框出现后：拖角点、矩形框选、「透视校正」、「使用原图」四操作均可完成上传
3. OpenCV 加载失败恢复：弱网进裁剪页超时降级 → 恢复网络 → 重新拍照进入，应能重新走通边缘检测（getCv 重试路径）

## BF2-六、本章结论

- **复跑：tsc 0 错误 ✅；工程师用例 5/5 ✅；QA 攻击式用例 4/4 ✅；后端 35/35 ✅**
- **审查推演 9 项检查点全部通过，未发现泄漏/状态残留/互斥污染**
- **源码级 Bug：0 → Send to NoOne**
- 剩余风险敞口仅真机复验（BF2-五）

---

# 提速改动独立回归验证（QA 严过关，2026-12-22）

验证范围：doubao-vision 换 flash 模型、maxTokens 透传、OCR maxTokens 收紧、autoAnalysis 自动分析管线、cvPrewarm 预热、NewMistakePage 上传降档、MistakeDetailPage 轮询。**不信任工程师自检，全部亲手实测。**

## SP-一、实跑复跑

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | ✅ 0 错误 |
| `node --test tests/*.test.js`（glob 形式） | ✅ 35/35 通过 |
| `npx vitest run` | 前端 9/9 通过；`tests/*.test.js` 两个 node:test 文件被 vitest 误收为 "No test suite found"（**历史遗留配置问题，非本次改动引入**，见 O-SP-4） |

## SP-二、自动分析管线实测（真启动后端：端口 3917 + 独立数据目录 C:/tmp/maiduo-qa/data）

| 场景 | 实测结果 |
|---|---|
| onboarding 不配视觉 Key → 图片建题 | 响应 **49ms**（远小于 OCR 时长，确认不阻塞）；日志 `[auto-analysis] 错题 #1 无视觉 Key，跳过自动 OCR` ✅ |
| 配置假视觉 Key（指向 127.0.0.1:39999 不可达）→ 图片建题 | 响应 **23ms**；后台管线失败仅记 error 日志（code 4001）；**进程存活**（health 200），无未捕获 Promise 崩溃 ✅ |
| 建题响应内容 | `status=pending_analysis, ocrText=null`，图片 URL 正常回写 ✅ |

## SP-三、管线源码推演 + 行为探针（自写 probe 脚本注入 stub gateway，10/10 通过）

| 检查点 | 结果 |
|---|---|
| A1 in-flight 防重：同一 id 并发触发 3 次 | chatVision 仅调用 **1** 次 ✅ |
| A2 OCR 结果回写 DB | ocrText/latex/engine 正确落库 ✅ |
| A3 正常路径无 unhandledRejection | ✅ |
| B1 幂等闸①：已有 ocrText 跳过 OCR（不重复扣费） | visionCalls 不增 ✅ |
| B2 跳 OCR 后仍完成归因（规则引擎兜底） | 激活归因已生成 ✅ |
| C1 幂等闸②：已有激活归因，重复触发不生成新版本 | 归因数 1→1 ✅ |
| D1 OCR 抛错无 unhandledRejection | `.catch` + `.finally` 兜底有效 ✅ |
| D2 异常后 in-flight 正确释放，可再次触发重试 | ✅ |

## SP-四、maxTokens 透传语义（mock fetch 抓包验证）

`maxTokens=2000 → 下发 max_tokens:2000`；未传 / `0` / `NaN` → 请求体**不含** max_tokens 字段（不误伤长回答场景）✅。`presets.js` doubao-vision 已换 `doubao-seed-1-6-flash-250828`，价格表同步 ✅。

## SP-五、前端轮询审查（MistakeDetailPage.tsx:64-89）

- 退出条件完备：OCR 完成（ocrText 依赖变化）/ status 变化 / 10 次上限 / 组件卸载 cleanup clearInterval —— **无卸载后 setState 泄漏**（fetchDetail 写 zustand store 非组件 state，安全）✅
- 禁用逻辑 `running !== null || autoWaiting`：轮询期间禁用识别按钮防重复扣费 ✅；超时后给出提示并解禁，允许手动触发 ✅
- loading 收窄为仅首屏转圈，后台轮询不打断视图 ✅

## SP-六、预热审查（cvPrewarm.ts）

- 静默性全路径成立：Worker 构造 try/catch、error 事件 preventDefault、WASM 编译失败由 cv.worker 内部捕获回包（走 message→done），30s 兜底 terminate ✅
- 内存：timer 与 worker 在 done/catch/超时三分支均清理 ✅；`started` 单次闸防重复预热 ✅
- 协议确认：cv.worker 无主动 ready 消息，预热收到的首个 message 即探测响应 → **WASM 下载/编译必然完成后才 terminate**，预热真实有效 ✅
- App.tsx:192 在 bootstrap 完成后经 requestIdleCallback（5s timeout）/setTimeout(2s) 兜底调度，不阻塞首屏 ✅

## SP-七、观察项（不路由，记录在案）

| # | 项 | 说明 |
|---|---|---|
| O-SP-1 | 轮询实际拉取 9 次而非 10 次 | `attempts >= 10` 在 interval 内先判断，第 10 次 tick 只停表不拉取。文案「最多 10 次」与实际 9 次略不符，纯措辞问题 |
| O-SP-2 | loading 条件冗余 | `!detail \|\| !mistake \|\| (detailLoading && !detail)` 中第三项被第一项覆盖，无害 |
| O-SP-3 | OCR 竞态窗口 | 管线启动时检查 hasText=false 后，若用户在 recognize 进行中的数秒内手动保存题干，会产生一次重复 OCR 调用。窗口极小、需用户秒级操作，幂等闸在管线入口已挡绝大部分场景，风险可接受 |
| O-SP-4 | vitest 误收 tests/*.test.js | node:test 文件被 vitest 默认 include 命中报 "No test suite found"。建议在 vite.config 加 exclude 或 `test:vitest` 限定 `src/**/*.test.ts*`，历史遗留非本次引入 |
| O-SP-5 | 自动归因 LLM 成本 | 配文本 Key 时每次图片建题自动归因会消耗一次文本 LLM 调用，属设计预期，成本敏感用户可留意 |

## SP-八、本章结论

- **复跑：tsc 0 错误 ✅；node:test 35/35 ✅；vitest 前端 9/9 ✅**
- **真机后端实测：无 Key 跳过 ✅；假 Key 异常不崩进程 ✅；响应 23~49ms 不阻塞 ✅**
- **探针推演 10/10：in-flight 防重、双幂等闸、异常兜底、释放重试全部符合预期**
- **前端轮询与预热审查无泄漏、无静默缺口**
- **源码级 Bug：0 → Send to NoOne**

