# 《源策 · ArkheOS》首席架构、核心算法不变量与双版视觉规范 (Chief Blueprint)

## 1. 目录隔离与梯队权责边界
- `packages/shared-contracts/`（只读契约层）：由 Carbon 锁定三语类型（`zh-CN` / `zh-TW` / `en-US`）、成人版与 9–12 岁少年版模式（`executive` / `spark`）、Stage 0 重度 `Grill Me` 准入契约、五大专业一票否决结构、选股式量化评分输入输出、活算子白板漏斗与人机双轨 WBS 工单接口。
- `packages/i18n-locales/`（三语双版语义包）：分别维护成人企业家版与 9–12 岁少年创客版的三语界面与商业法域包（大陆增值税/PIPL、港台繁中营业税/营所税、全球英文 Delaware/GDPR/COPPA）。
- `packages/core-engine/`（核心推演与量化算子层）：零外部重依赖纯函数实现反讨好盲审、`<60%` 雅卡德回音室门禁、`tramstop` 电车站去黑话网关、重度 `Grill Me 2.0` 85% 清晰度准入阀、法财税跨境技术五专席审查、四流派选股打分（商业夏普 + 1/4 凯利仓位 + 一票否决熔断）、白板漏斗双向编译税后三态 P&L、成人/少年双模 CUA 看屏导航及 Git 沙盒 RSI 回归门禁。
- `apps/workbench/`（多模态三栏交互、多人白板会议与全屏路演前端）：React 18 + Vite 响应式工作台，支持成人版/少年版、简/繁/英、以及 `Studio / Collab / Roadshow` 实时无刷新切换。

## 2. 核心算法不变量（Core Invariants）
1. **反讨好与回音室拦截**：提案入场强制剥离创始人身份映射为 `ANON-PROP-XXXXXX`；任两席位双字切分雅卡德重合度 $\ge 0.60$ 或缺失四字段任一字段，整轮强制判废重审。
2. **Stage 0 重度拷问门禁**：`dedicatedOwner` 匹配“老板兼管 / myself part-time”或 `clarityScore < 85` 或 `maxAcceptableLossAmount <= 0` 时，`unlocked` 恒为 `false`。
3. **选股式风险裁决**：当 `maxCashDrawdownPct > 25`、`cashPaybackSafety < 35`、`orgBandwidthFit < 25` 或任一法财税技术专席 `vetoTriggered === true` 时，无视综合总分强制熔断为 `HARD_VETO_GRAVEYARD`，且 `quarterKellyPositionPct` 归零。
4. **少年版防代劳铁律**：当 `edition === 'spark'` 时，CUA 屏幕感知恒锁定为 `spark_socratic_anti_ghostwriting`，仅投射呼吸光圈坐标与苏格拉底启发式提问，严禁直接输出代写正文。

## 3. 双版本视觉设计令牌（Dual-Edition Design Tokens）
- **`ArkheOS Executive`（成人企业家版）**：深邃黑曜石画布 `#0B0F17`、面板 `#121826`、高对比钴蓝主色 `#3B82F6`，全数值开启 `tabular-nums` 等宽对齐。
- **`ArkheOS Spark`（9–12 岁少年创客版）**：清朗日光画布 `#F4F7FB`、纯白卡片 `#FFFFFF`、青碧主色 `#0D9488` 与暖琥珀提示色 `#D97706`，克制明快、绝不幼态化。
