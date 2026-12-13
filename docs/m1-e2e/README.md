# M1 真实端到端记录（2026-12-13）

服务端：`apps/server`，不设 `ARKHE_CASSETTE`，通道为真实 `claude-cli`（`claude-opus-5-5`）+ `dsh`（`127.0.0.1:8326`）。
驱动脚本：`scripts/e2e-real.mjs`。`seat.delta` 不落库，文件里只记条数；其余 SSE 事件按原 id 写入 `*.events.ndjson`。

点子：社区自习室工作日白天推出“远程办公工位”月卡（executive / zh-CN），止损线 20000 元，责任人“林舟，自习室店长”。

## real-01：正常链路

- 文件：`real-01.grill.json`、`real-01.events.ndjson`（27 个事件）、`real-01.verdict.json`、`real-01.audit.json`
- 路径：grilling → anonymizing → decomposing → deliberating → veto_review → scoring → summarizing → issued
- 9 个席位全部经 `claude-cli` 真实调用，单次 17–52 秒；`cost_analyst` 第一次被门禁打回（“cash 的 optimistic/base/pessimistic 各需 12 个数字”），重写后通过。
- 裁决：`watch`，量化分 55.3（regime `cash_cow`），1 轮，21 条锁定预测，snapshotHash `c4edd9bd308e…`

## fault-01：通道故障 → 挂起 → 恢复

- 故障注入：启动服务端时把 `claude` 移出 PATH（`spawn claude ENOENT`）。DSH 8326 网关在整个测试期间本来就没有监听（DSH 启动日志记录 `[openai-gateway] 启动失败 127.0.0.1:8326：listen EADDRINUSE`），所以两个通道同时不可用。
- 事件 4：`channel.degraded`，`from: claude-cli`，`to: null`，reason `claude-cli: spawn claude ENOENT; dsh: dsh: fetch failed`
- 事件 5：会话转 `suspended`，没有把后面的席位记成缺席。
- 恢复 PATH 重启服务端，`POST /resume` 后从事件 6 续跑到事件 31，裁决 `watch`，量化分 52.0。

## 没覆盖到的

- **claude-cli → dsh 的单通道降级（`to: "dsh"`）没有录到**，因为 DSH 8326 网关没有起来。这条路径目前只有 `apps/server/src/server.test.ts` 里的回放测试覆盖。网关恢复后重跑：先断 `claude-cli`，确认 `channel.degraded.to === "dsh"` 且会话能出裁决。
- real-01 的 `dissents` 里有一条 `intl_trade_legal` 的“未触碰红线、不行使否决”，看起来是正常意见被归成了异议，值得在 orchestrator 里查一下归类规则。

## workbench 实时面板验收（`apps/workbench/src/LivePanel.tsx`）

截图：`workbench-live-panel.jpg`。浏览器：chrome-devtools 驱动的真实 Chrome，页面 `http://127.0.0.1:5178`。

- 回放服务端（`ARKHE_CASSETTE=golden-01-go.json`）：面板里依次完成创建会话、5 道 Grill Me 题，清晰度到 100%，开始推演，共 27 条事件，裁决为“放行”。席位面板的自选模型随会话一起提交：`hrd` 主模型选的是 deepseek-flash，回放里没有 dsh 通道，所以降级到 claude-cli，同样的降级也出现在 CTO（gemini-4-neon）和总管（gemini-carbon-max）上。
- 真实服务端，`claude` 移出 PATH：事件为 `CEO 战略官: claude-cli → 全部通道不可用`，状态转 `suspended`，面板出现“恢复推演”按钮。
- 恢复 PATH 重启服务端，在面板里换上新令牌后点击“恢复推演”：真实 claude-cli 跑完全部席位，共 33 条事件，裁决为“观察”，量化分 46.0，22 条预测。
- 成人版、少年版各三种语言共 6 套文案逐一切换核对过，控制台没有错误。
