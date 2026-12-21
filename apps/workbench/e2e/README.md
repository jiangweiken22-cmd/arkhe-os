# M2 对话式外壳 Playwright 端到端测试

覆盖四条核心验收路径与补充质检用例：

- **路径 (a)**：只用键盘输入回车、不点任何按钮，从点子一路走到裁决卡（启动真实 `apps/server/dist/server.js`，`ARKHE_CASSETTE=fixtures/golden/golden-01-go.json`）
- **路径 (b)**：推演中途刷新页面（gate 卡住 `cto`），验证 `#s=<id>`、Grill 历史与运行中过程卡恢复原状并继续走到裁决卡
- **路径 (c)**：全通道故障出现挂起提示条，恢复通道后点击“继续推演”完成裁决
- **路径 (d)**：裁决卡上“换个前提再推一次”可用
- **补充路径**：`blocked` 条目点击“换个说法重来”用同一原始点子新建会话
- **质检回归**：`DetailDrawer` 门禁打回备注归属校验（`adv-01-sycophancy`）

## 运行方式

先在仓库根目录构建全部 workspace：

```bash
npm run build
```

再执行测试：

```bash
node --disable-warning=ExperimentalWarning --test apps/workbench/e2e/m2-shell.e2e.mjs
```

环境变量（可选）：

- `PLAYWRIGHT_MODULE`：指定 `playwright` / `playwright-core` 模块路径（未设置时自动尝试本地依赖与 `~/.npm/_npx` 缓存）
- `CHROME_PATH`：指定 Chrome / Chromium 可执行文件路径（macOS 默认回退到 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`）
- `E2E_SCREENSHOT_DIR`：失败截图输出目录（默认写入系统临时目录 `arkhe-e2e-screenshots`）
