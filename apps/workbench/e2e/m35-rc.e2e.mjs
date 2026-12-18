// ArkheOS M3.5 全链路真进程 Playwright E2E 终验（零 Mock，真实 HTTP/SSE/SQLite/多浏览器上下文）
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const PORT = Number(process.env.PORT ?? 8794);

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
  const workDir = mkdtempSync(join(tmpdir(), 'arkhe-m35-e2e-'));
  let cassettePath = cassetteRelPath ? resolve(repoRoot, cassetteRelPath) : undefined;
  if (cassettePath) {
    const raw = JSON.parse(readFileSync(cassettePath, 'utf8'));
    const replies = {
      ...(raw.replies ?? {}),
      'guest:coach:1:0':
        '私密心智提醒-绝不外泄标记：之前投入的钱已经花出去了，不值得为了翻本今晚仓促拍板。\n\n先把情绪放一放，明早对照账本再决定。\n\n明天上午只做一件事：先找两位真实老客户核对续费意愿。',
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
      ...(token ? { 'x-arkhe-token': token } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test(`M3.5 全链路真进程 E2E（PORT=${PORT}）：双语切换 + 成人/少年双入口 + 5 币种持久化 + 纯 @真人实时 SSE 零 AI 抢答 + 来宾只读锁与对比认证 + 异步盲投 + 只读简报页与私密教练物理隔离 + 多工作区认证`, async () => {
  const srv = await startRealServerOnPort(PORT, 'fixtures/golden/golden-01-go.json');
  const browser = await launchBrowser();
  const pageErrors = [];

  try {
    const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const hostPage = await hostCtx.newPage();
    hostPage.on('pageerror', (err) => pageErrors.push(`host: ${String(err)}`));

    // 1. 首屏：中英文一键切换 + 成人决策/少年思考双入口
    await hostPage.goto(srv.url, { waitUntil: 'networkidle' });
    await hostPage.locator('button[data-edition="executive"]').waitFor({ state: 'visible', timeout: 5000 });
    await hostPage.locator('button[data-edition="spark"]').waitFor({ state: 'visible', timeout: 5000 });

    // 切少年思考入口
    await hostPage.locator('button[data-edition="spark"]').click();
    const sparkHeading = (await hostPage.locator('.empty-title').textContent()) ?? '';
    assert.ok(sparkHeading.includes('纠结什么'), `少年思考入口应更新主标题，实际: ${sparkHeading}`);

    // 一键切换英文
    await hostPage.locator('.lang-pill').first().click();
    const enLang = await hostPage.evaluate(() => document.documentElement.lang);
    assert.equal(enLang, 'en-US', '点击 EN 按钮后 html lang 应切换为 en-US');
    const enHeading = (await hostPage.locator('.empty-title').textContent()) ?? '';
    assert.ok(enHeading.includes('What are you deciding'), `英文少年入口标题应切换为英文，实际: ${enHeading}`);

    // 切回成人决策 + 切回中文
    await hostPage.locator('button[data-edition="executive"]').click();
    await hostPage.locator('.lang-pill').first().click();
    const zhLang = await hostPage.evaluate(() => document.documentElement.lang);
    assert.equal(zhLang, 'zh-CN', '点击中文按钮后 html lang 应切回 zh-CN');

    // 2. 创建两个真实会话（主会话走到 issued + 另一无关会话用于跨会话来宾越权校验）
    const otherSess = await api(srv.baseUrl, srv.token, 'POST', '/api/sessions', {
      edition: 'spark',
      locale: 'zh-CN',
      mode: 'open_inquiry',
      idea: '校园二手书共享摊位试水',
    });
    assert.equal(otherSess.status, 201);
    const otherSid = otherSess.data.id;

    const created = await api(srv.baseUrl, srv.token, 'POST', '/api/sessions', {
      edition: 'executive',
      locale: 'zh-CN',
      mode: 'business_pitch',
      idea: '社区自习室工作日推出远程办公月卡，我已经投进去 15 万了必须翻本，今晚就定！',
    });
    assert.equal(created.status, 201);
    const sid = created.data.id;

    for (const answer of [
      '周边 6 位自由职业者按次付费 35 元已持续两个月，4 位口头愿买 599 元月卡。',
      '现有 40 个座位，工作日白天上座率 30%，现有 2 名店员无需增人。',
      '客户住在 2 公里内自行到店，无配送，获客成本每单 50 元。',
      '预付月卡，开增值税普通发票，小规模纳税人月销低于 10 万免税，无账期。',
      '止损上限 20000 元，3 个月卖不到 15 张月卡立刻停手。',
    ]) {
      assert.equal((await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/grill`, { answer })).status, 200);
    }
    assert.equal(
      (await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/grill`, { stopLossCny: 20000, owner: '林舟，全职店长' })).status,
      200,
    );
    assert.equal((await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/run`, {})).status, 202);

    let snap = null;
    for (let i = 0; i < 60; i++) {
      const r = await api(srv.baseUrl, srv.token, 'GET', `/api/sessions/${sid}`);
      snap = r.data;
      if (snap?.state === 'issued') break;
      await new Promise((res) => setTimeout(res, 100));
    }
    assert.equal(snap?.state, 'issued');

    // 触发房主私密定心教练
    const coachEval = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/coach/evaluate`, {
      extraUserText: '我已经砸进去 30 万沉没成本了，不甘心停手，今晚必须拍板！',
      round: 1,
    });
    assert.equal(coachEval.status, 200);

    // 打开该会话并验证房主看到私密定心卡片
    await hostPage.goto('about:blank');
    await hostPage.goto(`${srv.baseUrl}/#t=${srv.token}&s=${sid}`, { waitUntil: 'domcontentloaded' });
    await hostPage.locator('.verdict').waitFor({ state: 'visible', timeout: 8000 });
    await hostPage.locator('.coach-card').first().waitFor({ state: 'visible', timeout: 5000 });

    // 3. 验证 5 种币种一键切换（CNY / USD / EUR / GBP / SGD）并真实持久化到服务端 /ledger
    await hostPage.locator('aside.right-panel button[data-tab="tools"]').click();
    await hostPage.locator('.tt-currency-pills').waitFor({ state: 'visible', timeout: 5000 });
    const currencyChecks = [
      ['CNY', '¥'],
      ['USD', '$'],
      ['EUR', '€'],
      ['GBP', '£'],
      ['SGD', 'S$'],
    ];
    for (const [code, sym] of currencyChecks) {
      await hostPage.locator(`.tt-currency-pills button:has-text("${code}")`).click();
      const kpiText = (await hostPage.locator('.tt-panel .tt-kpi-grid').textContent()) ?? '';
      assert.ok(kpiText.includes(sym), `切换到 ${code} 后小工具金额应展示符号 ${sym}，实际: ${kpiText}`);
    }
    // 稍等 PUT /ledger 异步落库，验证服务端持久化为 SGD
    let savedCurrency = null;
    for (let i = 0; i < 20; i++) {
      const lr = await api(srv.baseUrl, srv.token, 'GET', `/api/sessions/${sid}/ledger`);
      if (lr.data?.ledgerState?.currency === 'SGD') {
        savedCurrency = lr.data.ledgerState.currency;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(savedCurrency, 'SGD', '切换币种为 SGD 后应持久化到服务端单账本 /ledger');

    // 4. 邀请真人同事入房 + 验证来宾只读锁 + 对比认证隔离 + 放行发言 + 纯 @真人实时 SSE 零 AI 抢答
    const inv = await api(srv.baseUrl, srv.token, 'POST', `/api/sessions/${sid}/invites`, { label: '合伙人老周' });
    assert.equal(inv.status, 201);
    const redeem = await api(srv.baseUrl, null, 'POST', '/api/invites/redeem', {
      token: inv.data.token,
      displayName: '合伙人老周',
      roleTitle: '运营',
    });
    assert.equal(redeem.status, 200);
    const guestToken = redeem.data.participantToken;

    // 校验来宾对比认证：自己所在房间 /compare 返回 200，跨房间 /compare 返回 403，主机 /calibration 返回 403
    assert.equal((await api(srv.baseUrl, guestToken, 'GET', `/api/m34/sessions/${sid}/compare`)).status, 200);
    assert.equal((await api(srv.baseUrl, guestToken, 'GET', `/api/m34/sessions/${otherSid}/compare`)).status, 403);
    assert.equal((await api(srv.baseUrl, guestToken, 'GET', '/api/m34/calibration')).status, 403);

    // 独立无痕上下文打开来宾视图
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestPage = await guestCtx.newPage();
    guestPage.on('pageerror', (err) => pageErrors.push(`guest: ${String(err)}`));
    await guestPage.addInitScript((tok) => {
      sessionStorage.setItem('arkhe.participant.token', tok);
    }, guestToken);
    await guestPage.goto(`${srv.baseUrl}/#s=${sid}`, { waitUntil: 'domcontentloaded' });
    await guestPage.locator('.verdict').waitFor({ state: 'visible', timeout: 8000 });

    // 验证来宾私密教练物理隔离（DOM 零 .coach-card）+ 只读锁（输入框 disabled）
    assert.equal(await guestPage.locator('.coach-card').count(), 0, '来宾 DOM 绝不能渲染私密教练卡片');
    assert.equal(await guestPage.locator('.composer-shell textarea').isDisabled(), true, '来宾默认只读旁听，输入框必须处于禁用状态');

    // 房主在 InvitePanel 点击「放行发言」
    await hostPage.locator('[data-collab-trigger="true"]').click();
    const dialog = hostPage.locator('[role="dialog"][aria-label="邀请真人一起聊"]');
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    await dialog.locator('button:has-text("放行发言")').click();

    // 来宾页面通过 SSE room.participant 实时解锁输入框！
    await guestPage.waitForFunction(
      () => {
        const ta = document.querySelector('.composer-shell textarea');
        return Boolean(ta && !ta.hasAttribute('disabled'));
      },
      null,
      { timeout: 6000 },
    );

    // 5. 跨时区异步盲投（durationSeconds: 0，不走 30s 倒计时，全员投完自动揭晓）
    await dialog.locator('button[role="tab"]:has-text("盲投")').click();
    await dialog.locator('button[role="radio"]:has-text("跨时区异步")').click();
    await dialog.locator('button:has-text("发起异步盲投")').click();
    await dialog.locator('button:has-text("立即手动开票")').waitFor({ state: 'visible', timeout: 5000 });

    // 验证来宾顶部实时出现跨时区异步盲投横幅（通过 SSE blind_vote.update）
    const guestBanner = guestPage.locator('[data-live-blind-vote="true"]');
    await guestBanner.waitFor({ state: 'visible', timeout: 6000 });
    const bannerText = (await guestBanner.textContent()) ?? '';
    assert.ok(bannerText.includes('跨时区异步'), `来宾顶部横幅应显示异步手动开票模式，实际: ${bannerText}`);

    // 房主先投一票（不揭晓）
    await dialog.locator('button[role="radio"]:has-text("支持做")').click();
    await dialog.locator('input[aria-label="你的投票理由"]').fill('老客已有 4 位明确意向');
    await dialog.locator('button:has-text("锁住我的底牌")').click();
    await dialog.locator('button[aria-label="关闭窗口"]').click();

    // 来宾点横幅「去投票 →」并投出第 2 票 → 触发全员投完自动开票
    await guestBanner.locator('button:has-text("去投票")').click();
    const guestDialog = guestPage.locator('[role="dialog"][aria-label="邀请真人一起聊"]');
    await guestDialog.locator('button[role="radio"]:has-text("先别做")').click();
    await guestDialog.locator('input[aria-label="你的投票理由"]').fill('先收齐定金再排班');
    await guestDialog.locator('button:has-text("锁住我的底牌")').click();
    await guestDialog.locator('.m33-ballot-row').first().waitFor({ state: 'visible', timeout: 6000 });
    await guestDialog.locator('button[aria-label="关闭窗口"]').click();

    // 6. 纯 @真人（不触发 AI 抢答，实时 SSE 渲染真人消息气泡到双方页面）
    const aiRepliesBefore = await hostPage.locator('.orca-chat-reply').count();
    await hostPage.locator('.composer-shell textarea').fill('@合伙人老周 我们明天先找 4 位老客收体验月卡定金，你看行不行？');
    await hostPage.locator('.composer-shell textarea').press('Enter');

    await hostPage.locator('.orca-human-msg:has-text("体验月卡定金")').waitFor({ state: 'visible', timeout: 6000 });
    await guestPage.locator('.orca-human-msg:has-text("体验月卡定金")').waitFor({ state: 'visible', timeout: 6000 });
    const aiRepliesAfter = await hostPage.locator('.orca-chat-reply').count();
    assert.equal(aiRepliesAfter, aiRepliesBefore, '纯 @真人 绝不能触发任何 AI 顾问抢答');

    await guestCtx.close();

    // 7. 生成只读简报链接并在全新无鉴权浏览器上下文打开验证（隐藏金额 + 严禁泄露私密教练）
    await hostPage.locator('.verdict button:has-text("生成只读简报链接")').click();
    await hostPage.locator('.v-share-box button:has-text("生成并复制只读链接")').click();
    const shareInput = hostPage.locator('input[aria-label="只读简报链接"]');
    await shareInput.waitFor({ state: 'visible', timeout: 5000 });
    const rawShareUrl = (await shareInput.inputValue()).trim();
    assert.ok(rawShareUrl.includes('#share='), `应生成服务端签发的 #share= 链接，实际: ${rawShareUrl}`);
    const shareHash = rawShareUrl.slice(rawShareUrl.indexOf('#share='));
    const localShareUrl = `${srv.baseUrl}/${shareHash}`;

    const shareCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const sharePage = await shareCtx.newPage();
    sharePage.on('pageerror', (err) => pageErrors.push(`share: ${String(err)}`));
    await sharePage.goto(localShareUrl, { waitUntil: 'networkidle' });
    await sharePage.locator('.share-view-title').waitFor({ state: 'visible', timeout: 6000 });
    const shareBodyText = (await sharePage.locator('.share-view-card').textContent()) ?? '';
    assert.ok(shareBodyText.includes('具体金额已隐藏'), '只读简报页应明确显示具体金额已隐藏');
    assert.ok(!shareBodyText.includes('私密心智提醒-绝不外泄标记'), '只读简报页绝不能泄露任何私密教练内容');
    assert.ok(!shareBodyText.includes('15 万'), '勾选隐藏金额后简报页绝不能泄露原始 15 万金额');
    await shareCtx.close();

    // 8. 多工作区远程口令认证门（WorkspaceAuthGate → POST /api/workspaces/auth）
    const remoteCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const remotePage = await remoteCtx.newPage();
    remotePage.on('pageerror', (err) => pageErrors.push(`remote: ${String(err)}`));
    await remotePage.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
    await remotePage.locator('input[aria-label="工作区编号"]').fill('team-e2e-alpha');
    await remotePage.locator('input[aria-label="工作区口令"]').fill('alpha-secret-2026');
    await remotePage.locator('button:has-text("进入工作区")').click();
    await remotePage.locator('button[data-edition="executive"]').waitFor({ state: 'visible', timeout: 6000 });
    const wsToken = await remotePage.evaluate(() => sessionStorage.getItem('arkhe.server.token'));
    assert.ok(wsToken && wsToken.length > 10, '通过 WorkspaceAuthGate 认证后应成功获取并保存作用域令牌');
    // 验证该隔离工作区无法访问默认空间的会话（403）
    assert.equal((await api(srv.baseUrl, wsToken, 'GET', `/api/sessions/${sid}`)).status, 403);
    await remoteCtx.close();

    assert.deepEqual(pageErrors, [], `所有浏览器上下文均不应存在未捕获异常: ${pageErrors.join('; ')}`);
    await hostCtx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
