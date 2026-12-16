# Arkhe-OS（源策）M2.1：全网检索补数、同类开源横评、经管理论案例库与防过拟合 RSI 自迭代设计说明

> 版本：M2.1（2026-12-16） ｜ 范围：`packages/core-engine`（`webGrounding.ts` / `knowledge.ts` / `rsi.ts` / `openInquiry.ts` / `orchestrator.ts`）、`apps/server`、`apps/mcp`、`apps/workbench`

---

## 一、全网多源检索补数引擎（`webGrounding.ts`）

### 1. 信息缺口自动识别与脱敏外发管道
系统在创建开放议题或引导轮次时，默认执行零延迟的**本地精选经管语料自动补数（`allowNetwork: false`）**，不向公网发起外发请求；仅在显式调用 `POST /api/sessions/:id/ground`（前端点击「全网检索补数」或 `/ground` 指令）或 MCP `ground_decision` 时，才会按五类高频外部客观缺口触发真外网公开检索（Wikipedia / GitHub / DuckDuckGo）：
- `industry_benchmark`（行业毛利、坪效、复购与存活基率）
- `competitor_pricing`（竞品定价带与现有替代品成交价）
- `open_source_precedent`（同类 MIT/Apache-2.0 商用友好开源方案）
- `tax_compliance`（增值税进项专票、企业所得税、公司法治理条款）
- `talent_compensation`（目标岗位全口径用工成本与薪酬带宽）

### 2. P0 安全与隐私硬门禁（强制单测锁定）
1. **外发公网强制脱敏（`sanitizeOutboundQuery`）**：所有自动生成查询词及外部传入的 `query` / `queries` / `focus`，在拼装公网 URL 前一律先经过 `packages/core-engine/src/redact.ts` 的 `redact()`，再剥离 `[EMAIL_*]/[PHONE_*]/[AMOUNT_*]/[ORG_*]/[PERSON_*]/[ID_*]` 占位符、`ANON-PROP*`、扩展公司后缀（`科技有限公司` 等）、引号内专有品牌名、私密金额与 4 位以上裸数字，确保商业机密与 PII 绝不外泄至第三方搜索引擎。
2. **SSRF 公网 HTTPS 白名单（`isAllowedPublicGroundingEndpoint`）**：外发端点严格锁定 `zh.wikipedia.org`、`en.wikipedia.org`、`api.github.com`、`api.duckduckgo.com` 四大公开 HTTPS 端点；拒绝所有非 HTTPS 协议及 `localhost`、`127.*`、`10.*`、`172.16-31.*`、`192.168.*`、`169.254.*`、`[::1]` 等内网/回环地址。
3. **超时、并发隔离与 15 分钟 TTL 缓存**：单源超时硬上限 `<= 8s`（默认 `4s`），`Promise.allSettled` 并发拉取且单源失败静默记入 `degradedSources` 绝不阻塞主流程；按脱敏后的查询词启用 15 分钟内存 TTL 缓存减少重复公网请求。
4. **诚实溯源与提示词预算红线**：
   - `curated_corpus` 严禁借壳挂载 `live_web` 外链，仅保留真实文字出处（`urlOrCitation`）；
   - `duckduckgo` Instant Answer 置信度诚实标注为 `'low'`；
   - `formatKnowledgeBriefForPrompt`（`<= 520` 字符）+ `formatGroundingBriefForPrompt`（`<= 470` 字符）注入席位提示词合计硬控 `<= 1000` 字符，并显式声明“仅作外部行业参考，绝不替代用户自身实测证据或松动 `runRebuttalGate`”。
   - 已冻结（`state === 'issued'`）会话禁止再调用 `/ground`（返回 `409 session issued: snapshot frozen`）。

---

## 二、同类开源项目深度横评（21 个实测项目机制映射）

> 数据来源：2026-12-16 GitHub REST API 实测（license / stars / archived）与源码机制拆解。  
> **商用许可红线**：仅允许借鉴/引入 **MIT / Apache-2.0 / BSD / ISC**；严格禁止复制 **AGPL-3.0** 或非代码归档仓库源码。

| # | 项目 | Stars | License | 合规判定 | 核心机制与迁移进 Arkhe-OS 的落点 |
|---|---|---:|---|---|---|
| 1 | [STORM / Co-STORM](https://github.com/stanford-oval/storm) | 32,061★ | MIT | 白名单 | 多视角未知未知发现 + 讨论中动态生长 Mind Map → 对应 `openInquiry.ts` 首轮分诊与右侧实时决策脑图 |
| 2 | [GPT-Researcher](https://github.com/assafelovic/gpt-researcher) | 31,195★ | Apache-2.0 | 白名单 | Query 生成 → 多源召回 → 归并带引用报告 → 对应 `webGrounding.ts` 信息缺口补数管线 |
| 3 | [DeerFlow (ByteDance)](https://github.com/bytedance/deer-flow) | 86,513★ | MIT | 白名单 | 先给研究计划并允许人类中途干预修正 → 对应首轮先给初步看法/盲点 + 推演中途 `/notes` 插话 |
| 4 | [TradingAgents](https://github.com/TauricResearch/TradingAgents) | 126,442★ | Apache-2.0 | 白名单 | 多空分离辩论 + 独立风控裁决 + 反思日志 → 对应 CEO 需求视角与 Cost/CPA/Legal 独立否决隔离 |
| 5 | [LangGraph](https://github.com/langchain-ai/langgraph) | 46,372★ | MIT | 白名单 | 有状态图检查点与中断恢复 → 对应纯函数 `step()` + SQLite 事件追加 + `suspended/resume` |
| 6 | [MetaGPT](https://github.com/FoundationAgents/MetaGPT) | 71,765★ | MIT | 白名单 | 角色 SOP 与结构化 Schema 交接 → 对应每席固定 JSON 契约（`stance/claim/evidence/flipCondition/veto`） |
| 7 | [ChatDev](https://github.com/OpenBMB/ChatDev) | 34,974★ | Apache-2.0 | 白名单 | 阶段化 Chat Chain 与双角色互查降幻觉 → 对应分诊追问收口与 `runRebuttalGate` 互查 |
| 8 | [Perplexica / Vane](https://github.com/ItzCrazyKns/Vane) | 38,543★ | MIT | 白名单 | Focus Mode 限定信源类型 + 带引用作答 → 对应 `/ground` 的 `focus` 聚焦参数与来源白名单 |
| 9 | [DSPy (Stanford NLP)](https://github.com/stanfordnlp/dspy) | 39,544★ | MIT | 白名单 | 模块化 I/O 契约 + 评测驱动优化 → 对应 RSI 参数化引擎与留出集回归门禁 |
| 10 | [TextGrad](https://github.com/zou-group/textgrad) | 3,811★ | MIT | 白名单 | 文本反馈梯度离线优化 + 独立验证集防过拟合 → 对应离线 RSI 候选补丁提炼与留出集零退化准入 |
| 11 | [OpenManus](https://github.com/FoundationAgents/OpenManus) | 59,107★ | MIT | 白名单 | 工具调用结果强制回填证据池而非由模型编造 → 对应 `toGroundedEvidenceRefs` 结构化落盘 |
| 12 | [Microsoft AutoGen / Magentic-One](https://github.com/microsoft/autogen) | 61,998★ | CC-BY-4.0（已归档） | **谨慎（禁复制源码）** | 仅概念借鉴 Task/Progress 双账本思路（已由 `filled/missing` 要素进度独立实现） |
| 13 | [open_deep_research](https://github.com/langchain-ai/open_deep_research) | 12,671★ | MIT | 白名单 | Supervisor → 并行 Researcher → 压缩汇总 → 对应总管分诊 + 并行专席 + 裁决汇总 |
| 14 | [CAMEL](https://github.com/camel-ai/camel) | 18,125★ | Apache-2.0 | 白名单 | Role-Playing Inception Prompting 约束写法 → 对应五层顾问人设卡隔离 |
| 15 | [TinyTroupe (Microsoft)](https://github.com/microsoft/TinyTroupe) | 7,770★ | MIT | 白名单 | 规范化人设 + 焦点小组二轮互动 + 统计抽取 → 对应 M1.8 合成人群焦点小组泼冷水与价格带 |
| 16 | [dzhng/deep-research](https://github.com/dzhng/deep-research) | 19,994★ | MIT | 白名单 | 轻量广度/深度递归追问上限控制 → 对应最多 3 轮追问 + 连续 2 次无关立停防死锁 |
| 17 | [OASIS (CAMEL-AI)](https://github.com/camel-ai/oasis) | 5,533★ | Apache-2.0 | 白名单 | 大规模社会仿真远景参考（不替代 VW 支付意愿测算） |
| 18 | [AgentSociety](https://github.com/tsinghua-fib-lab/AgentSociety) | 1,452★ | Apache-2.0 | 白名单 | 并行仿真调度架构参考 |
| 19 | [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) | 365★ | MIT | 白名单 | AutoGen 的 MIT 后续替代参考 |
| 20 | [Orca (stablyai)](https://github.com/stablyai/orca) | 186,629★ | MIT（含 GPL `heic-to` 随包） | 仅协议接入 | 仅学习三栏活体交互范式并通过 `@arkhe/mcp` 零侵入挂载（详见 `docs/orca-base-evaluation.md`） |
| 21 | [MiroFish](https://github.com/666ghj/MiroFish) | 88,268★ | **AGPL-3.0** | **红线禁止** | 强传染协议，严禁引入或参考任何源码 |

---

## 三、经管经典理论与中外真实正反商业案例库（`knowledge.ts`）

### 1. 内置语料规模与结构（零第三方依赖、纯离线确定性）
- **28 个经典经管定量框架（`BUSINESS_FRAMEWORKS`）**：覆盖商业模式画布（BMC 9 格）、精益画布、波特五力、波特价值链、JTBD、颠覆式创新、7 Powers、单位经济（LTV/CAC/CM1）、Rule of 40 & Burn Multiple、Slicing Pie 动态股权、4 年成熟期 + 1 年 Cliff、Good/Bad Leaver 回购定价、边际贡献与盈亏平衡、ESOP 与投前/投后估值稀释、新《公司法》五年实缴与对赌红线、Van Westendorp PSM、Gabor-Granger 价格弹性、中国增值税进项专票与渠道返佣税负倒挂、CCC 现金周转与 6 个月安全垫、NRR/GRR 留存、招聘 ROI 90 天止损、全口径人力成本、安索夫矩阵、蓝海 ERRC、贝叶斯单向门/双向门、事前验尸与外部基率、冷启动原子网络、RICE/ICE 优先级。
- **42 个中外正反商业案例（`BUSINESS_CASES`）**：
  - 全覆盖全部 7 类 `InquiryKind`（`venture` / `equity` / `hire` / `pricing` / `strategy` / `personal` / `other`），每一类均具备 `>= 4` 条且**正例与反例对称**，防止单边确认偏误；
  - 诚实标注 `evidenceLevel: 'real_company_case' | 'industry_pattern'`：具名企业与公开财报/司法/监管事件（如真功夫 50/47 僵局、华为 TUP、蜜雪冰城供应链、WeWork 租约错配、Costco 会员费模式、钟薛高失速、苹果 John Browett、小米早期核心班子、乐视资金链、新东方转型东方甄选、头部主播 13.41 亿补税、跨境小额豁免政策收紧、瑞幸快取店等）标为 `real_company_case`；行业通用反模式诚实标为 `industry_pattern`。
  - **彻底去特调**：不包含任何针对特定测试截图硬塞的触发词（如已清理 `'黑客松'` 关键词）。
- **严格相关性阈值（宁缺毋滥）**：默认 `FRAMEWORK_RELEVANCE_THRESHOLD = 2.6`、`CASE_RELEVANCE_THRESHOLD = 2.8`、`minLexicalScore = 1.5`；面对无关闲聊或纯噪声文本直接返回空数组 `[]`，前端尊重服务端空匹配绝不生搬硬套。
- **外部扩展热挂载**：支持通过 `ARKHE_EXTRA_CORPUS_PATH` 或 `data/knowledge-extra.json` 兼容加载新版 `mgmt-frameworks-cases.json` Schema 并自动按 `id` 去重，文件损坏时静默降级至内置语料。

---

## 四、防过拟合 RSI 参数自调优引擎设计（`rsi.ts`）

> **设计边界声明**：源策的 RSI 引擎定位为**「带 42 条独立留出集零退化门禁的参数自调优引擎」**（仅调节受控的 `RsiRuntimeConfig` 运行时阈值与提示词开关），绝不夸大为无约束自我改写代码或绕过硬安全门禁。

### 1. 学术基石（11 项核心机制工程化落地）
整合 Multi-Agent Debate（Du et al.）、Degeneration-of-Thought 强制异议（Liang et al.）、Reflexion 情景反思（Shinn et al.）、TextGrad 文本梯度留出回归（Yuksekgonul et al.）、Voyager 验证后单调技能入库（Wang et al.）、ADAS 参数化系统搜索（Hu et al.）、说服辩论裁判隔离（Khan et al.）、Sycophancy 谄媚防御（Sharma et al.）以及外部信号自纠（Huang et al.）等核心规律：**严禁让模型在没有外部验证信号与独立留出集的情况下“自评自改”。**

### 2. 五维会话质量遥测与缺陷归因
每次触发 `POST /api/rsi/iterate`（为防事件循环阻塞，采用最近 **50 条会话滑动窗口**）对近期会话评估 5 个客观维度：
1. `inquiryFocus`（追问原话词锚定率与连续跳过收口表现）
2. `evidenceRigor`（外部补数与可核查量化依据占比，扣除无证据滑跪拦截惩罚）
3. `canvasCoverage`（商业闭环覆盖率与盲区诚实合规性）
4. `debateTension`（多席位立场张力、改判条件完整度与回音室拦截）
5. `knowledgeGrounding`（经管框架与正反案例有效命中率及噪声零误命中）

### 3. 真实参数化评测与运行时消费闭环（根除自评演戏）
- **真参数化引擎执行**：`evaluateHoldoutCaseScore(case, RsiRuntimeConfig)` 不含任何硬编码常量加减分，每一分均来自把候选补丁转换出的 `RsiRuntimeConfig`（`frameworkThreshold`、`caseThreshold`、`minLexicalScore`、`knowledgeTopK`、`requireBalancedCases`、`enforceTermAnchoring`、`tightenSeatRouting`、`boostAntiSycophancyPrompt`）**真实传入** `classifyInquiryTopic`、`matchKnowledgeForInquiry`、`detectInformationGaps`、`ensureTermAnchored`/`checkQuestionTermGate`、`buildGuidePrompt` 实跑计算。
- **反过拟合自然拦截**：当对抗探针盲目拉低相关性阈值（`relevanceThresholdDelta = -2.0`），`matchKnowledgeForInquiry` 会真实在噪声留出题（`ho-trap-niche-2` / `ho-trap-niche-3`）上返回误命中框架，自然触发单题退化（`regressions > 0`）并被留出门禁 100% 拒绝。
- **硬不变量物理锁死**：
  - 严禁任何补丁修改或放宽 `runRebuttalGate` 阈值（`modifiesRebuttalGate: true` 一票否决）；
  - 严禁任何压制异议讨好用户的补丁晋升；
  - 每次评测均实跑 `verifyRebuttalGateInvariants()`：验证“口头虚报 95% 净利必拦截”“老板施压撤否决必锁回原判”“连续 2 次无关立停零死锁”三项硬不变量 100% 通过。
- **42 条物理去泄漏独立留出集（`RSI_HOLDOUT_SUITE`）**：覆盖全部 7 类 `InquiryKind`（含中英双语）、6 大对抗陷阱与 2 条噪声宁缺毋滥题；严禁复用历史截图原题，取消对私有 `case-id` 的死绑断言，仅检验分类、席位路由、知识正反极性平衡、缺口识别、原话词锚定与反阿谀纪律。
- **真实运行时消费**：晋升补丁落库 `rsi_promoted_patches` 后，服务端通过 `resolveRsiRuntimeConfig(store.listPromotedRsiPatches())` 实时合成生效配置，注入 `buildGuidePrompt`、`parseGuideReply`、`groundInformationGaps`、`matchKnowledgeForInquiry` 及 `orchestrator.ts` `initOrchestration`，同时在 `/api/rsi/status` 透出 `activeConfig` 与审计台账（可选落盘 `.arkhe/rsi/rsi-ledger.json`）。

### 4. 一键门禁与全链路接口
- **CLI 回归门禁**：`npm run rsi:iterate`（`scripts/rsi-iterate.mjs`），验证硬不变量 + 42 条留出集通过率 `>= 95%` + 3 组对抗探针 100% 拦截。
- **HTTP 双契约接口**：`GET /api/rsi/status`、`POST /api/rsi/iterate`（同步返回后端完整统计与前端 `holdoutGate` / `dimensions` / `recentPromotions` / `promotedCount` / `message`）。
- **MCP 远程调用**：`get_rsi_status({ iterate?: boolean })`。
