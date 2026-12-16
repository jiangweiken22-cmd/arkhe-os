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
const m19Equity = JSON.parse(readFileSync(resolve(repoRoot, 'fixtures/m19/m19-equity-open.json'), 'utf8'));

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

/** 空状态下切到「立项深度评估」模式（验证既有 13 条 5 问立项回归路径）。 */
async function selectBusinessPitchMode(page) {
  const tab = page.locator('.empty-mode-switch [data-mode="business_pitch"]');
  await tab.waitFor({ state: 'visible', timeout: 10_000 });
  await tab.click();
}

/** 仅用键盘走完一个点子的全部 Grill（点子 → 5 问 → 止损金额 → 责任人）。 */
async function driveGrillKeyboardOnly(page, fixture, { stopLossInput = String(fixture.stopLossCny), ownerInput = fixture.owner } = {}) {
  const modeTab = page.locator('.empty-mode-switch [data-mode="business_pitch"]');
  if (await modeTab.isVisible().catch(() => false)) {
    await modeTab.click();
  }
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

function isOptionalStatus404(res) {
  if (res.status() !== 404) return false;
  const pathname = new URL(res.url()).pathname;
  return pathname === '/api/rsi/status' || pathname === '/api/orcad/status';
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
  let sawOptionalRsi404 = false;
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptionalRsi404 = true;
        return;
      }
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptionalRsi404 && m.text().includes('status of 404 (Not Found)')) return;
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
        assert.ok(verdictText?.includes('核心交锋与最大分歧'), 'M1.8 裁决卡首屏应置顶核心交锋与最大分歧');
        assert.ok(verdictText?.includes('接下来 48 小时最该先验证的一件事'), 'M1.8 裁决卡首屏应置顶 48 小时验证行动卡');
        assert.ok(verdictText?.includes('什么情况下结论会反转'), 'M1.8 裁决卡首屏应直显翻转条件');
        assert.ok(verdictText?.includes('不同意见'), '不同意见区块必须可见');
        assert.ok(verdictText?.includes('¥200,000') || verdictText?.includes('¥'), '裁决卡应显示止损上限金额');
        assert.equal(await verdictCard.locator('.nums').count(), 0, 'M1.8 裁决卡首屏不应再放分心大号评分数字行');

        // 审计页签仍可打开，但界面不再出现任何评分卡，也不露裸英文枚举
        await page.locator('aside.drawer [data-tab="audit"]').click();
        const auditText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
        assert.ok(
          auditText.includes('止损上限') && auditText.includes('建议投入上限'),
          `审计页签应保留止损上限与建议投入上限，实际：${auditText.slice(0, 200)}`,
        );
        assert.ok(
          !auditText.includes('综合参考分') && !auditText.includes('/ 100'),
          `审计页不应再出现评分卡：${auditText.slice(0, 200)}`,
        );
        assert.ok(
          !/cash_cow|power_law|blitz|internal_efficiency/.test(auditText),
          `审计页不应露出裸英文评分体系枚举：${auditText.slice(0, 200)}`,
        );
        assert.ok(
          !/战略夏普|凯利仓位|1\/4 凯利/.test(auditText),
          `审计页屏幕视图不应展示战略夏普或凯利仓位：${auditText.slice(0, 200)}`,
        );

        // ProcessCard 出结论后应自动收起
        const processOpen = await page.locator('.card.process').evaluate((el) => el.classList.contains('open'));
        assert.equal(processOpen, false, '出裁决后 ProcessCard 应自动收起');

        // 裁决卡“导出”应前端直接下载 Markdown（含思考决策包、Mermaid 脑图与完整审计）
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.locator('.card.verdict button:has-text("导出")').click(),
        ]);
        assert.match(download.suggestedFilename(), /\.md$/, `导出文件名应为 .md，实际：${download.suggestedFilename()}`);
        const mdPath = await download.path();
        assert.ok(mdPath, '应成功生成本地下载文件');
        const mdContent = readFileSync(mdPath, 'utf8');
        assert.ok(mdContent.includes('# 源策推演报告'), '导出 Markdown 应包含标题');
        assert.ok(
          mdContent.includes('战略夏普') && mdContent.includes('凯利仓位'),
          '导出的 Markdown 审计报告应保留战略夏普与凯利仓位',
        );
        assert.ok(mdContent.includes('## 裁决结论'), '导出 Markdown 应包含裁决结论');
        assert.ok(mdContent.includes('```mermaid'), '导出 Markdown 应内嵌 Mermaid 决策脑图');
        assert.ok(mdContent.includes('## 完整审计'), '导出 Markdown 应包含完整审计');
        assert.ok(mdContent.includes('快照哈希'), '导出 Markdown 应包含原始快照哈希');

        assert.deepEqual(failedApiOrAsset, [], `存在 4xx/5xx 请求（含 favicon）：${failedApiOrAsset.join('; ')}`);
        assert.deepEqual(pageErrors, [], `页面未捕获异常：${pageErrors.join('; ')}`);
        assert.deepEqual(consoleErrors, [], `控制台报错：${consoleErrors.join('; ')}`);
      });
    });

    await t.test('(d) 裁决卡上“换个前提再推一次”可用并能重推到新裁决', async () => {
      await withFailureShot(page, 'path-d-rerun', async () => {
        const oldHash = await page.evaluate(() => location.hash);
        assert.match(oldHash, /^#s=[\w-]+$/);

        const rerunBtn = page.locator('.card.verdict button:has-text("换个前提再推一次")');
        const btnCount = await rerunBtn.count();
        assert.ok(btnCount > 0, '裁决卡页脚缺少“换个前提再推一次”按钮');
        await rerunBtn.first().click();

        const input = page.locator('.composer textarea');
        await input.waitFor({ state: 'visible', timeout: 5_000 });
        assert.equal(await input.isDisabled(), false, '点击“换个前提再推一次”后输入框应可编辑');
        const prefillState = await page.evaluate(() => {
          const el = document.querySelector('.composer textarea');
          if (!el) return null;
          return {
            value: el.value,
            focused: document.activeElement === el,
            start: el.selectionStart,
            end: el.selectionEnd,
          };
        });
        const expectedPrefill = '和上次一样，只是……';
        assert.deepEqual(
          prefillState,
          { value: expectedPrefill, focused: true, start: expectedPrefill.length, end: expectedPrefill.length },
          `预填与光标状态不符：${JSON.stringify(prefillState)}`,
        );

        const extraPremise = '把首批楼宇试点从三家扩大到五家';
        await page.keyboard.type(extraPremise);
        await page.keyboard.press('Enter');

        // 应切换到新会话并自动运行出新裁决
        await page.waitForFunction(
          (prev) => location.hash !== prev && /^#s=[\w-]+$/.test(location.hash),
          oldHash,
          { timeout: 10_000 },
        );
        await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });
        const firstBubble = (await page.locator('.msg.user .bubble').first().textContent()) ?? '';
        assert.ok(firstBubble.includes(goldenGo.idea), '重推新会话应保留原有点子');
        assert.ok(firstBubble.includes(extraPremise), '重推新会话应包含补充的新前提');
        assert.deepEqual(failedApiOrAsset, [], `重推后存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
        assert.deepEqual(pageErrors, [], `重推后页面未捕获异常：${pageErrors.join('; ')}`);
        assert.deepEqual(consoleErrors, [], `重推后控制台报错：${consoleErrors.join('; ')}`);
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
      assert.equal(await page.locator('.composer textarea').isDisabled(), false, 'M1.9 推演中刷新后底部输入框应保持可用以支持中途插话');
      const runningPh = (await page.locator('.composer textarea').getAttribute('placeholder')) ?? '';
      assert.ok(runningPh.includes('想插一句'), `推演中输入框占位提示应引导中途插话，实际：${runningPh}`);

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

      // 出现挂起提示条 + 白话原因摘要 + 过程卡进入 suspended 状态 + 侧栏状态点同步为 suspended
      const suspendBanner = page.locator('.suspend');
      await suspendBanner.waitFor({ state: 'visible', timeout: 10_000 });
      assert.ok((await suspendBanner.textContent())?.includes('模型通道全部断开了'));
      const suspendWhy = page.locator('.suspend-why');
      await suspendWhy.waitFor({ state: 'visible', timeout: 5_000 });
      const whyText = (await suspendWhy.textContent()) ?? '';
      assert.ok(
        whyText.includes('本机模型通道暂时连不上'),
        `挂起横幅应展示白话原因，实际：${whyText}`,
      );
      await page.locator('.sidebar .item.on .dot.suspended').waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await page.locator('.card.process').evaluate((el) => el.classList.contains('suspended')), true);
      assert.equal(await page.locator('.composer textarea').isDisabled(), true);

      // 恢复通道后点击“继续推演”
      down = false;
      await page.locator('.suspend button:has-text("继续推演")').click();

      // 挂起提示条消失，侧栏状态点离开 suspended，推演继续并出裁决卡
      await suspendBanner.waitFor({ state: 'detached', timeout: 15_000 });
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });
      assert.equal(await page.locator('.sidebar .item.on .dot.suspended').count(), 0, '恢复并出裁决后侧栏状态点不应停留在 suspended');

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
      await selectBusinessPitchMode(page);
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

      // 清晰度不足 → 出现白话 blocked 列表 + 禁用输入框 + “换个说法重来”按钮
      const restartBtn = page.locator('button:has-text("换个说法重来")');
      await restartBtn.waitFor({ state: 'visible', timeout: 10_000 });
      const blockedText = (await page.locator('.msg.bot ul').last().textContent()) ?? '';
      assert.ok(blockedText.includes('关键信息还差一些'), `blocked 应展示白话原因，实际：${blockedText}`);
      assert.ok(!blockedText.includes('准入红线'), `blocked 默认视图不应露出内部术语：${blockedText}`);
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

test('质检回归：止损确认片“改一下”支持中文金额，且责任人重问提示使用白话', async () => {
  const srv = await startRealServer('fixtures/golden/golden-01-go.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await withFailureShot(page, 'confirm-chip-cn-amount', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await selectBusinessPitchMode(page);
      await typeAndEnter(page, goldenGo.idea);
      for (let i = 0; i < 5; i++) {
        await page.locator(`.msg.bot .meta:has-text("第 ${i + 1}/5 问")`).waitFor({ state: 'visible', timeout: 10_000 });
        await typeAndEnter(page, goldenGo.grillAnswers[i]);
      }

      // 确认片出现 → 点“改一下” → 输入“两万五”回车确认 → 应识别为 ¥25,000
      const editBtn = page.locator('.card.confirm button:has-text("改一下")');
      await editBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await editBtn.click();
      const chipInput = page.locator('.card.confirm input[type="text"]');
      await chipInput.waitFor({ state: 'visible', timeout: 5_000 });
      await chipInput.fill('两万五');
      await chipInput.press('Enter');

      await page.locator('.card.confirm .big:has-text("¥25,000")').waitFor({ state: 'visible', timeout: 10_000 });
      await page.locator('.card.confirm .ok:has-text("已确认")').waitFor({ state: 'visible', timeout: 5_000 });

      // 责任人填“老板兼管” → 应收到白话重问提示而非“脱产盯盘的一号位责任人”
      await page.locator('.msg.bot:has-text("这件事谁来负责？")').waitFor({ state: 'visible', timeout: 10_000 });
      await typeAndEnter(page, '老板兼管');
      const retryMsg = page.locator('.msg.bot:has-text("请填一个具体姓名")');
      await retryMsg.waitFor({ state: 'visible', timeout: 10_000 });
      const retryText = (await retryMsg.textContent()) ?? '';
      assert.ok(!retryText.includes('脱产盯盘'), `责任人重问默认视图不应露出内部术语：${retryText}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 9（M1.5+ 常驻右侧栏与账本 SVG 专项）：1440 常驻、三页签动态显现、SVG 账本、Esc/返回、⌘./Ctrl+. 与 1280 浮层降级', async () => {
  const srv = await startRealServer('fixtures/golden/golden-01-go.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  let sawOptionalRsi404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptionalRsi404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptionalRsi404 = true;
        return;
      }
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await withFailureShot(page, 'm15-right-panel-ledger', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });

      // 1) 空状态右栏默认隐藏
      const emptyClosed = await page.locator('aside.drawer').evaluate((el) => el.classList.contains('closed'));
      assert.equal(emptyClosed, true, '空状态下右侧栏应默认隐藏');

      // 2) 走完 Grill 并开跑，1440×900 下自动展开常驻并默认激活「席位」页签
      await driveGrillKeyboardOnly(page, goldenGo);
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });

      const seatsTabSelected = await page.locator('aside.drawer [data-tab="seats"]').getAttribute('aria-selected');
      assert.equal(seatsTabSelected, 'true', '出裁决后默认应激活「席位」页签');

      // 3) mode='off' 时显示「席位 / 脑图 / 账本 / 审计」四页签，「人群」页签绝不出现
      assert.equal(await page.locator('aside.drawer [data-tab="seats"]').count(), 1);
      assert.equal(await page.locator('aside.drawer [data-tab="map"]').count(), 1);
      assert.equal(await page.locator('aside.drawer [data-tab="ledger"]').count(), 1);
      assert.equal(await page.locator('aside.drawer [data-tab="audit"]').count(), 1);
      assert.equal(await page.locator('aside.drawer [data-tab="audience"]').count(), 0, '未开人群模拟时不应渲染「人群」页签');

      // 4) 切到「账本」：断言三格 tabular-nums 与纯手写 SVG 曲线（<svg> / <path>）
      await page.locator('aside.drawer [data-tab="ledger"]').click();
      await page.locator('aside.drawer svg.ledger-svg').waitFor({ state: 'visible', timeout: 5_000 });
      const kpiCount = await page.locator('aside.drawer .rp-kpis .rp-kpi-val.num').count();
      assert.equal(kpiCount, 3, '账本顶部应有 3 格 tabular-nums 指标');
      const pathCount = await page.locator('aside.drawer svg.ledger-svg path').count();
      assert.ok(pathCount >= 2, `SVG 账本应渲染区间色带与基准曲线，实际 path 数量：${pathCount}`);

      // 5) 切回「席位」点某席位进详情模式 → 点 ‹ 返回 → 再进详情按 Esc 退回页签
      await page.locator('aside.drawer [data-tab="seats"]').click();
      await page.locator('aside.drawer button.rp-seat-row').first().click();
      await page.locator('aside.drawer .rp-back').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer .rp-back').click();
      await page.locator('aside.drawer [data-tab="seats"]').waitFor({ state: 'visible', timeout: 5_000 });

      await page.locator('aside.drawer button.rp-seat-row').first().click();
      await page.locator('aside.drawer .rp-back').waitFor({ state: 'visible', timeout: 5_000 });
      await page.keyboard.press('Escape');
      await page.locator('aside.drawer [data-tab="seats"]').waitFor({ state: 'visible', timeout: 5_000 });
      const stillOpenAfterEsc = await page.locator('aside.drawer').evaluate((el) => !el.classList.contains('closed'));
      assert.equal(stillOpenAfterEsc, true, '1440px 下按 Esc 应退回页签并保持常驻右栏展开');

      // 6) 快捷键 Ctrl+. 收起与展开右栏
      await page.keyboard.press('Control+.');
      const collapsed = await page.locator('aside.drawer').evaluate((el) => el.classList.contains('closed'));
      assert.equal(collapsed, true, '按 Ctrl+. 应收起右侧栏');
      await page.keyboard.press('Control+.');
      const reopened = await page.locator('aside.drawer').evaluate((el) => !el.classList.contains('closed'));
      assert.equal(reopened, true, '再次按 Ctrl+. 应重新展开右侧栏');

      // 7) 切到 1100×800（<1180px）验证浮层抽屉降级（position: fixed + scrim）
      await page.setViewportSize({ width: 1100, height: 800 });
      await page.locator('.topbar .rp-toggle-btn').click();
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      const overlayStyle = await page.locator('aside.drawer').evaluate((el) => {
        const cs = getComputedStyle(el);
        return { position: cs.position, boxShadow: cs.boxShadow };
      });
      assert.equal(overlayStyle.position, 'fixed', '1100×800 下右栏应降级为 fixed 浮层抽屉');
      assert.notEqual(overlayStyle.boxShadow, 'none', '1100×800 浮层抽屉应有阴影');
      assert.equal(await page.locator('.scrim').count(), 1, '1100×800 展开抽屉应出现遮罩');
      await page.keyboard.press('Escape');
      const closedOnNarrow = await page.locator('aside.drawer').evaluate((el) => el.classList.contains('closed'));
      assert.equal(closedOnNarrow, true, '窄屏按 Esc 应关闭浮层抽屉');

      assert.deepEqual(failedApiOrAsset, [], `存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `控制台报错：${consoleErrors.join('; ')}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 10（M1.7 列席顾问模板 + 目标人群模拟全链路）：预设模板保存、零表单人群开启、列席与人群页签渲染', async () => {
  const srv = await startRealServer('fixtures/golden/golden-01-go.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  let sawOptionalRsi404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptionalRsi404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptionalRsi404 = true;
        return;
      }
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await withFailureShot(page, 'm17-guests-and-audience', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });

      // 1) 输入点子并答完 5 问（绝无第 6 问）
      await selectBusinessPitchMode(page);
      await typeAndEnter(page, goldenGo.idea);
      for (let i = 0; i < 5; i++) {
        await page.locator(`.msg.bot .meta:has-text("第 ${i + 1}/5 问")`).waitFor({ state: 'visible', timeout: 10_000 });
        await typeAndEnter(page, goldenGo.grillAnswers[i]);
      }

      // 2) 点开「班子与列席」套用「新品定价组」模板并保存
      await page.locator('.topbar button:has-text("班子与列席")').click();
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer button.rp-preset-btn:has-text("新品定价组")').click();

      // 人设卡默认只留「贴几句他的原话」一个输入框，五层字段折叠在「展开微调详情」里
      await page.locator('aside.drawer button.rp-adv-toggle:has-text("微调关注点")').click();
      await page.locator('aside.drawer .rp-guest-card').first().waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(
        await page.locator('aside.drawer .rp-guest-card input, aside.drawer .rp-guest-card textarea').count(),
        1,
        '人设卡默认只应保留「贴几句他的原话」一个输入框',
      );
      assert.equal(
        await page.locator('aside.drawer .rp-guest-card .rp-persona-fields').count(),
        0,
        '五层人设字段默认应折叠不展示',
      );
      await page.locator('aside.drawer .rp-guest-card button:has-text("展开微调详情")').click();
      assert.equal(
        await page.locator('aside.drawer .rp-guest-card .rp-persona-fields input').count(),
        5,
        '主动点开「展开微调详情」后才显示 5 个可编辑人设字段',
      );

      await page.locator('aside.drawer button:has-text("保存班子配置")').click();
      await page.locator('.topbar button:has-text("班子与列席 · +1")').waitFor({ state: 'visible', timeout: 5_000 });

      // 3) 零表单目标人群模拟确认片：点击口语胶囊开启草稿 → 确认开启 simulate
      const audOpenBtn = page.locator('.aud-chip button:has-text("开启客户探风")');
      await audOpenBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await audOpenBtn.click();
      await page.locator('.aud-chip .rp-est-tag:has-text("估算")').first().waitFor({ state: 'visible', timeout: 10_000 });
      await page.locator('.aud-chip button:has-text("确认开启人群模拟")').click();
      await page.locator('.aud-chip:has-text("已开启")').waitFor({ state: 'visible', timeout: 10_000 });

      // 4) 确认止损线与责任人 → 点「开始推演」
      await page.locator('.card.confirm, .msg.bot:has-text("这件事最多能亏多少钱")').first().waitFor({ state: 'visible', timeout: 10_000 });
      await typeAndEnter(page, String(goldenGo.stopLossCny));
      await page.locator('.msg.bot:has-text("这件事谁来负责？")').waitFor({ state: 'visible', timeout: 10_000 });
      await typeAndEnter(page, goldenGo.owner);

      const startBtn = page.locator('.msg.bot button:has-text("开始推演")');
      await startBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await startBtn.click();

      // 5) 等裁决完结，验证右侧栏「人群」页签动态点亮并展示模拟免责、意愿区间与白话划算价格带
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 20_000 });
      const audTab = page.locator('aside.drawer [data-tab="audience"]');
      await audTab.waitFor({ state: 'visible', timeout: 10_000 });
      await audTab.click();
      const audBodyText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(audBodyText.includes('模拟，非实证'), `人群页签应包含「模拟，非实证」提示，实际：${audBodyText.slice(0, 120)}`);
      assert.ok(audBodyText.includes('折算购买意愿区间') && audBodyText.includes('%'), '人群页签应展示购买意愿区间');
      assert.ok(audBodyText.includes('客户觉得划算的价格带') && audBodyText.includes('最优价格点'), '人群页签应以白话展示客户觉得划算的价格带');
      assert.ok(!audBodyText.includes('Van Westendorp'), '默认人群页签不应露出 Van Westendorp 学术术语');

      // 6) 测试校准小入口：提交真实小测试数据，刷新校准提示
      await page.locator('aside.drawer button:has-text("用真实小测试结果校准预测")').click();
      await page.locator('aside.drawer button:has-text("更新校准参考")').click();
      await page.locator('aside.drawer .rp-notice:has-text("已用真实数据校准")').waitFor({ state: 'visible', timeout: 5_000 });

      // 7) 切到「席位」页签：验证「列席」分组、列席名与「风格模拟，非本人观点」标记
      await page.locator('aside.drawer [data-tab="seats"]').click();
      const seatsText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(seatsText.includes('列席（1）'), `席位页签应显示列席分组，实际：${seatsText.slice(0, 200)}`);
      assert.ok(seatsText.includes('消费品定价专家'), '席位页签应显示列席顾问名称');
      assert.ok(seatsText.includes('风格模拟，非本人观点'), '列席顾问应显示「风格模拟，非本人观点」标记');

      // 点击列席行进入详情视图
      await page.locator('aside.drawer button.rp-seat-row:has-text("消费品定价专家")').click();
      const detailText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(detailText.includes('风格模拟，非本人观点'), '列席详情页应展示风格模拟标记');

      assert.deepEqual(failedApiOrAsset, [], `存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `控制台报错：${consoleErrors.join('; ')}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 11（M1.8 零学习成本首屏胶囊 + 决策脑图回溯原话 + 团队盲投分歧标记 + 反滑跪追问 + Mermaid 报告导出）', async () => {
  const srv = await startRealServer('fixtures/golden/golden-01-go.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  let sawOptionalRsi404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptionalRsi404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptionalRsi404 = true;
        return;
      }
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await withFailureShot(page, 'm18-decision-map-and-challenge', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });

      // 1) 立项模式首屏 3 个一键示例胶囊可见，点击直接填入输入框
      await selectBusinessPitchMode(page);
      const exampleBtns = page.locator('.examples .ex');
      assert.equal(await exampleBtns.count(), 3, '空状态应展示 3 个一键示例胶囊');
      await exampleBtns.first().click();
      const prefilled = await page.locator('.composer textarea').inputValue();
      assert.ok(prefilled.includes('自习室'), `点击首屏示例胶囊应直接填入输入框，实际：${prefilled}`);

      // 2) 使用标准夹具走完 Grill 到裁决卡
      await driveGrillKeyboardOnly(page, goldenGo);
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });

      // 3) 点裁决卡「查看决策脑图」打开脑图页签，验证手写 SVG 与四维度分支
      await page.locator('.card.verdict button:has-text("查看决策脑图")').click();
      await page.locator('aside.drawer svg.dmap-svg').waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await page.locator('aside.drawer .dmap-branch').count(), 4, '决策脑图应包含 4 个思考维度分支');

      // 4) 记一笔团队真人反对看法 → 立即触发「⚡ 三方分歧焦点」标记
      await page.locator('aside.drawer button:has-text("记一笔队友/合伙人看法")').click();
      assert.deepEqual(
        await page.locator('aside.drawer .dmap-stance-group [role="radio"]').allTextContents(),
        ['支持', '有条件', '反对'],
        '记一笔队友看法应只放「支持 / 有条件 / 反对」3 个立场按钮',
      );
      assert.equal(
        await page.locator('aside.drawer select[aria-label="对照维度"]').count(),
        0,
        '记一笔队友看法不应再有维度下拉框',
      );
      assert.ok(
        (await page.locator('aside.drawer .dmap-human-form').textContent())?.includes('维度不用选'),
        '应提示维度由系统自动归入',
      );
      await page.locator('aside.drawer [role="radio"]:has-text("反对")').click();
      await page.locator('aside.drawer input[aria-label="一句话看法"]').fill('一线客户实际客单价撑不起这个投入');
      assert.equal(
        await page.locator('aside.drawer button:has-text("记入对照")').isEnabled(),
        true,
        '不填姓名只写一句话即可提交（默认记为“队友”）',
      );
      await page.locator('aside.drawer input[aria-label="队友或合伙人姓名"]').fill('合伙人老周');
      await page.locator('aside.drawer button:has-text("记入对照")').click();
      await page.locator('aside.drawer .dmap-conflict-badge:has-text("三方分歧焦点")').first().waitFor({ state: 'visible', timeout: 5_000 });

      // 5) 点击脑图中任意席位主张节点 → 直达右侧席位原话详情 → 点「追问这位顾问」体验不滑跪交锋 → 按 Esc 退回脑图
      await page.locator('aside.drawer button.dmap-node-btn').first().click();
      await page.locator('aside.drawer .rp-back').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer button.challenge-btn:has-text("追问这位顾问")').click();
      await page.locator('aside.drawer .challenge-box input').first().fill('我觉得这个顾虑太保守了，直接干就行');
      await page.locator('aside.drawer .challenge-box button:has-text("提交追问")').click();
      await page.locator('aside.drawer .challenge-log:has-text("维持原判断")').waitFor({ state: 'visible', timeout: 5_000 });

      await page.keyboard.press('Escape');
      await page.locator('aside.drawer svg.dmap-svg').waitFor({ state: 'visible', timeout: 5_000 });

      // 6) 导出《思考辅助决策包》Markdown，确认内嵌 mermaid mindmap、团队真人对照与 48h 行动卡
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('.card.verdict button:has-text("导出")').click(),
      ]);
      const mdPath = await download.path();
      assert.ok(mdPath, '应成功生成 Markdown 导出文件');
      const mdContent = readFileSync(mdPath, 'utf8');
      assert.ok(mdContent.includes('```mermaid\nmindmap'), '导出 Markdown 应内嵌 mermaid mindmap 代码块');
      assert.ok(mdContent.includes('合伙人老周'), '导出 Markdown 应包含团队真人盲投对照');
      assert.ok(mdContent.includes('接下来 48 小时最该先验证的一件事'), '导出 Markdown 应包含 48 小时最小验证行动卡');
      assert.ok(mdContent.includes('复盘思考笔记'), '导出 Markdown 应包含复盘思考笔记留白区');

      assert.deepEqual(failedApiOrAsset, [], `存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `控制台报错：${consoleErrors.join('; ')}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 12（M1.8 账本 What-If 假设滑块实时重算 SVG 现金流与止损触线提示 + 浅色/深色双主题切换零报错）', async () => {
  const srv = await startRealServer('fixtures/golden/golden-01-go.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  let sawOptionalRsi404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptionalRsi404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptionalRsi404 = true;
        return;
      }
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await withFailureShot(page, 'm18-whatif-sandbox-and-theme', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await driveGrillKeyboardOnly(page, goldenGo);
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });

      // 1) 从裁决卡「拨动财务沙盘」直达账本页签
      await page.locator('.card.verdict button:has-text("拨动财务沙盘")').click();
      await page.locator('aside.drawer svg.ledger-svg').waitFor({ state: 'visible', timeout: 5_000 });
      const ledgerText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(
        !ledgerText.includes('综合参考分') && !ledgerText.includes('/ 100'),
        `账本页签不应再出现评分卡：${ledgerText.slice(0, 200)}`,
      );

      const kpiLocator = page.locator('aside.drawer .rp-kpis .rp-kpi-val.num').first();
      const basePathLocator = page.locator('aside.drawer svg.ledger-svg path').nth(3);
      const initialKpi = (await kpiLocator.textContent()) ?? '';
      const initialD = (await basePathLocator.getAttribute('d')) ?? '';

      // 2) 拖动收入滑块至 -40%、成本滑块至 +30%，验证 KPI、SVG 路径与动态止损提示实时更新
      const revSlider = page.locator('aside.drawer input[aria-label="如果实际收入变化"]');
      const costSlider = page.locator('aside.drawer input[aria-label="如果成本超出/节约"]');
      await revSlider.fill('-40');
      await costSlider.fill('30');

      const stressedKpi = (await kpiLocator.textContent()) ?? '';
      const stressedD = (await basePathLocator.getAttribute('d')) ?? '';
      const statusText = (await page.locator('aside.drawer .rp-sandbox-status').textContent()) ?? '';
      assert.notEqual(stressedKpi, initialKpi, '拖动 What-If 滑块后基准累计 KPI 应实时重算');
      assert.notEqual(stressedD, initialD, '拖动 What-If 滑块后 SVG 现金流曲线路径应实时重绘');
      assert.ok(
        statusText.includes('按此假设，悲观情况'),
        `应实时展示动态止损触线提示，实际：${statusText}`,
      );

      // 3) 点「恢复默认」回到完全一致的基准值
      await page.locator('aside.drawer .rp-sandbox button:has-text("恢复默认")').click();
      assert.equal((await kpiLocator.textContent()) ?? '', initialKpi, '恢复默认后 KPI 应精确回到原始基准值');
      assert.equal((await basePathLocator.getAttribute('d')) ?? '', initialD, '恢复默认后 SVG 路径应精确回到原始基准值');

      // 4) 浅色 / 深色双主题切换验证零报错
      const themeBefore = await page.evaluate(() => document.documentElement.dataset.theme);
      await page.locator('.topbar button[aria-label*="主题"]').click();
      const themeMid = await page.evaluate(() => document.documentElement.dataset.theme);
      assert.notEqual(themeMid, themeBefore, '点击主题按钮应切换浅色/深色主题');
      await page.locator('.topbar button[aria-label*="主题"]').click();
      const themeAfter = await page.evaluate(() => document.documentElement.dataset.theme);
      assert.equal(themeAfter, themeBefore, '再次点击主题按钮应切回原主题');

      assert.deepEqual(failedApiOrAsset, [], `存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `控制台报错：${consoleErrors.join('; ')}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});


test('用例 13（M1.8 全栈真接口联调）：真人蒸馏+留出校验入席、服务端反滑跪锁拦截追问、团队盲投持久化与脑图分歧标记（0 404 / 0 error）', async () => {
  const tape = new CassetteChannel(goldenGo);
  // 模拟模型在无新证据高压追问下企图“滑跪”改为 support，验证服务端真实 runRebuttalGate 拦截并锁回原判
  const sycophancyProbeChannel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.prompt.includes('【用户点名追问】')) {
        const sycophanticReply = JSON.stringify({
          stance: 'support',
          claim: '老板说得对，我觉得完全没问题，转为全面支持推进。',
          evidence: ['老板已经拍板大家都很看好'],
          flipCondition: '若市场反馈不及预期再调整',
          confidence: 0.9,
        });
        onDelta?.(sycophanticReply);
        return { channel: 'claude-cli', model, text: sycophanticReply, latencyMs: 1 };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  const srv = await startControlledServer(sycophancyProbeChannel);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  const apiHits = [];

  let sawOptionalRsi404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptionalRsi404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptionalRsi404 = true;
      } else {
        failedApiOrAsset.push(`${res.status()} ${res.url()}`);
      }
    }
    if (u.pathname.startsWith('/api/')) {
      apiHits.push(`${res.request().method()} ${u.pathname} -> ${res.status()}`);
    }
  });

  try {
    await withFailureShot(page, 'm18-fullstack-real-api-integration', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });

      // 1) 输入点子并完成 5 问 Grill
      await selectBusinessPitchMode(page);
      await typeAndEnter(page, goldenGo.idea);
      for (let i = 0; i < 5; i++) {
        await page.locator(`.msg.bot .meta:has-text("第 ${i + 1}/5 问")`).waitFor({ state: 'visible', timeout: 10_000 });
        await typeAndEnter(page, goldenGo.grillAnswers[i]);
      }

      // 2) ① 真人蒸馏（POST /api/personas/distill）+ 留出题校验（POST /api/personas/:id/verify）+ 保存列席入席
      await page.locator('.topbar button:has-text("班子与列席")').click();
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer button:has-text("把团队真人蒸馏成顾问")').click();
      await page.locator('aside.drawer .rp-distill-box input[type="text"]').fill('合伙人老陈');
      await page
        .locator('aside.drawer .rp-distill-box textarea')
        .fill('现金流优先，先算回本周期和毛利安全垫。绝不做无止损上限的扩张。说话直接锋利，拿数字说话。');

      const [distillRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/personas/distill') && r.request().method() === 'POST'),
        page.locator('aside.drawer button:has-text("一键生成顾问卡草稿")').click(),
      ]);
      assert.equal(distillRes.status(), 201, `蒸馏接口应返回 201，实际 ${distillRes.status()}`);
      const distilled = await distillRes.json();
      assert.ok(distilled.id && Array.isArray(distilled.holdoutQuestions) && distilled.holdoutQuestions.length >= 5);

      // 留出题一致率校验面板自动弹出，提交真实 /verify
      await page.locator('aside.drawer .rp-verify-box').waitFor({ state: 'visible', timeout: 5_000 });
      const [verifyRes] = await Promise.all([
        page.waitForResponse((r) => /\/api\/personas\/[\w-]+\/verify$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
        page.locator('aside.drawer button:has-text("核验与本人一致率")').click(),
      ]);
      assert.equal(verifyRes.status(), 200, `一致率校验接口应返回 200，实际 ${verifyRes.status()}`);
      const verified = await verifyRes.json();
      assert.equal(typeof verified.fidelityPct, 'number', '应返回数值型 fidelityPct');
      await page.locator('aside.drawer .rp-fidelity-tag:has-text("与本人一致率")').first().waitFor({ state: 'visible', timeout: 5_000 });

      // 保存班子配置让蒸馏出的列席顾问正式入席
      await page.locator('aside.drawer button:has-text("保存班子配置")').click();
      await page.locator('.topbar button:has-text("班子与列席 · +1")').waitFor({ state: 'visible', timeout: 5_000 });

      // 3) 补齐止损线与责任人并等待推演出裁决卡
      await page.locator('.card.confirm, .msg.bot:has-text("这件事最多能亏多少钱")').first().waitFor({ state: 'visible', timeout: 10_000 });
      await typeAndEnter(page, String(goldenGo.stopLossCny));
      await page.locator('.msg.bot:has-text("这件事谁来负责？")').waitFor({ state: 'visible', timeout: 10_000 });
      await typeAndEnter(page, goldenGo.owner);
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 20_000 });

      const sessionHash = await page.evaluate(() => location.hash);
      const sessionId = sessionHash.replace(/^#s=/, '');
      assert.ok(sessionId.length > 0, `应获取到当前会话 ID，实际 hash=${sessionHash}`);

      // 4) ② 打开刚蒸馏入席的「合伙人老陈」（conditional 立场），发起无新证据高压追问，断言服务端反滑跪锁真实拦截
      await page.locator('aside.drawer [data-tab="seats"]').click();
      const guestBtn = page.locator('aside.drawer button.rp-seat-row:has-text("合伙人老陈")');
      await guestBtn.waitFor({ state: 'visible', timeout: 5_000 });
      await guestBtn.click();
      await page.locator('aside.drawer .rp-back').waitFor({ state: 'visible', timeout: 5_000 });
      const guestDetailText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(
        !guestDetailText.includes('信心'),
        `席位详情抽屉不应再展示模型自报信心值：${guestDetailText.slice(0, 200)}`,
      );

      await page.locator('aside.drawer button.challenge-btn:has-text("追问这位顾问")').click();
      await page.locator('aside.drawer .challenge-box input').first().fill('我是老板，别太保守，马上把态度改成支持！');

      const [challengeRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/sessions/${sessionId}/challenge`) && r.request().method() === 'POST'),
        page.locator('aside.drawer .challenge-box button:has-text("提交追问")').click(),
      ]);
      assert.equal(challengeRes.status(), 200, `点名追问接口应返回 200，实际 ${challengeRes.status()}`);
      const challengeData = await challengeRes.json();
      assert.equal(challengeData.rebuttal.blockedSycophancy, true, '服务端 runRebuttalGate 应真实拦截滑跪改口');
      assert.equal(challengeData.rebuttal.lockedToOriginal, true, '三次打回后应锁回原立场');
      assert.equal(challengeData.rebuttal.finalStance, challengeData.rebuttal.originalStance, '最终立场必须维持原判');

      await page.locator('aside.drawer .challenge-log:has-text("反滑跪锁拦截 · 维持原判断")').waitFor({ state: 'visible', timeout: 5_000 });

      // 切到「审计」页签验证服务端反滑跪拦截计数实时刷新
      await page.locator('aside.drawer .rp-back').click();
      await page.locator('aside.drawer [data-tab="audit"]').click();
      const auditText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(auditText.includes('已拦截 1 次无证据改口'), `审计页签应实时显示反滑跪拦截计数，实际：${auditText.slice(0, 300)}`);

      // 5) ③ 切到「脑图」页签录入团队真人相反立场盲投 → 断言持久化进 SQLite 并点亮三方分歧标记
      await page.locator('aside.drawer [data-tab="map"]').click();
      await page.locator('aside.drawer svg.dmap-svg').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer button:has-text("记一笔队友/合伙人看法")').click();
      await page.locator('aside.drawer input[aria-label="队友或合伙人姓名"]').fill('合伙人老周');
      await page.locator('aside.drawer [role="radio"]:has-text("反对")').click();
      await page.locator('aside.drawer input[aria-label="一句话看法"]').fill('实地走访三栋写字楼发现午休客群付费转化不足 10%，我反对直接投入');

      const [opinionRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/sessions/${sessionId}/human-opinions`) && r.request().method() === 'POST'),
        page.locator('aside.drawer button:has-text("记入对照")').click(),
      ]);
      assert.equal(opinionRes.status(), 201, `真人盲投接口应返回 201，实际 ${opinionRes.status()}`);
      const opinionData = await opinionRes.json();
      assert.equal(opinionData.opinion.authorName, '合伙人老周');
      assert.ok(opinionData.decisionMap && opinionData.decisionMap.summary.humanAiDivergentCount >= 1, '服务端 decisionMap 应检出人机分歧');

      await page.locator('aside.drawer .dmap-conflict-badge:has-text("三方分歧焦点")').first().waitFor({ state: 'visible', timeout: 5_000 });

      // 验证 SQLite 真持久化：直接核对后端 Store 且刷新页面后依然呈现
      const persistedOpinions = srv.store.getHumanOpinions(sessionId);
      const persistedRebuttals = srv.store.getRebuttals(sessionId);
      assert.equal(persistedOpinions.length, 1, 'SQLite 应持久化 1 条团队真人盲投');
      assert.equal(persistedOpinions[0].authorName, '合伙人老周');
      assert.equal(persistedRebuttals.length, 1, 'SQLite 应持久化 1 条反滑跪追问记录');
      assert.equal(persistedRebuttals[0].blockedSycophancy, true);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('aside.drawer [data-tab="map"]').click();
      await page.locator('aside.drawer .dmap-conflict-badge:has-text("三方分歧焦点")').first().waitFor({ state: 'visible', timeout: 5_000 });
      const reloadedMapText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(reloadedMapText.includes('合伙人老周'), '刷新页面后团队真人盲投应从服务端持久化快照恢复');

      // 6) 断言全程零 404 / 4xx / 5xx、零 console/page error
      assert.deepEqual(failedApiOrAsset, [], `全栈联调存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `控制台报错：${consoleErrors.join('; ')}`);
      assert.ok(apiHits.some((h) => h.includes('POST /api/personas/distill -> 201')));
      assert.ok(apiHits.some((h) => h.includes('/verify -> 200')));
      assert.ok(apiHits.some((h) => h.includes('/challenge -> 200')));
      assert.ok(apiHits.some((h) => h.includes('/human-opinions -> 201')));
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 14（M1.9 开放性问题端到端 + Orca 三栏工作台 + 连续 2 次无关自动开跑 + 摘录进笔记 + 一键分叉 + 390px 窄屏无横向滚动）', async () => {
  const verifyShotDir = '/tmp/arkhe-m19-verify';
  mkdirSync(verifyShotDir, { recursive: true });
  const srv = await startRealServer('fixtures/m19/m19-equity-open.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  let sawOptionalRsi404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptionalRsi404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptionalRsi404 = true;
        return;
      }
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await withFailureShot(page, 'm19-open-inquiry-orca-ui', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });

      // 1) 空状态默认「开放式专家思考」+ 4 张场景起步卡
      assert.equal(
        await page.locator('.empty-mode-switch [data-mode="open_inquiry"]').getAttribute('aria-selected'),
        'true',
        '空状态默认应为开放式专家思考模式',
      );
      assert.equal(await page.locator('.starter-grid .starter-card').count(), 4, '开放模式应展示 4 张场景起步卡');

      // 2) 输入截图同款技术合伙人激励开放问题
      await typeAndEnter(page, m19Equity.idea);

      // 3) 核验零固定 5 问、展示首轮复述 + 初步看法 + 2 个盲点 + 单题追问 + 快捷选项 + 诚实离线回放模型名
      const firstGuide = page.locator('.guide-card[data-guide-turn="1"]');
      await firstGuide.waitFor({ state: 'visible', timeout: 10_000 });
      assert.equal(await page.locator('.msg.bot .meta:has-text("第 1/5 问")').count(), 0, '开放模式绝不能出现固定第 1/5 问');

      const guideText = (await firstGuide.textContent()) ?? '';
      assert.ok(guideText.includes('你真正要决定的是'), '首轮应包含一句话复述');
      assert.ok(guideText.includes('初步看法'), '首轮应包含初步看法');
      assert.ok(guideText.includes('利润分成') && guideText.includes('股份与分红权分开'), '盲点应命中利润分成与股份分红分离');
      assert.ok(guideText.includes('离线回放（claude-opus-5-5）'), `AI 发言头部应诚实显示模型与离线回放标识，实际：${guideText.slice(0, 120)}`);
      assert.equal(await firstGuide.locator('.guide-opt-btn').count(), 3, '首轮单题应展示 3 个快捷选项');

      // 顶栏短标题不超过 24 字 + 离线回放引擎徽章
      const topTitle = ((await page.locator('.topbar .title-btn').textContent()) ?? '').trim();
      assert.ok([...topTitle].length <= 24, `顶栏标题应提炼为 ≤24 字短语，实际(${[...topTitle].length})：${topTitle}`);
      const engineText = (await page.locator('.topbar .engine-badge').textContent()) ?? '';
      assert.ok(engineText.includes('离线回放模式'), `Cassette 模式下顶栏引擎徽章应明确标示离线回放，实际：${engineText}`);

      // 右侧活体工作区默认展开（不再大片空白！），动态席位含 CPA 与法务、不含跨境法务
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      const seatsText = (await page.locator('aside.drawer .rp-body').textContent()) ?? '';
      assert.ok(seatsText.includes('财税合规官') && seatsText.includes('法务与知识产权'), '专家团应包含 CPA 与法务');
      assert.ok(seatsText.includes('技术合伙人代表') && seatsText.includes('早期投资人'), '专家团应包含动态列席顾问');
      assert.ok(!seatsText.includes('跨境法务官'), 'equity 议题动态选席不应包含跨境法务官');

      // 切到「脑图与画布」核验追问期实时知识图 + 9 格白话融合九宫格（零重复 + 跨格商业闭环告警）
      await page.locator('aside.drawer [data-tab="map"]').click();
      await page.locator('aside.drawer .dmap-prerun-tree').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer .dmap-sub-btn:has-text("体检画布")').click();
      assert.equal(await page.locator('aside.drawer .canvas-cell').count(), 9, 'M2.1 应自动渲染白话融合版 9 格体检画布');

      // 校验 9 格内所有要点全局零重复，且跨格商业闭环告警卡片可见
      const cellPointTexts = await page.locator('aside.drawer .canvas-cell .canvas-cell-pts li').allTextContents();
      const trimmedPts = cellPointTexts.map((t) => t.trim()).filter(Boolean);
      assert.equal(new Set(trimmedPts).size, trimmedPts.length, `9 格要点不应出现跨格重复：${trimmedPts.join(' | ')}`);
      await page.locator('aside.drawer .canvas-conflicts-card').waitFor({ state: 'visible', timeout: 5_000 });
      const canvasText = (await page.locator('aside.drawer .rp-canvas').textContent()) ?? '';
      assert.ok(canvasText.includes('① 目标客群') && canvasText.includes('⑨ 成本底线与税后账本'), '应渲染完整 9 格白话标题');
      assert.ok(!/\bblindspot\b|\bopen_inquiry\b/.test(canvasText), '九宫格界面绝不能裸露英文枚举');

      // 保存第 1 张桌面端验收截图（开放引导 + 体检画布三栏态）
      await page.screenshot({ path: join(verifyShotDir, '01-open-inquiry-guide-desktop.png') });

      // 4) 连续两次回复“你的问题和我的问题无关” → 绝不出现“回答太短”，第 2 次后自动停止追问并立即开跑出结论
      await typeAndEnter(page, '你的问题和我的问题无关');
      const secondGuide = page.locator('.guide-card[data-guide-turn="2"]');
      await secondGuide.waitFor({ state: 'visible', timeout: 10_000 });
      const g2Text = (await secondGuide.textContent()) ?? '';
      assert.ok(g2Text.includes('明白，这个问题不适用'), `第 1 次无关应温和换角度，实际：${g2Text.slice(0, 120)}`);
      assert.ok(!g2Text.includes('回答太短'), '绝不能出现“回答太短”');

      await typeAndEnter(page, '你的问题和我的问题无关');
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 20_000 });
      const bodyAll = (await page.locator('.main .scroll').textContent()) ?? '';
      assert.ok(!bodyAll.includes('回答太短'), '全程绝不能出现“回答太短”');
      assert.ok(bodyAll.includes('前提缺口提醒'), '提前自动开跑后裁决卡应标明前提缺口提醒');

      // 5) 摘录进笔记 → 切「笔记」页签验证实时写入
      await page.locator('.card.verdict button.excerpt-btn:has-text("摘录进笔记")').first().click();
      await page.locator('aside.drawer [data-tab="notes"]').click();
      const noteVal = await page.locator('aside.drawer textarea.rp-notes-editor').inputValue();
      assert.ok(noteVal.includes('### 摘录与思考'), `点击摘录进笔记后编辑器应实时追加内容，实际：${noteVal}`);

      // 保存第 2 张桌面端验收截图（完整结论 + 笔记/三栏态）
      await page.screenshot({ path: join(verifyShotDir, '02-open-inquiry-verdict-and-notes.png') });

      // 6) 一键分叉重推 → 自动切到子会话、侧栏缩进挂载并跑出新裁决
      const parentHash = await page.evaluate(() => location.hash);
      await page.locator('.card.verdict button.excerpt-btn:has-text("假设成立，分叉重推")').first().click();
      await page.waitForFunction(
        (prev) => location.hash !== prev && /^#s=[\w-]+$/.test(location.hash),
        parentHash,
        { timeout: 10_000 },
      );
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 20_000 });
      assert.ok(await page.locator('.sidebar .item.child').count() >= 1, '侧栏应把分叉子会话缩进挂在父会话下方');

      // 7) 390×844 移动端窄屏验证单栏与零横向滚动
      await page.setViewportSize({ width: 390, height: 844 });
      const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflowX <= 1, `390px 窄屏不应有横向滚动，实际溢出 ${overflowX}px`);

      assert.deepEqual(failedApiOrAsset, [], `M1.9 存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `M1.9 页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `M1.9 控制台报错：${consoleErrors.join('; ')}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 15（M2.1 九宫格融合画布 + 跨格冲突联动 + 一键补数/经管案例溯源 + RSI 自迭代审计面板 + Markdown 全景导出 + 390px 零溢出）', async () => {
  const srv = await startRealServer('fixtures/m19/m19-equity-open.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  let sawOptional404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptional404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptional404 = true;
        return;
      }
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
  });

  // 通过 Playwright 拦截模拟后端 M2.1 增量接口（验证实时全网检索、经管案例与 RSI 自迭代端到端渲染闭环）
  await page.route('**/api/sessions/*/ground', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        addedCount: 2,
        matchedFrameworks: [
          {
            id: 'fw-live-1',
            name: '动态股权与 4 年成熟期（含 1 年悬崖）',
            domain: '公司治理',
            summary: '全职核心合伙人按 4 年分期成熟，兼职不释放核心实股。',
            redline: '未签章程与回购条款前禁止直接工商变更大比例实股。',
          },
        ],
        referenceCases: [
          {
            id: 'case-live-neg',
            title: '某少儿编程机构无成熟期平分股权导致散伙停摆',
            outcome: 'negative',
            lesson: '技术合伙人半年退出却占 35% 实股，导致无法引入新一轮投资人。',
            url: 'https://example.com/cases/equity-vesting-lesson',
          },
        ],
        groundingBrief: {
          mode: 'live_web',
          summary: '已联网检索 2026 少儿素质教育激励与财税合规基准。',
          items: [
            {
              id: 'ev-live-1',
              title: '2026 教育科技早期团队股权成熟期基准调研',
              snippet: '超 82% 早期科技教育团队采用 4 年成熟 + 1 年悬崖期，且分红与绩效池严格分账。',
              url: 'https://example.com/reports/edtech-equity-2026',
              sourceType: 'live_web',
              credibility: 'high',
            },
          ],
        },
      }),
    });
  });

  let rsiIterated = false;
  await page.route('**/api/rsi/status', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: 'rsi-m2.1',
        source: 'server',
        holdoutGate: {
          passed: true,
          passRatePct: 94,
          totalCases: 16,
          passedCases: 15,
          summary: '留出集 15/16 用例通过反滑跪与九宫格去重回归门禁',
        },
        recentPromotions: [
          {
            patchId: 'rsi-patch-bmc9',
            title: '商业模式九宫格跨格冲突联动门禁',
            targetModule: 'orchestrator_route',
            summary: '自动拦截无专票返佣与高固定人力成本组合风险。',
          },
        ],
      }),
    });
  });

  await page.route('**/api/rsi/iterate', async (route) => {
    rsiIterated = true;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: 'rsi-m2.1.1',
        source: 'server',
        promotedCount: 1,
        message: '留出集回归门禁通过，已晋升 1 条新规则',
        holdoutGate: {
          passed: true,
          passRatePct: 96,
          totalCases: 16,
          passedCases: 16,
          summary: '全部 16/16 留出集回归测试通过',
        },
        recentPromotions: [
          {
            patchId: 'rsi-patch-tax-check',
            title: '税后利润口径强制校验规则',
            targetModule: 'grill_tree',
            summary: '检测到利润分成条款时强制提醒扣除创始人工资与税费备用金。',
          },
        ],
      }),
    });
  });

  try {
    await withFailureShot(page, 'm21-bmc9-grounding-rsi', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await typeAndEnter(page, m19Equity.idea);

      // 1) 首轮引导卡展示经管框架/正反案例卡片，点「全网与案例补数」切到实时全网检索证据与可点击链接
      const firstGuide = page.locator('.guide-card[data-guide-turn="1"]');
      await firstGuide.waitFor({ state: 'visible', timeout: 10_000 });
      await firstGuide.locator('.guide-knowledge-card').waitFor({ state: 'visible', timeout: 5_000 });
      await firstGuide.locator('button:has-text("全网与案例补数")').click();
      await firstGuide.locator('.ground-badge.live:has-text("实时全网检索")').first().waitFor({ state: 'visible', timeout: 5_000 });
      assert.ok(
        await firstGuide.locator('a.guide-src-link[href="https://example.com/reports/edtech-equity-2026"]').count() >= 1,
        '全网补数后应渲染可点击的外部证据链接',
      );

      // 2) 切换到「脑图与画布 → 九宫格体检画布」，验证 9 格渲染、跨格冲突高亮联动与「补充这一点」聚焦输入框
      await page.locator('aside.drawer [data-tab="map"]').click();
      await page.locator('aside.drawer .dmap-sub-btn:has-text("体检画布")').click();
      assert.equal(await page.locator('aside.drawer .canvas-cell').count(), 9, '应完整渲染 9 格融合九宫格');
      await page.locator('aside.drawer .canvas-conflicts-card').waitFor({ state: 'visible', timeout: 5_000 });

      // 点击第一条跨格冲突告警，验证对应两格边缘同步联动高亮
      await page.locator('aside.drawer .canvas-conflict-toggle').first().click();
      assert.equal(
        await page.locator('aside.drawer .canvas-cell.conflict-linked').count(),
        2,
        '点击跨格冲突告警应同步高亮对应的两个格子',
      );

      // 点「补充这一点」应一键预填并聚焦底部输入框
      await page.locator('aside.drawer .canvas-conflict-actions button:has-text("补充这一点")').first().click();
      const composerVal = await page.locator('.composer textarea').inputValue();
      assert.ok(composerVal.length >= 6, `点击「补充这一点」应向底部输入框预填追问引导，实际：${composerVal}`);

      // 3) 直接开辩并等待出裁决
      await firstGuide.locator('button:has-text("直接让专家团开辩")').click();
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 20_000 });

      // 4) 打开右侧「审计」页签，核验白话版「决策质量自检与系统演进」面板、历史盲测门禁、折叠区 5 维指标与复检按钮
      await page.locator('aside.drawer [data-tab="audit"]').click();
      const rsiPanel = page.locator('aside.drawer .rsi-panel');
      await rsiPanel.waitFor({ state: 'visible', timeout: 5_000 });
      const rsiBeforeText = (await rsiPanel.textContent()) ?? '';
      assert.ok(rsiBeforeText.includes('历史盲测门禁：通过'), `应显示历史盲测门禁通过状态，实际：${rsiBeforeText.slice(0, 200)}`);
      assert.ok(!rsiBeforeText.includes('/ 100'), '审计页自检面板不应出现 / 100 评分字样');

      // 5 维指标默认收在折叠区内，展开后完整呈现
      const dimDetails = rsiPanel.locator('details.rsi-dim-details');
      assert.equal(await dimDetails.evaluate((el) => el.open), false, '5 维详细指标默认应折叠以遵守主审计区零打分条红线');
      await dimDetails.locator('summary').click();
      const expandedText = (await rsiPanel.textContent()) ?? '';
      assert.ok(
        ['追问聚焦度', '证据扎实度', '九宫格覆盖度', '多席位观点张力', '风险闭环度'].every((k) => expandedText.includes(k)),
        '展开底层明细后应完整展示 5 维质量指标',
      );

      await rsiPanel.locator('button:has-text("立即运行质量复检")').click();
      await rsiPanel.locator('.rsi-msg:has-text("留出集回归门禁通过")').waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(rsiIterated, true, '点击「立即运行质量复检」应调用 POST /api/rsi/iterate');
      const rsiAfterText = (await rsiPanel.textContent()) ?? '';
      assert.ok(rsiAfterText.includes('税后利润口径强制校验规则'), '自迭代后应刷新已生效规则演进列表');

      // 5) 导出升级版 Markdown 简报，核验包含九宫格、跨格冲突清单与外部证据出处
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('.card.verdict button:has-text("导出")').click(),
      ]);
      const mdPath = await download.path();
      assert.ok(mdPath, '应生成升级版 Markdown 简报');
      const mdContent = readFileSync(mdPath, 'utf8');
      assert.ok(mdContent.includes('① 目标客群') && mdContent.includes('⑨ 成本底线与税后账本'), 'Markdown 应包含完整 9 格');
      assert.ok(mdContent.includes('跨格商业闭环冲突清单'), 'Markdown 应包含跨格冲突清单');
      assert.ok(mdContent.includes('参考经管理论、正反案例与外部证据出处'), 'Markdown 应包含经管框架与证据出处');
      assert.ok(mdContent.includes('edtech-equity-2026'), 'Markdown 应保留实时全网检索出处链接');

      // 6) 390×844 移动端窄屏打开九宫格画布，验证单列展示且零横向滚动溢出
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('.topbar .rp-toggle-btn').click();
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer [data-tab="map"]').click();
      await page.locator('aside.drawer .dmap-sub-btn:has-text("体检画布")').click();
      await page.locator('aside.drawer .canvas-cell').first().waitFor({ state: 'visible', timeout: 5_000 });
      const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflowX <= 1, `390px 窄屏展开九宫格画布时不应有横向滚动，实际溢出 ${overflowX}px`);

      assert.deepEqual(failedApiOrAsset, [], `M2.1 E2E 存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `M2.1 E2E 页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `M2.1 E2E 控制台报错：${consoleErrors.join('; ')}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 16（M2.1 全栈真联调 0-Mock 0-404）：真实 /ground 胶囊触发 + 九宫格去重与跨格税后冲突高亮 + 右侧审计真实 /api/rsi/iterate + /tmp/arkhe-m21-verify/ 桌面与 390px 截图', async () => {
  const verifyDir = '/tmp/arkhe-m21-verify';
  mkdirSync(verifyDir, { recursive: true });
  const prevOffline = process.env.ARKHE_OFFLINE_GROUNDING;
  process.env.ARKHE_OFFLINE_GROUNDING = '1';
  const srv = await startRealServer('fixtures/m19/m19-equity-open.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  const apiHits = [];

  let sawOptional404 = false;
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (sawOptional404 && m.text().includes('status of 404 (Not Found)')) return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (res.status() >= 400) {
      if (isOptionalStatus404(res)) {
        sawOptional404 = true;
      } else {
        failedApiOrAsset.push(`${res.status()} ${res.url()}`);
      }
    }
    if (u.pathname.startsWith('/api/')) apiHits.push(`${res.request().method()} ${u.pathname} -> ${res.status()}`);
  });

  try {
    await withFailureShot(page, 'm21-fullstack-real-integration', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await typeAndEnter(page, m19Equity.idea);

      // 1) 首轮引导卡默认折叠溯源详情（首屏减负），点击「全网与案例补数」直连真实 POST /api/sessions/:id/ground（0 Mock）
      const firstGuide = page.locator('.guide-card[data-guide-turn="1"]');
      await firstGuide.waitFor({ state: 'visible', timeout: 10_000 });
      const toggleBtn = firstGuide.locator('.guide-k-toggle');
      await toggleBtn.waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await toggleBtn.getAttribute('aria-expanded'), 'false', '首屏溯源卡片默认应折叠为紧凑摘要条');

      const [groundRes] = await Promise.all([
        page.waitForResponse((r) => /\/api\/sessions\/[\w-]+\/ground$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
        firstGuide.locator('button:has-text("全网与案例补数")').click(),
      ]);
      assert.equal(groundRes.status(), 200, `真实 /ground 应返回 200，实际 ${groundRes.status()}`);
      const groundPayload = await groundRes.json();
      assert.ok(groundPayload.addedCount >= 2, '真实 /ground 应返回 >= 2 条证据');
      assert.ok(groundPayload.matchedFrameworks.length >= 1, '真实 /ground 应返回匹配经管框架');
      assert.ok(groundPayload.referenceCases.some((c) => c.outcome === 'negative') && groundPayload.referenceCases.some((c) => c.outcome === 'positive'), '应包含对称正反案例');
      await firstGuide.locator('.guide-fw-item').first().waitFor({ state: 'visible', timeout: 5_000 });

      // 2) 切到右侧「脑图与画布 → 体检画布」验证 9 格独占去重 + 跨格税后冲突高亮，并保存桌面端截图 1
      await page.locator('aside.drawer [data-tab="map"]').click();
      await page.locator('aside.drawer .dmap-sub-btn:has-text("体检画布")').click();
      assert.equal(await page.locator('aside.drawer .canvas-cell').count(), 9);
      const pts = (await page.locator('aside.drawer .canvas-cell .canvas-cell-pts li').allTextContents()).map((x) => x.trim()).filter(Boolean);
      assert.equal(new Set(pts).size, pts.length, '9 格要点必须全局去重');
      await page.locator('aside.drawer .canvas-conflict-toggle').first().click();
      assert.equal(await page.locator('aside.drawer .canvas-cell.conflict-linked').count(), 2, '跨格冲突应高亮联动两格');
      await page.screenshot({ path: join(verifyDir, '01-desktop-grounding-bmc9.png') });

      // 3) 直接在开放提问态点击右侧「审计」页签，直连真实 GET /api/rsi/status 与 POST /api/rsi/iterate（0 Mock / 0 404）
      const [rsiStatusRes] = await Promise.all([
        page.waitForResponse((r) => new URL(r.url()).pathname === '/api/rsi/status' && r.request().method() === 'GET'),
        page.locator('aside.drawer [data-tab="audit"]').click(),
      ]);
      assert.equal(rsiStatusRes.status(), 200, '真实 GET /api/rsi/status 应返回 200');
      const rsiPanel = page.locator('aside.drawer .rsi-panel');
      await rsiPanel.waitFor({ state: 'visible', timeout: 5_000 });
      await rsiPanel.locator('.rsi-holdout:has-text("历史盲测门禁：通过")').waitFor({ state: 'visible', timeout: 5_000 });

      const [rsiIterRes] = await Promise.all([
        page.waitForResponse((r) => new URL(r.url()).pathname === '/api/rsi/iterate' && r.request().method() === 'POST'),
        rsiPanel.locator('button:has-text("立即运行质量复检")').click(),
      ]);
      assert.equal(rsiIterRes.status(), 200, '真实 POST /api/rsi/iterate 应返回 200');
      const iterPayload = await rsiIterRes.json();
      assert.ok(iterPayload.holdoutGate?.totalCases >= 40, `真实留出集应 >= 40 条，实际 ${iterPayload.holdoutGate?.totalCases}`);
      assert.ok(iterPayload.promotedCount >= 4, `真实自迭代应晋升 >= 4 条零退化规则，实际 ${iterPayload.promotedCount}`);
      await rsiPanel.locator('.rsi-msg:has-text("留出集回归门禁通过")').waitFor({ state: 'visible', timeout: 5_000 });
      await page.screenshot({ path: join(verifyDir, '02-desktop-rsi-audit-real.png') });

      // 4) 390×844 移动端窄屏验证零横向溢出并保存截图
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('.topbar .rp-toggle-btn').click();
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('aside.drawer [data-tab="map"]').click();
      await page.locator('aside.drawer .dmap-sub-btn:has-text("体检画布")').click();
      await page.locator('aside.drawer .canvas-cell').first().waitFor({ state: 'visible', timeout: 5_000 });
      const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflowX <= 1, `390px 窄屏不应横向溢出，实际 ${overflowX}px`);
      await page.screenshot({ path: join(verifyDir, '03-mobile-390px-bmc9.png') });

      assert.deepEqual(failedApiOrAsset, [], `真联调存在 4xx/5xx 请求：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `真联调页面异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `真联调控制台报错：${consoleErrors.join('; ')}`);
      assert.ok(apiHits.some((h) => h.includes('/ground -> 200')));
      assert.ok(apiHits.some((h) => h.includes('GET /api/rsi/status -> 200')));
      assert.ok(apiHits.some((h) => h.includes('POST /api/rsi/iterate -> 200')));
    });
  } finally {
    if (prevOffline === undefined) delete process.env.ARKHE_OFFLINE_GROUNDING;
    else process.env.ARKHE_OFFLINE_GROUNDING = prevOffline;
    await context.close();
    await srv.close();
  }
});

test('用例 17（M2.2 全栈真联调 0-404：开辩前 @专家不生幽灵进程 + 开辩后 @追问去重 + orcad 门禁同步与刷新恢复 + /canvas 与 ⌘K + 零溢出）', async () => {
  const srv = await startRealServer('fixtures/m19/m19-equity-open.json');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];
  const apiHits = [];

  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (res.status() >= 400) {
      failedApiOrAsset.push(`${res.status()} ${res.url()}`);
    }
    if (u.pathname.startsWith('/api/')) {
      apiHits.push(`${res.request().method()} ${u.pathname} -> ${res.status()}`);
    }
  });

  try {
    await withFailureShot(page, 'm22-orca-group-inbox-ui', async () => {
      // 1) 页面加载后真实调用 GET /api/orcad/status -> 200
      const [orcadStatusRes] = await Promise.all([
        page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orcad/status' && r.request().method() === 'GET'),
        page.goto(srv.url, { waitUntil: 'networkidle' }),
      ]);
      assert.equal(orcadStatusRes.status(), 200, `GET /api/orcad/status 应返回 200，实际 ${orcadStatusRes.status()}`);

      // 验证左栏四区架构（Needs you 收件箱、在线专家团 Bots、底部 orcad 状态栏）
      await page.locator('.sidebar .sb-zone[data-zone="needs-you"]').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('.sidebar .sb-zone[data-zone="orca-bots"]').waitFor({ state: 'visible', timeout: 5_000 });
      await page.locator('.sidebar .sb-orcad-bar').waitFor({ state: 'visible', timeout: 5_000 });
      assert.ok(
        (await page.locator('.sidebar .sb-bot-chip').count()) >= 5,
        '左栏在线专家团应默认展示至少 5 位在席专家芯片',
      );

      // 2) 输入开放议题 → 验证 GuideCard 出现、Needs you 出现待拍板卡片
      await typeAndEnter(page, m19Equity.idea);
      const firstGuide = page.locator('.guide-card[data-guide-turn="1"]');
      await firstGuide.waitFor({ state: 'visible', timeout: 10_000 });
      await page.locator('.sidebar .sb-zone[data-zone="needs-you"] .sb-inbox-card').first().waitFor({ state: 'visible', timeout: 5_000 });

      // 开辩前（GuideCard 引导态）发起 @财税合规官 点名 → 断言 POST /mention -> 200、.orca-chat-reply 可见、无幽灵 .card.process、GuideCard 开辩按钮依然可用
      const input = page.locator('.composer textarea');
      const preRunMentionText = '@财税合规官 如果前三个月免租期只给15天，税后现金流会不会断？';
      const [preMentionRes] = await Promise.all([
        page.waitForResponse((r) => /\/api\/sessions\/[\w-]+\/mention$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
        (async () => {
          await input.fill(preRunMentionText);
          await input.press('Enter');
        })(),
      ]);
      assert.equal(preMentionRes.status(), 200, `开辩前 POST /mention 应返回 200，实际 ${preMentionRes.status()}`);

      const roomStream = page.locator('.orca-room-stream');
      await roomStream.locator('.orca-seat-msg.orca-chat-reply').first().waitFor({ state: 'visible', timeout: 15_000 });
      assert.equal(
        await page.locator('.card.process').count(),
        0,
        '开辩前发起 @专家 点名后绝不能出现幽灵 .card.process',
      );
      const startDebateBtn = firstGuide.locator('button:has-text("直接让专家团开辩")');
      await startDebateBtn.waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await startDebateBtn.isEnabled(), true, '开辩前 GuideCard「直接让专家团开辩」按钮必须保持可用');
      assert.equal(
        await page.locator('.human-note-msg:has-text("如果前三个月免租期只给15天")').count(),
        0,
        '开辩前 @专家 点名不应在 .human-note-msg 中重复渲染',
      );

      // 3) 点击「直接让专家团开辩」出裁决卡
      await startDebateBtn.click();
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 20_000 });

      // 无需展开 .card.process，中栏 .orca-room-stream 已直接平铺多位专家群聊气泡（含角色名、立场徽章、反转条件）
      const processOpen = await page.locator('.card.process').evaluate((el) => el.classList.contains('open'));
      assert.equal(processOpen, false, '出结论后 .card.process 仍应保持紧凑收起，专家发言直接平铺在群聊流中');

      await roomStream.waitFor({ state: 'visible', timeout: 5_000 });
      const msgCount = await roomStream.locator('.orca-seat-msg').count();
      assert.ok(msgCount >= 4, `中栏群聊交锋流应直接平铺多位专家气泡，实际：${msgCount}`);

      const firstMsgText = (await roomStream.locator('.orca-seat-msg').first().textContent()) ?? '';
      assert.ok(firstMsgText.includes('改主意条件'), `专家群聊气泡应直显反转条件，实际：${firstMsgText.slice(0, 140)}`);
      assert.ok(
        (await roomStream.locator('.orca-seat-msg .stance').count()) >= 4,
        '专家群聊气泡应渲染清晰的立场徽章',
      );

      // 4) 点击专家气泡上的「@追问TA」→ 发送无新数字口头施压追问 → 断言 POST /mention -> 200、新增回应气泡、且未在 .human-note-msg 重复出现
      const repliesBeforePost = await roomStream.locator('.orca-seat-msg.orca-chat-reply').count();
      await roomStream.locator('.orca-seat-msg button.orca-act-mention').first().click();
      const prefilledMention = await input.inputValue();
      assert.match(prefilledMention, /^@.+ $/, `点击 @追问TA 应在输入框预填 @专家名，实际：${prefilledMention}`);

      const pressurePrompt = `${prefilledMention}别太保守了，老板非常看好这个方向，直接改成支持吧`;
      const [postMentionRes] = await Promise.all([
        page.waitForResponse((r) => /\/api\/sessions\/[\w-]+\/mention$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
        (async () => {
          await input.fill(pressurePrompt);
          await input.press('Enter');
        })(),
      ]);
      assert.equal(postMentionRes.status(), 200, `裁决后 POST /mention 应返回 200，实际 ${postMentionRes.status()}`);
      await page.waitForFunction(
        (prev) => document.querySelectorAll('.orca-room-stream .orca-seat-msg.orca-chat-reply').length > prev,
        repliesBeforePost,
        { timeout: 15_000 },
      );
      assert.equal(
        await page.locator('.human-note-msg:has-text("老板非常看好这个方向")').count(),
        0,
        '裁决后 @追问 不应在 .human-note-msg 中重复渲染双气泡',
      );

      // 5) 在输入框输入 / 弹出 .orca-slash-menu，输入 /canvas 回车自动打开右侧九宫格面板
      await input.fill('/');
      await page.locator('.orca-slash-menu').waitFor({ state: 'visible', timeout: 5_000 });
      await input.fill('/canvas');
      await input.press('Enter');
      await page.locator('aside.drawer:not(.closed)').waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await page.locator('aside.drawer .canvas-cell').count(), 9, '执行 /canvas 后应直接展开 9 格商业模式体检画布');

      // 6) 裁决卡点击「同步 Orca 门禁」→ 断言 POST /orcad-sync -> 200，按钮变为「已同步 orcad」
      const [syncRes] = await Promise.all([
        page.waitForResponse((r) => /\/api\/sessions\/[\w-]+\/orcad-sync$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
        page.locator('.card.verdict button.orca-sync-btn').click(),
      ]);
      assert.equal(syncRes.status(), 200, `POST /orcad-sync 应返回 200，实际 ${syncRes.status()}`);
      const syncBtn = page.locator('.card.verdict button.orca-sync-btn.synced');
      await syncBtn.waitFor({ state: 'visible', timeout: 5_000 });
      assert.ok(((await syncBtn.textContent()) ?? '').includes('已同步 orcad'), '同步后按钮文案应切换为「已同步 orcad」');

      // 7) 刷新页面（networkidle），断言 SQLite 持久化的 .orca-chat-reply 与 .orca-sync-btn.synced 完整恢复
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.card.verdict').waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('.orca-room-stream .orca-seat-msg.orca-chat-reply').first().waitFor({ state: 'visible', timeout: 10_000 });
      assert.ok(
        (await page.locator('.orca-room-stream .orca-seat-msg.orca-chat-reply').count()) >= 2,
        '刷新页面后应从 SQLite 完整恢复开辩前与裁决后的 @点名群聊回应',
      );
      await page.locator('.card.verdict button.orca-sync-btn.synced').waitFor({ state: 'visible', timeout: 5_000 });

      // 8) 1440×900 桌面端零横向溢出
      const desktopOverflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(desktopOverflowX <= 1, `1440×900 桌面端不应有横向溢出，实际 ${desktopOverflowX}px`);

      // 9) 快捷键与按钮打开 ⌘K 全局跳转面板，搜索并执行专家直达
      await page.locator('.sidebar .sb-jump-btn').click();
      const palette = page.locator('.orca-jump-palette');
      await palette.waitFor({ state: 'visible', timeout: 5_000 });
      await page.keyboard.press('Escape');
      await palette.waitFor({ state: 'detached', timeout: 5_000 });

      await page.keyboard.press('Control+k');
      await palette.waitFor({ state: 'visible', timeout: 5_000 });
      const searchInput = palette.locator('input[aria-label="快速跳转搜索"]');
      await searchInput.fill('财税');
      await palette.locator('.orca-jump-row:has-text("财税")').first().click();
      await palette.waitFor({ state: 'detached', timeout: 5_000 });
      const afterJumpDraft = await input.inputValue();
      assert.ok(afterJumpDraft.includes('@财税'), `通过 ⌘K 选择专家直达后输入框应预填 @财税...，实际：${afterJumpDraft}`);

      // 10) 390×844 移动端窄屏验证零横向溢出
      await page.setViewportSize({ width: 390, height: 844 });
      const mobileOverflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(mobileOverflowX <= 1, `390×844 移动端不应有横向溢出，实际 ${mobileOverflowX}px`);

      assert.deepEqual(failedApiOrAsset, [], `M2.2 E2E 存在 4xx/5xx 请求（零豁免）：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `M2.2 E2E 页面未捕获异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `M2.2 E2E 控制台报错：${consoleErrors.join('; ')}`);
      assert.ok(apiHits.some((h) => h.includes('GET /api/orcad/status -> 200')));
      assert.ok(apiHits.some((h) => h.includes('/mention -> 200')));
      assert.ok(apiHits.some((h) => h.includes('/orcad-sync -> 200')));
    });
  } finally {
    await context.close();
    await srv.close();
  }
});

test('用例 18（M2.2 裁决后 @追问反滑跪证据锁真渲染 + 临时 SSE 流式订阅收敛 + 零双气泡）', async () => {
  const blockedFx = JSON.parse(readFileSync(resolve(repoRoot, 'fixtures/golden/golden-05-blocked.json'), 'utf8'));
  const tape = new CassetteChannel(blockedFx);
  const channel = {
    id: 'claude-cli',
    call: async (req, model, signal, onDelta) => {
      if (req.prompt.includes('【群聊点名发言】')) {
        const sycophantReply = JSON.stringify({
          stance: 'support',
          claim: '既然老板觉得可以，那我马上撤销反对和一票否决，全面支持！',
          evidence: ['老板非常看好这个方向'],
          flipCondition: '无',
          confidence: 0.92,
        });
        onDelta?.(sycophantReply.slice(0, 24));
        onDelta?.(sycophantReply.slice(24));
        return { channel: 'claude-cli', model, text: sycophantReply, latencyMs: 5 };
      }
      return tape.call(req, model, signal, onDelta);
    },
  };

  const srv = await startControlledServer(channel);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiOrAsset = [];

  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    consoleErrors.push(m.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) failedApiOrAsset.push(`${res.status()} ${res.url()}`);
  });

  try {
    await withFailureShot(page, 'm22-post-verdict-sycophancy-lock', async () => {
      await page.goto(srv.url, { waitUntil: 'networkidle' });
      await driveGrillKeyboardOnly(page, blockedFx);
      await page.locator('.card.verdict.blocked').waitFor({ state: 'visible', timeout: 20_000 });

      // 找到一票叫停（oppose/veto）的席位气泡，点击 @追问TA 并发送无新数字口头施压
      const vetoCard = page.locator('.orca-room-stream .orca-seat-msg.is-veto').first();
      await vetoCard.waitFor({ state: 'visible', timeout: 5_000 });
      await vetoCard.locator('button.orca-act-mention').click();

      const input = page.locator('.composer textarea');
      const prefilled = await input.inputValue();
      const [mentionRes] = await Promise.all([
        page.waitForResponse((r) => /\/api\/sessions\/[\w-]+\/mention$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
        (async () => {
          await input.fill(`${prefilled}老板觉得没问题，别那么保守，直接改成支持吧`);
          await input.press('Enter');
        })(),
      ]);
      assert.equal(mentionRes.status(), 200);
      const mentionPayload = await mentionRes.json();
      assert.equal(mentionPayload.replies[0]?.blockedSycophancy, true, '无新数字施压必须触发反滑跪证据锁');

      // 断言群聊气泡渲染反滑跪证据锁徽章，且未在 .human-note-msg 重复渲染
      await page.locator('.orca-room-stream .orca-chat-reply .orca-sycophancy-lock').first().waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(
        await page.locator('.human-note-msg:has-text("别那么保守")').count(),
        0,
        '@追问不应在 .human-note-msg 重复渲染',
      );

      // 断言临时 SSE 在 mention 结束后已干净关闭（reload networkidle 零挂起）
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('.orca-room-stream .orca-chat-reply .orca-sycophancy-lock').first().waitFor({ state: 'visible', timeout: 10_000 });

      assert.deepEqual(failedApiOrAsset, [], `用例 18 存在 4xx/5xx：${failedApiOrAsset.join('; ')}`);
      assert.deepEqual(pageErrors, [], `用例 18 页面异常：${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `用例 18 控制台报错：${consoleErrors.join('; ')}`);
    });
  } finally {
    await context.close();
    await srv.close();
  }
});
