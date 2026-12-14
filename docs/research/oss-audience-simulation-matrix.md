# 目标人群模拟：开源项目对比矩阵与可借鉴清单

> 整理：DeepSeek Flash（全员评审 P0 交付物）· 2026-12-14
> 口径：公开 GitHub / 论文 / CRAN 信息，星数为检索当时读数；许可证以仓库为准，落地前需复核。
> 用途：给 M1.7 人群模拟的下一轮迭代（SSR、定价双曲线、焦点小组、真实样本锚定）提供选型依据。

## 0. 一页结论

1. **「合成受访者面板」已经是红海**：GitHub topic `synthetic-users` 下 71 个仓库，头部仅 29 星（`market-mirror`），说明还没有人做出被验证的产品级方案。
2. **学术界的冷水是真实的**：多项 2026 年工作发现合成受访者「个体层面不如强基线」「用 stated intent 校准的面板预测不了真实结果」。所以**卖点不能是"模拟即结论"**，只能是「有纪律、可校准、可审计的模拟」——这恰好是源策已经在做的方向。
3. **值得我们直接吸收的三样东西**：
   - **SSR 语义相似度评分**（`pymc-labs/semantic-similarity-rating`，MIT）：让受访者写自由文本，再用语义相似度换算五档意愿分布，替代"让模型直接选档"；
   - **Newton-Miller-Smith 定价扩展**（`pricesensitivitymeter`）：在 Van Westendorp 四问之外补"愿意买吗"的二元问，算**试用率曲线**与**营收最优价**，直接接 12 个月现金账本；
   - **微型焦点小组二轮交锋**（`microsoft/TinyTroupe` 思路 + `synthetic-focus-group`）：让最反对者当面泼冷水，测"劝退效应"。
4. **绝对不要照搬的**：MiroFish 式"让 LLM 自己编数字"（AGPL 且方法论相反）、任何把合成面板当"需求证据"卖的写法。

---

## 1. 主矩阵（A 类 · 多智能体人格 / 社会模拟）

| 项目 | 热度 | 许可证 | 它做什么 | 可借鉴 | 不照搬 / 风险 |
|---|---|---|---|---|---|
| [microsoft/TinyTroupe](https://github.com/microsoft/TinyTroupe) | ~7.7k★ | MIT | LLM 多智能体人格模拟工具箱：TinyPerson 人设、TinyWorld 环境、结构化抽取 | ① 人设规格化（可复用的 persona 字段）② 模拟后统一抽取统计 ③ TinyWorld 可做「焦点小组」式多轮互动 | 无代表性抽样、无校准、官方自标 experimental；不能直接输出"结论" |
| [tencent-ailab/persona-hub](https://github.com/tencent-ailab/persona-hub) | 数据集（10 亿人格，公开预览 20 万） | 未见明确许可证 | 从网页语料自动沉淀海量人格 | 冷启动人设多样性（避免全部同一类腔调） | 数据许可不明 → 不引用其内容，只学方法 |
| [camel-ai/oasis](https://github.com/camel-ai/oasis) | 开源（camel-oasis） | 见仓库 | 百万级 agent 社媒（Twitter/Reddit）仿真 | 大规模并发调度、传播/极化现象建模 | 做的是社媒生态，不是购买意愿/定价 |
| [tsinghua-fib-lab/agentsociety](https://github.com/tsinghua-fib-lab/agentsociety) | 开源 | 见仓库 | 3 万 agent 城市/社会行为模拟 | 并行框架与真实环境约束 | 同上，不做市场测算 |
| [666ghj/MiroFish](https://github.com/666ghj/MiroFish) | >17k★（报道） | AGPL-3.0 | 新闻/信号种子 → 数字平行世界，群智能预测 | 演示/可视化叙事（"平行世界"的世界观） | AGPL 不能吸收代码；**"数字由 LLM 生成"正是我们反着做的** |

## 2. 主矩阵（B 类 · 合成受访者 / 合成市场调研产品）

GitHub topic `synthetic-users` 头部（按星数，2026-12 检索）：

| 项目 | 热度 | 它做什么 | 可借鉴 | 编辑判断 |
|---|---|---|---|---|
| market-mirror | 29★ | 开源营销仿真：合成买家测广告/定价/文案，输出反对理由并**规划真实客户实验** | 「合成 → 规划真实实验」闭环（与我们的 48h 最小测试同构）；MCP-ready | 唯一把"下一步真实验证"写进产品的项目，但无代码级抽样/校准 |
| discovery | 22★ | 读分析数据 + 像购物者一样浏览商店，输出可证伪的分群假设 | 「可证伪假设」表达方式 | 偏体验发现，不做规模测算 |
| humanish | 21★ | 合成用户直接走一遍软件流程（E2B） | 产品可用性测试 | 非市场调研 |
| AdTestPro | 17★ | 合成受众测广告创意，证据链接 | 证据留痕 | 轻量 |
| cookiy-cli | 14★ | 终端里跑 AI 访谈 + 合成用户 + 定量问卷 | CLI 交互 | 无纪律约束 |
| microsoft/Genesia | 9★ | Persona Agents 体验产品做用户研究 | 微软方法论背书 | 偏 UX 研究 |
| leakdown-cli | 6★ | 合成潜客走注册流程找卡点 | — | 非本方向 |
| synthetic-focus-group | 4★ | Claude skill：3 个隔离画像 + 主持追问 + 给出"能推翻每个假设的问题" | **隔离画像、主持追问、"能推翻假设的问题"** 的三段式提示词结构 | 只有 3 人，无统计意义 |
| audiencelens | 3★ 等 | 更小的实验 | — | 忽略 |

> 共同短板：全部只给「方向性信号，不是需求证据」的免责声明，**没有人**把 ①代码配额抽样 ②价格/意愿算术 ③双模型分歧 ④真实结果校准 ⑤审计级来源 串成产品。这五件事正是我们已做 ①②⑤、待补 ③④ 的位置。

## 3. 方法与学术（C 类）

| 来源 | 要点 | 我们怎么用 |
|---|---|---|
| [pymc-labs/semantic-similarity-rating](https://github.com/pymc-labs/semantic-similarity-rating)（MIT，[arXiv 2510.08338](https://arxiv.org/html/2510.08338v1)） | **SSR**：受访者写自由回答 → 与 5 条参照句做语义相似度 → 得到五档 Likert 概率分布；论文报告在真人问卷上达到重测信度约 90%、分布相似度 KS>0.85 | 替换 `audience.ts` 让模型直接选 `certain/probable/…` 的做法；本机 embedding（`transformers.js` + 小中文模型）离线算；无模型时回退选档并标黄「未用 SSR」 |
| [CRAN pricesensitivitymeter](https://cran.r-project.org/web/packages/pricesensitivitymeter/)（`max-alletsee/pricesensitivitymeter`） | Van Westendorp PSM + **Newton-Miller-Smith 扩展**：加一档"这个价你会买吗"二元问 → 算**试用率**与**营收**最优价格 | 在现有四问后增补 NMS 问，输出 `trialOptimalPrice`、`revenueOptimalPrice`，并接 12 个月三态现金账本 |
| [StanfordHCI/genagents](https://github.com/StanfordHCI/genagents) | 用结构化访谈把真人做成生成体，再拿本人真实答卷检验「像不像」 | 用于"真人蒸馏"的一致性率评测（留出 10 题让本人与分身分别作答） |
| [When Synthetic Users Fail（arXiv 2607.26348）](https://export.arxiv.org/abs/2607.26348) | 跨域基准：个体层面没有 LLM 超过最强基线；群体层面也有系统性偏差 | 对外表述必须写「模拟，非实证」；产品上强调**群体分布**而非个体预测 |
| LLM Consumer Panels Validated on Stated Intent Do Not Forecast Crowdfunding Outcomes（Coopman, 2026） | 用 stated intent 校准过的面板仍预测不了真实结果 | 校准 `k` 必须用**真实行为结果**回填，不能用意愿自评 |
| [Calibrated Population Diversity（Zenodo 21829125）](https://zenodo.org/records/21829125) | 测真实人口分布 → 生成 → 对比 → 迭代对齐（分布匹配） | 支持"真人样本回灌 + 后分层加权"（先作为 P2 建议） |
| [synthcheck（R）](https://github.com/okanbulut/synthcheck) | 检验合成受访者像不像真人的工具包 | 长期可做内置的「像不像真人」自检报告 |
| PersonaUsai（Zenodo 22114984） | 生成式人格 + 离散选择 + VW + 反迎合 | 与我们的方向最接近的学术组合；可对照其 anti-sycophancy 指标 |

## 4. 源策现状对照（main@93cc527）

| 能力 | 现状 | 对标结论 |
|---|---|---|
| 配额抽样（五维、max-remainder、seed 可复现） | ✅ `audience.ts:quotaSample` | 开源里几乎没人做；保持 |
| 费米链区间 + 来源/估算标记 | ⚠️ 仅有占位（`deriveAudienceDraft` 全部 estimated、`sources` 为空；`buildSearchQueries` 零调用） | 需接检索或标「未检索」 |
| Van Westendorp 四问（问序随机）+ 双折扣 | ✅ | 可升级 NMS 双曲线 |
| 双模型分歧检测（dsh vs claude-cli） | ✅ | 开源没有，保留为差异化 |
| 一致性黄牌（单档/熵、理由雷同、双模型分歧） | ✅（重抽目前全量重跑 60 人） | 改定向补抽 |
| 贝叶斯校准 k | ✅ 公式 + 表；⚠️ 接口可被任意 kObs 写入、未绑定预测 | 绑定 48h 预测回填 |
| 真实样本导入 | ⚠️ 只存储并脱敏，不进计算 | 做对照分布/偏差告警 |
| 意愿测量方式 | ❌ 模型直接选五档 | **最高优先级改 SSR** |
| 参考来源与审计链 | ✅ AuditReport.evidence + detailPath 落盘 | 保持 |

## 5. 建议的落地顺序（只做加法，不开新子系统）

1. **P1：SSR 意愿评分**（借 `semantic-similarity-rating`）——改 `audience.ts` 的意愿采集，保留双折扣/黄牌/校准；无本地向量模型时回退并标黄。
2. **P1：NMS 定价双曲线**（借 `pricesensitivitymeter`）——VW 四问后加一题；算试用率最优价/营收最优价并接账本。
3. **P2：微型焦点小组二轮**（借 TinyTroupe / synthetic-focus-group）——3 反对 + 3 犹豫 + 3 秒买，产出劝退率与 objection 原话。
4. **P2：真人样本后分层校准 + 校准轨迹账本**（借 Calibrated Population Diversity / synthcheck 思路）。
5. **P2：公开检索来源落地**——`buildSearchQueries` 已有脱敏，缺检索适配器与来源快照。

## 6. 参考链接

- https://github.com/microsoft/TinyTroupe
- https://github.com/tencent-ailab/persona-hub
- https://github.com/camel-ai/oasis
- https://github.com/tsinghua-fib-lab/agentsociety
- https://github.com/666ghj/MiroFish
- https://github.com/pymc-labs/semantic-similarity-rating
- https://arxiv.org/html/2510.08338v1
- https://cran.r-project.org/web/packages/pricesensitivitymeter/
- https://github.com/StanfordHCI/genagents
- https://export.arxiv.org/abs/2607.26348
- https://zenodo.org/records/21829125
- https://github.com/okanbulut/synthcheck
- https://github.com/topics/synthetic-users
