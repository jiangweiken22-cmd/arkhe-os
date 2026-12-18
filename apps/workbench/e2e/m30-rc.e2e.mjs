// ArkheOS M3.0 全链路真进程 Playwright E2E 验收（固定 PORT=8790，零 Mock，真实 HTTP/SSE/SQLite/浏览器 DOM）
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readdirSync } from 'node:fs';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const PORT = Number(process.env.PORT ?? 8790);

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
  const workDir = mkdtempSync(join(tmpdir(), 'arkhe-m30-e2e-'));
  let cassettePath = cassetteRelPath ? resolve(repoRoot, cassetteRelPath) : undefined;
  if (cassettePath) {
    // 在临时目录生成包含 guest:coach:1:0 录制的离线 cassette，保持仓库 fixtures 只读零修改
    const raw = JSON.parse(readFileSync(cassettePath, 'utf8'));
    const replies = {
      ...(raw.replies ?? {}),
      'guest:coach:1:0':
        '之前已经投进去的钱，确实会让人不甘心现在就停。\n\n不过那笔花出去的钱不会因为再加投而回来，今天只需要单独算清楚：接下来这 2 万值不值得花。\n\n先把今天这件事放一放，用 48 小时收几笔真实预付单，再决定要不要继续投。',
    };
    cassettePath = join(workDir, 'e2e-cassette.json');
    writeFileSync(cassettePath, JSON.stringify({ ...raw, replies }, null, 2), 'utf8');
  }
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
      'x-arkhe-token': token,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test(`M3.0 全链路真进程 E2E（PORT=${PORT}）：首屏 5 胶囊 + 守好老本行 + 邀请真人/盲投/合伙人分身/CSV喂数 + 小工具联动 + 五列对比/派活 + 私密教练隔离`, async () => {
  const srv = await startRealServerOnPort(PORT, 'fixtures/golden/golden-01-go.json');
  const browser = await launchBrowser();
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    // 1. 首屏：5 种白话切入胶囊 + 独立「守好老本行」对照基准 + 首屏不挂右栏
    await page.goto(srv.url, { waitUntil: 'networkidle' });
    const starterCount = await page.locator('.starter-grid-5 .starter-card').count();
    assert.equal(starterCount, 5, '首屏开放模式应展示 5 张白话切入胶囊');
    const baselineBtn = page.locator('[data-baseline-hold="true"]');
    await baselineBtn.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await page.locator('aside.right-panel').count(), 0, '首屏未开口前绝不挂载右侧面板');
    assert.equal(await page.locator('[data-collab-trigger="true"]').count(), 0, '首屏空态顶栏不出现邀请真人按钮');

    // 点击「守好老本行」对照基准，应把对照话术带入输入框
    await baselineBtn.click();
    const draftAfterHold = await page.locator('textarea').inputValue();
    assert.ok(draftAfterHold.includes('守好老本行'), '点击对照基准应填入守好老本行对照文本');

    // 2. 创建一条真实业务会话并走到出结论（通过真实 API + 浏览器加载）
    const created = await api(srv.baseUrl, srv.token, 'POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'business_pitch',
      idea: '社区自习室工作日推出远程办公月卡，我已经投进去 15 万了必须翻本，今晚就定！',
    });
    assert.equal(created.status, 201);
    const sid = created.data.id;

    // 完成 5 问与止损/负责人，触发真实 run 到 issued
    const answers = [
      '周边 6 位自由职业者按次付费 35 元已持续两个月，4 位口头愿买 599 元月卡。',
      '现有 40 个座位，工作日白天上座率 30%，现有 2 名店员无需增人。',
      '客户住在 2 公里内自行到店，无配送，获客成本每单 50 元。',
      '预付月卡，开增值税普通发票，小规模纳税人月销低于 10 万免税，无账期。',
      '止损上限 20000 元，3 个月卖不到 15 张月卡立刻停手。',
    ];
    for (const answer of answers) {
      const r = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/grill`, { answer });
      assert.equal(r.status, 200);
    }
    const lockRes = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/grill`, {
      stopLossCny: 20000,
      owner: '林舟，全职店长',
    });
    assert.equal(lockRes.status, 200);
    const runRes = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/run`, {});
    assert.equal(runRes.status, 202);

    // 轮询等到 issued
    let snap = null;
    for (let i = 0; i < 60; i++) {
      const r = await api(srv.baseUrl, srv.token, 'GET', `/api/sessions/${sid}`);
      snap = r.data;
      if (snap?.state === 'issued') break;
      await new Promise((res) => setTimeout(res, 100));
    }
    assert.equal(snap?.state, 'issued', '真实服务应推进到 issued 结论状态');

    // 验证发起人私密教练与来宾隐私隔离（HTTP + DOM 真实链路）
    const coachEval = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/coach/evaluate`, {
      extraUserText: '我已经砸进去 30 万沉没成本了，不甘心停手，今晚必须拍板翻本！',
      round: 1,
    });
    assert.equal(coachEval.status, 200, '房主应可调用 /coach/evaluate');
    const hostSnap = await api(srv.baseUrl, srv.token, 'GET', `/api/sessions/${sid}`);
    assert.ok(Array.isArray(hostSnap.data.coachNotes), '房主快照应包含 coachNotes 字段');
    assert.ok(hostSnap.data.coachNotes.length > 0, '触发沉没成本与催促话术后房主应收到私密定心教练卡片');

    // 3. 在浏览器打开该会话，验证顶栏「邀请真人一起聊」→ InvitePanel + BlindVotePanel
    await page.goto('about:blank');
    await page.goto(`${srv.baseUrl}/#t=${srv.token}&s=${sid}`, { waitUntil: 'domcontentloaded' });
    await page.locator('.verdict').waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('.coach-card').first().waitFor({ state: 'visible', timeout: 5000 });

    const collabBtn = page.locator('[data-collab-trigger="true"]');
    await collabBtn.waitFor({ state: 'visible', timeout: 5000 });
    await collabBtn.click();

    const dialog = page.locator('[role="dialog"][aria-label="邀请真人一起聊"]');
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    await dialog.locator('button:has-text("生成一次性入房链接")').click();
    await dialog.locator('.m33-qr-img').waitFor({ state: 'visible', timeout: 5000 });
    const inviteUrlText = (await dialog.locator('.m33-url-code').textContent())?.trim() ?? '';
    assert.ok(inviteUrlText.includes('#j=') || inviteUrlText.includes('#join='), `应生成带 #j= 或 #join= 的一次性短链，实际: ${inviteUrlText}`);

    // 用真实来宾核销该一次性短链，验证来宾视角完全看不到 coachNotes（HTTP + DOM 双重隐私硬隔离）
    const inviteParams = new URLSearchParams(inviteUrlText.split('#')[1] ?? '');
    const inviteToken = inviteParams.get('j') ?? inviteParams.get('join');
    assert.ok(inviteToken, '应从短链提取到 inviteToken');
    const redeemRes = await fetch(`${srv.baseUrl}/api/invites/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: inviteToken, displayName: '合伙人老周', roleTitle: '运营' }),
    });
    assert.equal(redeemRes.status, 200, '来宾一次性短链应核销成功');
    const redeemBody = await redeemRes.json();
    const guestSnapRes = await api(srv.baseUrl, redeemBody.participantToken, 'GET', `/api/sessions/${sid}`);
    assert.equal(guestSnapRes.status, 200, '来宾应能只读查看房间快照');
    assert.equal(
      guestSnapRes.data.coachNotes,
      undefined,
      '硬隐私红线：来宾 HTTP 响应绝不能包含发起人私密定心教练字段',
    );
    const guestCoachForbidden = await api(srv.baseUrl, redeemBody.participantToken, 'POST', `/api/sessions/${sid}/coach/evaluate`, {
      extraUserText: '尝试越权拉取教练',
    });
    assert.equal(guestCoachForbidden.status, 403, '来宾越权调用 /coach/evaluate 必须被 403 拦截');

    // 在独立无痕浏览器上下文里以真实来宾令牌打开该会话，验证 DOM 零 .coach-card 泄漏
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestPage = await guestCtx.newPage();
    await guestPage.addInitScript((tok) => {
      sessionStorage.setItem('arkhe.participant.token', tok);
    }, redeemBody.participantToken);
    await guestPage.goto(`${srv.baseUrl}/#s=${sid}`, { waitUntil: 'domcontentloaded' });
    await guestPage.locator('.verdict').waitFor({ state: 'visible', timeout: 8000 });
    assert.equal(await guestPage.locator('.coach-card').count(), 0, '硬隐私红线：来宾浏览器 DOM 绝不能渲染 .coach-card');
    await guestCtx.close();

    // 切换到「开聊前盲投表态」页签并跑通开投→投票→提前开票
    await dialog.locator('button[role="tab"]:has-text("盲投")').click();
    await dialog.locator('button:has-text("发起 30 秒盲投")').click();
    await dialog.locator('button:has-text("支持做")').click();
    await dialog.locator('input[aria-label="你的投票理由"]').fill('先拿 2 万试点可控');
    await dialog.locator('button:has-text("锁住我的底牌")').click();
    await dialog.locator('button:has-text("提前开票")').click();
    await dialog.locator('.m33-ballot-row').first().waitFor({ state: 'visible', timeout: 5000 });
    await dialog.locator('button[aria-label="关闭窗口"]').click();

    // 4. 验证右侧栏「帮我想」12 个小工具渐进披露与滑块联动 + 「在场班子」合伙人分身入口
    const toolsTab = page.locator('aside.right-panel button[data-tab="tools"]');
    await toolsTab.click();
    await page.locator('.tt-panel').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.tt-more-btn').click();
    const toolItems = await page.locator('.tt-grid-item').count();
    assert.equal(toolItems, 12, '展开后应呈现全部 12 个白话思考小工具');

    const seatsTab = page.locator('aside.right-panel button[data-tab="seats"]');
    await seatsTab.click();
    const partnerToggle = page.locator('aside.right-panel button:has-text("建合伙人分身")');
    await partnerToggle.waitFor({ state: 'visible', timeout: 5000 });
    await partnerToggle.click();
    await page.locator('.rp-partner-body .m33-panel').waitFor({ state: 'visible', timeout: 5000 });

    // 5. 验证 Composer 本地 CSV 拖入/回形针喂数
    const csvPath = join(srv.workDir, 'monthly-sales.csv');
    writeFileSync(csvPath, '月份,客单价,月订单数,毛利\n1月,599,18,7200\n2月,599,24,9600\n', 'utf8');
    await page.locator('.composer-shell input[type="file"]').setInputFiles(csvPath);
    await page.locator('.m33-feed-chip').waitFor({ state: 'visible', timeout: 5000 });
    const chipText = await page.locator('.m33-feed-chip').textContent();
    assert.ok(chipText?.includes('monthly-sales.csv'), '上传本地 CSV 后应在输入框上方展示文件标签');

    // 6. 验证结论卡下方「并排比一比」五列对照表与确认后派活入口
    const compareBtn = page.locator('.verdict button:has-text("并排比一比")').first();
    await compareBtn.waitFor({ state: 'visible', timeout: 5000 });
    await compareBtn.click();
    const compareTable = page.locator('.m34-compare-table');
    await compareTable.waitFor({ state: 'visible', timeout: 5000 });
    const headerText = (await compareTable.locator('thead').textContent()) ?? '';
    for (const col of ['投多少钱', '最坏亏多少', '多久回本', '谁反对', '48 小时第一步']) {
      assert.ok(headerText.includes(col), `五列对照表应包含列「${col}」`);
    }

    // 验证 BotDispatchAction 按钮存在（未确认绝不自动派活）
    await page.locator('.m34-dispatch-wrap, button:has-text("派给本机"), button:has-text("48 小时")').first().waitFor({ state: 'visible', timeout: 5000 });

    // 7. 检查桌面端零横向溢出 & 零未捕获前端报错
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, '桌面端视口不应出现横向溢出');
    assert.deepEqual(pageErrors, [], `页面不应存在未捕获异常: ${pageErrors.join('; ')}`);

    await context.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
