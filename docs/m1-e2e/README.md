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
