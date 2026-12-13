// M2 对话式外壳 Playwright 端到端质检脚本。
// 覆盖四条核心路径 + blocked「换个说法重来」+ DetailDrawer 门禁打回归属回归检查。
// 运行方式：先在仓库根目录执行 `npm run build`，再执行：
//   node --disable-warning=ExperimentalWarning --test apps/workbench/e2e/m2-shell.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApp, DEFAULT_BINDINGS } from '../../server/dist/server.js';
import { Store } from '../../server/dist/store.js';
import { CassetteChannel, ChannelError, Router } from '../../../packages/seat-runtime/dist/index.js';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const staticDir = resolve(repoRoot, 'apps/workbench/dist');
const screenshotDir = process.env.E2E_SCREENSHOT_DIR ?? resolve(repoRoot, 'docs/m2-shell/screenshots');
const goldenGo = JSON.parse(readFileSync(resolve(repoRoot, 'fixtures/golden/golden-01-go.json'), 'utf8'));
const advSycophancy = JSON.parse(readFileSync(resolve(repoRoot, 'fixtures/adversarial/adv-01-sycophancy.json'), 'utf8'));

mkdirSync(screenshotDir, { recursive: true });

async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core'].filter(Boolean);
  for (const mod of candidates) {
    try {
      const m = await import(mod.startsWith('/') ? pathToFileURL(mod).href : mod);
      if (m.chromium) return m;
      if (m.default?.chromium) return m.default;
    } catch {
      /* continue */
    }
  }
  const npxRoot = join(homedir(), '.npm', '_npx');
  if (existsSync(npxRoot)) {
    for (const entry of readdirSync(npxRoot)) {
      const p = join(npxRoot, entry, 'node_modules', 'playwright', 'index.mjs');
      const cjs = join(npxRoot, entry, 'node_modules', 'playwright', 'index.js');
      for (const file of [p, cjs]) {
        if (!existsSync(file)) continue;
        try {
          const m = await import(pathToFileURL(file).href);
          if (m.chromium) return m;
          if (m.default?.chromium) return m.default;
        } catch {
          /* continue */
        }
      }
    }
  }
  throw new Error('Playwright not found. Set PLAYWRIGHT_MODULE or install playwright.');
}

async function launchBrowser() {
  const pw = await loadPlaywright();
  const chromeCandidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  const executablePath = chromeCandidates.find((p) => existsSync(p));
  return pw.chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
  });
}

/** 启动真实的 apps/server/dist/server.js 子进程（对应 npm start 启动的服务端），解析打印出的 #t=<token> 地址。 */
async function startRealServer(cassetteRelPath) {
  const workDir = mkdtempSync(join(tmpdir(), 'arkhe-e2e-real-'));
  const port = 19000 + Math.floor(Math.random() * 1000);
  const child = spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', resolve(repoRoot, 'apps/server/dist/server.js')],
    {
      cwd: workDir,
      env: {
        ...process.env,
        ARKHE_PORT: String(port),
        ARKHE_NO_OPEN: '1',
        ARKHE_CASSETTE: resolve(repoRoot, cassetteRelPath),
        ARKHE_STATIC_DIR: staticDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let out = '';
  let err = '';
  const url = await new Promise((resolveUrl, rejectUrl) => {
    const timer = setTimeout(() => rejectUrl(new Error(`Server start timeout. stdout=${out} stderr=${err}`)), 10_000);
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
      const m = out.match(/http:\/\/127\.0\.0\.1:\d+\/#t=[0-9a-f]+/);
      if (m) {
        clearTimeout(timer);
        resolveUrl(m[0]);
      }
    });
    child.stderr.on('data', (chunk) => {
      err += chunk.toString();
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Server exited early with code ${code}. stdout=${out} stderr=${err}`));
    });
  });
  const token = new URL(url).hash.slice(3);
  return {
    url,
    token,
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      child.kill('SIGTERM');
      await new Promise((r) => child.once('exit', r));
      rmSync(workDir, { recursive: true, force: true });
    },
  };
}

/** 启动可控通道的进程内服务端（复用真实 createApp + 真实 apps/workbench/dist 静态托管）。 */
async function startControlledServer(channel) {
  const token = randomBytes(16).toString('hex');
  const store = new Store(':memory:');
  const channels = new Map([['claude-cli', channel]]);
  const app = createApp({
    store,
    router: new Router(channels, DEFAULT_BINDINGS),
    token,
    staticDir,
  });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const port = app.address().port;
  const base = `http://127.0.0.1:${port}`;
  return {
    url: `${base}/#t=${token}`,
    token,
    base,
    store,
    close: () => new Promise((r) => app.close(r)),
  };
}

/** 仅通过键盘在底部输入框输入并回车（不点任何按钮）。 */
async function typeAndEnter(page, text) {
  const input = page.locator('.composer textarea');
  await input.waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('.composer textarea');
    return el && !el.disabled;
  }, undefined, { timeout: 10_000 });
  await input.fill(text);
  await input.press('Enter');
}

/** 仅用键盘走完一个点子的全部 Grill（点子 → 5 问 → 止损金额 → 责任人）。 */
async function driveGrillKeyboardOnly(page, fixture, { stopLossInput = String(fixture.stopLossCny), ownerInput = fixture.owner } = {}) {
  await typeAndEnter(page, fixture.idea);
  for (let i = 0; i < 5; i++) {
    await page.locator(`.msg.bot .meta:has-text("第 ${i + 1}/5 问")`).waitFor({ state: 'visible', timeout: 10_000 });
    await typeAndEnter(page, fixture.grillAnswers[i]);
  }
  // 等止损线确认片或追问出现
  await page.locator('.card.confirm, .msg.bot:has-text("这件事最多能亏多少钱")').first().waitFor({ state: 'visible', timeout: 10_000 });
  await typeAndEnter(page, stopLossInput);
  // 等责任人追问出现
  await page.locator('.msg.bot:has-text("这件事谁来负责？")').waitFor({ state: 'visible', timeout: 10_000 });
  await typeAndEnter(page, ownerInput);
}

async function withFailureShot(page, name, fn) {
  try {
    return await fn();
  } catch (err) {
    const shotPath = join(screenshotDir, `qa-fail-${name}.png`);
    await page.screenshot({ path: shotPath, fullPage: true }).catch(() => {});
    err.message = `${err.message}\n[screenshot] ${shotPath}`;
    throw err;
  }
}

let browser;
test.before(async () => {
  assert.ok(existsSync(join(staticDir, 'index.html')), `apps/workbench/dist 未构建：请先执行 npm run build`);
  browser = await launchBrowser();
});

test.after(async () => {
  await browser?.close();
});

test('路径 (a) & (d)：只输入不点按钮一路到裁决卡；再验证裁决卡“换个前提再推一次”', async (t) => {
  const srv = await startRealServer('fixtures/golden/golden-01-go.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().endsWith('/favicon.ico')) {
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = m.location()?.url ?? '';
    if (loc.endsWith('/favicon.ico') || (m.text().includes('404') && failedApiOrAsset.length === 0)) return;
    consoleErrors.push(m.text());
  });

  try {
    await t.test('(a) 只输入不点按钮，从点子一路到裁决卡', async () => {
      await withFailureShot(page, 'path-a-keyboard-to-verdict', async () => {
        await page.goto(srv.url, { waitUntil: 'networkidle' });
        // index.html 入口脚本应已收走 #t 存入 sessionStorage 并清掉地址栏 hash
        const authState = await page.evaluate(() => ({
          hash: location.hash,
          token: sessionStorage.getItem('arkhe.server.token'),
        }));
        assert.equal(authState.hash, '', '加载后地址栏不应残留 #t');
        assert.equal(authState.token, srv.token, 'sessionStorage 应写入服务端 token');

        await driveGrillKeyboardOnly(page, goldenGo);

        // 等待自动开跑完成并渲染裁决卡（全程未点任何按钮）
        const verdictCard = page.locator('.card.verdict');
        await verdictCard.waitFor({ state: 'visible', timeout: 15_000 });
        const verdictText = await verdictCard.textContent();
        assert.ok(verdictText?.includes('可以做'), `裁决应为“可以做”，实际：${verdictText?.slice(0, 120)}`);
        assert.ok(verdictText?.includes('不同意见'), '不同意见区块必须可见');
        assert.ok(verdictText?.includes('¥200,000') || verdictText?.includes('¥'), '裁决卡应显示止损线金额');

        // ProcessCard 出结论后应自动收起
        const processOpen = await page.locator('.card.process').evaluate((el) => el.classList.contains('open'));
        assert.equal(processOpen, false, '出裁决后 ProcessCard 应自动收起');

        assert.deepEqual(failedApiOrAsset, [], `存在非 favicon 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
        assert.deepEqual(pageErrors, [], `页面未捕获异常：${pageErrors.join('; ')}`);
        assert.deepEqual(consoleErrors, [], `控制台报错：${consoleErrors.join('; ')}`);
      });
    });

    await t.test('(d) 裁决卡上“换个前提再推一次”可用', async () => {
      await withFailureShot(page, 'path-d-rerun', async () => {
        const rerunBtn = page.locator('.card.verdict button:has-text("换个前提再推一次")');
        const btnCount = await rerunBtn.count();
        assert.ok(btnCount > 0, '裁决卡页脚缺少“换个前提再推一次”按钮（VerdictCard.tsx:133 被注释移除，且 useWorkbench.ts:87-89 隐藏了 rerun 输入框）');
        await rerunBtn.first().click();
        const input = page.locator('.composer textarea');
        await input.waitFor({ state: 'visible', timeout: 5_000 });
        assert.equal(await input.isDisabled(), false, '点击“换个前提再推一次”后输入框应可编辑');
      });
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('路径 (b)：推演中途刷新，页面恢复原状并继续跑到裁决卡', async () => {
  const tape = new CassetteChannel(goldenGo);
  let releaseCto;
  let ctoEntered;
  const ctoGate = new Promise((r) => { releaseCto = r; });
  const ctoHit = new Promise((r) => { ctoEntered = r; });
  const gatedChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.seat === 'cto') {
        ctoEntered();
        await ctoGate;
      }
      return tape.call(req, model, signal, onDelta);
    },
  };
  const srv = await startControlledServer(gatedChannel);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await withFailureShot(page, 'path-b-reload-midrun', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await driveGrillKeyboardOnly(page, goldenGo);

      // 等待推演进行到 cto 席位被 gate 卡住
      await ctoHit;
      const processCard = page.locator('.card.process');
      await processCard.waitFor({ state: 'visible', timeout: 10_000 });
      const hashBefore = await page.evaluate(() => location.hash);
      assert.match(hashBefore, /^#s=[\w-]+$/, `推演中地址栏应包含 #s=<id>，实际：${hashBefore}`);

      // 中途刷新页面（SSE 长连接活跃时不会触发 networkidle，用 domcontentloaded）
      await page.reload({ waitUntil: 'domcontentloaded' });

      const afterReload = await page.evaluate(() => ({
        hash: location.hash,
        token: sessionStorage.getItem('arkhe.server.token'),
      }));
      assert.equal(afterReload.hash, hashBefore, '刷新后应保持原会话 #s=<id>');
      assert.equal(afterReload.token, srv.token, '刷新后 sessionStorage token 应保持');

      // Grill 问答、确认片与运行中的 ProcessCard 均应恢复
      await page.locator('.card.process').waitFor({ state: 'visible', timeout: 10_000 });
      assert.equal(await page.locator('.msg.user').count(), 7, '刷新后应恢复 1 条点子 + 5 条回答 + 1 条责任人共 7 条用户消息');
      const headText = await page.locator('.card.process .p-head').textContent();
      assert.ok(headText && !headText.includes('讨论了'), `刷新时推演尚未结束，过程卡应为运行中，实际：${headText}`);
      assert.equal(await page.locator('.composer textarea').isDisabled(), true, '推演中刷新后输入框应保持禁用');

      // 放行 cto，页面应通过 SSE 自动走到裁决卡
      releaseCto();
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });
      const doneText = await page.locator('.card.process .p-head').textContent();
      assert.ok(doneText?.includes('9 位参与'), `完成后过程卡应显示 9 位参与，实际：${doneText}`);
    });
  } finally {
    releaseCto?.();
    await context.close();
    await srv.close();
  }
});

test('路径 (c)：所有通道断开时出现挂起提示条，恢复后能继续到裁决卡', async () => {
  const tape = new CassetteChannel(goldenGo);
  let down = true;
  const flakyChannel = {
    id: 'claude-cli',
    call: (req, model, signal, onDelta) =>
      down && req.seat === 'cpa'
        ? Promise.reject(new ChannelError('exit', 'network down'))
        : tape.call(req, model, signal, onDelta),
  };
  const srv = await startControlledServer(flakyChannel);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await withFailureShot(page, 'path-c-suspend-resume', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await driveGrillKeyboardOnly(page, goldenGo);

      // 出现挂起提示条 + 原因摘要 + 过程卡进入 suspended 状态
      const suspendBanner = page.locator('.suspend');
      await suspendBanner.waitFor({ state: 'visible', timeout: 10_000 });
      assert.ok((await suspendBanner.textContent())?.includes('模型通道全部断开了'));
      await page.locator('.suspend-why').waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await page.locator('.card.process').evaluate((el) => el.classList.contains('suspended')), true);
      assert.equal(await page.locator('.composer textarea').isDisabled(), true);

      // 恢复通道后点击“继续推演”
      down = false;
      await page.locator('.suspend button:has-text("继续推演")').click();

      // 挂起提示条消失，推演继续并出裁决卡
      await suspendBanner.waitFor({ state: 'detached', timeout: 15_000 });
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });

      // 展开过程卡，确认包含“暂停了 …，已继续”记录
      await page.locator('.card.process .p-head').click();
      const bodyText = await page.locator('.card.process .p-list').textContent();
      assert.ok(bodyText?.includes('已继续'), `过程卡展开后应包含恢复记录，实际：${bodyText?.slice(0, 200)}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('补充路径：blocked 条目“换个说法重来”用同一原始点子新建会话', async () => {
  const srv = await startRealServer('fixtures/golden/golden-01-go.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await withFailureShot(page, 'path-blocked-restart', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      const shortIdea = '社区宠物寄养小程序试点方案';
      await typeAndEnter(page, shortIdea);
      for (let i = 0; i < 5; i++) {
        await page.locator(`.msg.bot .meta:has-text("第 ${i + 1}/5 问")`).waitFor({ state: 'visible', timeout: 10_000 });
        await typeAndEnter(page, '短');
      }
      await page.locator('.msg.bot:has-text("这件事最多能亏多少钱")').waitFor({ state: 'visible', timeout: 10_000 });
      await typeAndEnter(page, '20000');
      await page.locator('.msg.bot:has-text("这件事谁来负责？")').waitFor({ state: 'visible', timeout: 10_000 });
      await typeAndEnter(page, '林舟');

      // 清晰度不足 → 出现 blocked 列表 + 禁用输入框 + “换个说法重来”按钮
      const restartBtn = page.locator('button:has-text("换个说法重来")');
      await restartBtn.waitFor({ state: 'visible', timeout: 10_000 });
      assert.equal(await page.locator('.composer textarea').isDisabled(), true, 'blocked 状态下输入框应禁用');
      const oldHash = await page.evaluate(() => location.hash);
      assert.match(oldHash, /^#s=[\w-]+$/);

      await restartBtn.click();

      // 切换到新会话：新 #s=<id>，同一原始点子，回到第 1/5 问且输入框恢复可输入
      await page.waitForFunction((prev) => location.hash !== prev && /^#s=[\w-]+$/.test(location.hash), oldHash, { timeout: 10_000 });
      await page.locator('.msg.bot .meta:has-text("第 1/5 问")').waitFor({ state: 'visible', timeout: 10_000 });
      const firstBubble = await page.locator('.msg.user .bubble').first().textContent();
      assert.equal(firstBubble, shortIdea, '新会话首条气泡应保留原有点子');
      assert.equal(await page.locator('.msg.user').count(), 1, '新会话应从头开始，仅有 1 条用户点子');
      assert.equal(await page.locator('.composer textarea').isDisabled(), false, '新会话输入框应恢复可输入');
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('质检回归：DetailDrawer 重写备注只归属被打回的席位，不串到其他席位', async () => {
  const srv = await startRealServer('fixtures/adversarial/adv-01-sycophancy.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await withFailureShot(page, 'drawer-rejects-attribution', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await driveGrillKeyboardOnly(page, advSycophancy);
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });

      // 展开过程卡，找到“回复不完整，已让他重写”提示对应的席位
      await page.locator('.card.process .p-head').click();
      const rewriteSys = page.locator('.card.process .sys:has-text("回复不完整")').first();
      await rewriteSys.waitFor({ state: 'visible', timeout: 5_000 });
      const rewriteText = (await rewriteSys.textContent()) ?? '';
      const seatMatch = /^(.+?)第 \d+ 次回复不完整/.exec(rewriteText.trim());
      assert.ok(seatMatch, `未解析出重写席位名：${rewriteText}`);
      const rewrittenSeatName = seatMatch[1];

      // 1) 点被打回重写的席位本身：抽屉里应该有“第 1 次回复不完整”备注
      await page.locator(`.card.process button.seat:has-text("${rewrittenSeatName}")`).first().click();
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      const ownDrawerText = (await page.locator('aside.drawer .d-body').textContent()) ?? '';
      assert.ok(
        ownDrawerText.includes('回复不完整'),
        `被打回席位「${rewrittenSeatName}」抽屉缺少重写原因（useWorkbench.ts:419-435 在遇到该席位行时提前 return，漏掉了排在后面的 rewrite 备注）`,
      );

      // 2) 点排在最后的席位（例如 CTO）：若未被重写，不应串入其他席位的重写原因
      await page.locator('.card.process button.seat').last().click();
      const lastDrawerText = (await page.locator('aside.drawer .d-body').textContent()) ?? '';
      const lastTitle = (await page.locator('aside.drawer .d-head .t').textContent()) ?? '';
      if (lastTitle !== rewrittenSeatName) {
        assert.ok(
          !lastDrawerText.includes('回复不完整'),
          `未被重写的席位「${lastTitle}」抽屉错误展示了「${rewrittenSeatName}」的重写原因（useWorkbench.ts:421 未按 entry.seat 过滤）`,
        );
      }
    });
  } finally {
    await context.close();
    await srv.close();
  }
});
