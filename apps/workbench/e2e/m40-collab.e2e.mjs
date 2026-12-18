// ArkheOS M4.0 双浏览器真进程 Playwright E2E 终验（零 Mock：真实 HTTP/WS/Yjs/SQLite/Excalidraw/双端联动）
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const PORT = Number(process.env.PORT ?? 8795);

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
      for (const rel of ['index.mjs', 'index.js']) {
        const file = join(npxRoot, entry, 'node_modules', 'playwright', rel);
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
  throw new Error('Playwright not found');
}

async function launchBrowser() {
  const pw = await loadPlaywright();
  const chromePath = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => p && existsSync(p));
  return pw.chromium.launch({
    ...(chromePath ? { executablePath: chromePath } : {}),
    headless: true,
  });
}

async function startRealServerOnPort(port, cassetteRelPath) {
  const workDir = mkdtempSync(join(tmpdir(), 'arkhe-m40-e2e-'));
  const cassettePath = cassetteRelPath ? resolve(repoRoot, cassetteRelPath) : undefined;
  const child = spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', resolve(repoRoot, 'apps/server/dist/server.js')],
    {
      cwd: workDir,
      env: {
        ...process.env,
        PORT: String(port),
        ARKHE_NO_OPEN: '1',
        ARKHE_ORCAD_MODE: 'replay',
        ...(cassettePath ? { ARKHE_CASSETTE: cassettePath } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let stdout = '';
  let stderr = '';
  const url = await new Promise((resolveUrl, rejectUrl) => {
    const timer = setTimeout(() => {
      rejectUrl(new Error(`Server failed to start on :${port}\nstdout=${stdout}\nstderr=${stderr}`));
    }, 10000);
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
      const m = stdout.match(/http:\/\/127\.0\.0\.1:\d+\/#t=[A-Za-z0-9_-]+/);
      if (m) {
        clearTimeout(timer);
        resolveUrl(m[0]);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Server exited early (${code}): ${stderr}`));
    });
  });

  const token = readFileSync(join(workDir, '.arkhe/token'), 'utf8').trim();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    url,
    baseUrl,
    token,
    workDir,
    async close() {
      child.kill('SIGTERM');
      await new Promise((r) => child.once('exit', r));
      rmSync(workDir, { recursive: true, force: true });
    },
  };
}

async function api(baseUrl, token, method, path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { 'x-arkhe-token': token } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test(`M4.0 双浏览器实时协同 E2E（PORT=${PORT}）：同房在线同步 + Excalidraw 白板懒加载/同步 + read_only 锁定与放行 + 12 工具滑块双向联动 + 语音开会条 + 一键送白板分析 + 0 报错`, async () => {
  const srv = await startRealServerOnPort(PORT, 'fixtures/golden/golden-01-go.json');
  const browser = await launchBrowser();
  const pageErrors = [];
  const consoleErrors = [];

  try {
    // 1. 创建一个真实会话并邀请一名默认只读来宾
    const created = await api(srv.baseUrl, srv.token, 'POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: '社区精品烘焙店增加写字楼下午茶团餐配送',
    });
    assert.equal(created.status, 201);
    const sid = created.data.id;

    // 验证 /rtc/config 返回 200 及合法 ICE 配置
    const rtcCfg = await api(srv.baseUrl, srv.token, 'GET', `/api/sessions/${sid}/rtc/config`);
    assert.equal(rtcCfg.status, 200);
    assert.equal(rtcCfg.data.mode, 'p2p_mesh');
    assert.ok(Array.isArray(rtcCfg.data.iceServers) && rtcCfg.data.iceServers.length >= 1);

    const inv = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/invites`, {
      label: '老周',
      defaultPermission: 'read_only',
    });
    assert.equal(inv.status, 201);
    const redeemed = await api(srv.baseUrl, null, 'POST', '/api/invites/redeem', {
      token: inv.data.token,
      displayName: '老周',
      roleTitle: '运营合伙人',
    });
    assert.equal(redeemed.status, 200);
    const guestId = redeemed.data.participant.id;
    const guestToken = redeemed.data.participantToken;

    // 2. 启动房主与来宾两个独立浏览器上下文
    const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    const loadedScriptsBeforeWb = [];
    hostPage.on('response', (res) => {
      if (res.url().includes('/assets/') && res.url().endsWith('.js')) {
        loadedScriptsBeforeWb.push(res.url());
      }
    });
    hostPage.on('pageerror', (err) => pageErrors.push(`host: ${String(err)}`));
    guestPage.on('pageerror', (err) => pageErrors.push(`guest: ${String(err)}`));
    hostPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`host: ${msg.text()}`);
    });
    guestPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`guest: ${msg.text()}`);
    });

    await hostPage.goto(`${srv.baseUrl}/#t=${srv.token}&s=${sid}`, { waitUntil: 'domcontentloaded' });
    await hostPage.locator('[data-whiteboard-trigger="true"]').waitFor({ state: 'visible', timeout: 8000 });
    await hostPage.locator('[data-voice-trigger="true"]').waitFor({ state: 'visible', timeout: 8000 });

    // 校验 Excalidraw 严格异步分包，打开白板前首屏零加载
    assert.equal(
      loadedScriptsBeforeWb.some((u) => u.toLowerCase().includes('whiteboard') || u.toLowerCase().includes('excalidraw')),
      false,
      `打开白板前不应预载 Excalidraw 分包: ${loadedScriptsBeforeWb.join(', ')}`,
    );

    await guestPage.addInitScript(
      ({ tok, id }) => {
        sessionStorage.setItem('arkhe.participant.token', tok);
        sessionStorage.setItem('arkhe.participant.info', JSON.stringify({ id, displayName: '老周' }));
      },
      { tok: guestToken, id: guestId },
    );
    await guestPage.goto(`${srv.baseUrl}/#s=${sid}`, { waitUntil: 'domcontentloaded' });
    await guestPage.locator('[data-whiteboard-trigger="true"]').waitFor({ state: 'visible', timeout: 8000 });

    // 3. 语音开会条渲染与无麦克风友好降级（零异常）
    await hostPage.locator('[data-voice-trigger="true"]').click();
    await hostPage.locator('.voice-drawer').waitFor({ state: 'visible', timeout: 5000 });
    await hostPage.locator('.voice-drawer button:has-text("加入语音")').waitFor({ state: 'visible', timeout: 5000 });
    await hostPage.locator('[data-voice-trigger="true"]').click();

    // 4. 房主打开协同白板 -> 验证在线同步、Excalidraw 挂载、一键插入模板并通过 Yjs 同步给来宾
    await hostPage.locator('[data-whiteboard-trigger="true"]').click();
    await hostPage.locator('[data-whiteboard-open="true"]').waitFor({ state: 'visible', timeout: 10000 });
    await hostPage.locator('.wb-sync-pill.is-connected').waitFor({ state: 'visible', timeout: 8000 });
    await hostPage.locator('.wb-stage .excalidraw').waitFor({ state: 'visible', timeout: 10000 });

    // 在线成员头像应同步包含「老周」
    await hostPage.waitForFunction(
      () => {
        const pills = [...document.querySelectorAll('.wb-avatar-pill')].map((el) => el.textContent ?? '');
        return pills.some((txt) => txt.includes('老周'));
      },
      null,
      { timeout: 6000 },
    );

    // 房主点击插入「九宫格生意画布」模板
    await hostPage.locator('.wb-template-chip:has-text("九宫格生意画布")').click();
    await hostPage.waitForTimeout(400);

    // 5. 来宾在 read_only 状态下打开白板与 12 工具：白板与滑块必须双锁定，同时收到房主的 Yjs 同步内容！
    await guestPage.locator('[data-whiteboard-trigger="true"]').click();
    await guestPage.locator('[data-whiteboard-open="true"]').waitFor({ state: 'visible', timeout: 10000 });
    await guestPage.locator('.wb-sync-pill.is-connected').waitFor({ state: 'visible', timeout: 8000 });
    await guestPage.locator('[data-wb-readonly="true"]').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await guestPage.locator('.wb-template-bar').count(), 0, '只读来宾不应显示模板编辑栏');
    assert.equal(await guestPage.locator('.wb-ask-btn').isDisabled(), true, '只读来宾不应能触发送交顾问点评');

    // 验证来宾通过 Yjs 实时同步拿到了房主插入的模板数据（触发 localStorage 持久化或 Yjs 同步缓存）
    await guestPage.waitForFunction(
      (sessionId) => {
        const raw = localStorage.getItem(`arkhe.wb.v1.${sessionId}`);
        return Boolean(raw && raw.length > 80);
      },
      sid,
      { timeout: 8000 },
    );

    // 验证来宾 12 小工具处于 read_only 锁定态
    await guestPage.locator('aside.right-panel button[data-tab="tools"]').click();
    await guestPage.locator('[data-ledger-readonly="true"]').waitFor({ state: 'visible', timeout: 5000 });
    const guestFirstSlider = guestPage.locator('.tt-panel input[type="range"]').first();
    await guestFirstSlider.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await guestFirstSlider.isDisabled(), true, '只读来宾的算账小工具滑块必须禁用');

    // 6. 房主放行来宾发言 -> 来宾白板只读横幅与滑块锁必须实时自动解除（无需刷新页面）
    const permRes = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/participants/${guestId}/permission`, {
      permission: 'speak',
    });
    assert.equal(permRes.status, 200);

    await guestPage.waitForFunction(
      () => {
        const wbRo = document.querySelector('[data-wb-readonly="true"]');
        const slider = document.querySelector('.tt-panel input[type="range"]');
        return !wbRo && Boolean(slider && !slider.hasAttribute('disabled'));
      },
      null,
      { timeout: 6000 },
    );
    await guestPage.locator('.wb-template-bar').waitFor({ state: 'visible', timeout: 5000 });

    // 7. 12 小工具滑块双向实时联动（房主 -> 来宾，以及来宾 -> 房主）
    await hostPage.locator('aside.right-panel button[data-tab="tools"]').click();
    const hostFirstSlider = hostPage.locator('.tt-panel input[type="range"]').first();
    await hostFirstSlider.waitFor({ state: 'visible', timeout: 5000 });

    // 7a. 房主拖动第一个滑块到 75（或 750 / 对应合法档位）
    const hostSliderMax = Number(await hostFirstSlider.getAttribute('max'));
    const hostTargetVal = hostSliderMax <= 100 ? '75' : '640';
    await hostFirstSlider.fill(hostTargetVal);

    await guestPage.waitForFunction(
      (expected) => {
        const slider = document.querySelector('.tt-panel input[type="range"]');
        return Boolean(slider && slider.value === expected);
      },
      hostTargetVal,
      { timeout: 6000 },
    );
    await guestPage.locator('[data-ledger-sync-banner="true"]').waitFor({ state: 'visible', timeout: 5000 });

    // 7b. 已放行来宾反向拖动第一个滑块到另一值 -> 房主侧毫秒同步并显示「老周 刚刚调整了数字」
    const guestTargetVal = hostSliderMax <= 100 ? '35' : '420';
    await guestFirstSlider.fill(guestTargetVal);

    await hostPage.waitForFunction(
      (expected) => {
        const slider = document.querySelector('.tt-panel input[type="range"]');
        return Boolean(slider && slider.value === expected);
      },
      guestTargetVal,
      { timeout: 6000 },
    );
    const remoteBadgeText = (await hostPage.locator('[data-ledger-sync-banner="true"]').textContent()) ?? '';
    assert.ok(remoteBadgeText.includes('老周'), `房主应看到「老周 刚刚调整了数字」提示，实际: ${remoteBadgeText}`);

    // 8. 一键送白板给顾问团分析（验证 HTTP 200 规范契约，不走 400 fallback）
    const [analyzeRes] = await Promise.all([
      hostPage.waitForResponse(
        (res) => res.url().includes(`/api/sessions/${sid}/whiteboard/analyze`) && res.request().method() === 'POST',
        { timeout: 15000 },
      ),
      hostPage.locator('.wb-ask-btn').click(),
    ]);
    assert.equal(analyzeRes.status(), 200, `whiteboard/analyze 应返回 HTTP 200，实际: ${analyzeRes.status()}`);
    const analyzeBody = await analyzeRes.json();
    assert.equal(analyzeBody.ok, true);
    assert.ok(Array.isArray(analyzeBody.extractedPoints) && analyzeBody.extractedPoints.length > 0);
    assert.ok(analyzeBody.whiteboardSnapshot && analyzeBody.messageId);

    // 9. 断言全流程双端零 console error、零 pageerror
    assert.deepEqual(pageErrors, [], `不允许出现任何未捕获 pageerror: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `不允许出现任何 console error: ${consoleErrors.join(' | ')}`);

    await hostCtx.close();
    await guestCtx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
