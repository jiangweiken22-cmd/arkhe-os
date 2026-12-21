// 真实端到端驱动：对已启动的 apps/server（不设 ARKHE_CASSETTE）走立项五问 → 结论汇总，把 SSE 事件流和结论写到 fixtures/recordings/。
// 用法：node scripts/e2e-real.mjs <name> [--resume <sessionId>]
// 服务端从 apps/server 目录启动，token 在 apps/server/.arkhe/token。
import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';

const base = process.env.ARKHE_URL ?? 'http://127.0.0.1:8787';
const token = readFileSync(process.env.ARKHE_TOKEN_FILE ?? 'apps/server/.arkhe/token', 'utf8').trim();
const [name = 'run', flag, resumeId] = process.argv.slice(2);
const dir = 'fixtures/recordings';
mkdirSync(dir, { recursive: true });
const eventsFile = `${dir}/${name}.events.ndjson`;

const api = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'x-arkhe-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await res.json();
  if (res.status >= 400) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`);
  return json;
};

const IDEA = '社区自习室工作日白天推出“远程办公工位”月卡：周边已有 6 位自由职业者按次付费连续两个月';
const ANSWERS = [
  '目前 6 位自由职业者按每次 35 元付费，近两个月每人每周平均来 3 次；其中 4 位口头表示愿意买 599 元的月卡。',
  '自习室有 40 个座位，工作日 9 点到 17 点上座率不到 30%；现有 2 名店员轮班，不需要新增人手，只加装 8 个带插座的独立工位。',
  '客户都住在 2 公里以内，自己到店，没有配送；获客靠门口海报和现有会员群，每获取一位客户成本约 50 元。',
  '月卡预付，按月开具增值税普通发票；个体户小规模纳税人，月销售额低于 10 万元免征增值税，不涉及账期。',
  '试点预算 2 万元用于工位改造和网络升级；如果三个月内月卡少于 15 张，或者白天上座率仍低于 40%，就停止并恢复原来的按次收费。',
];

let sid = resumeId;
if (flag !== '--resume') {
  ({ id: sid } = await api('POST', '/api/sessions', { edition: 'executive', locale: 'zh-CN', idea: IDEA }));
  const grill = [];
  for (const answer of ANSWERS) grill.push(await api('POST', `/api/sessions/${sid}/grill`, { answer }));
  grill.push(await api('POST', `/api/sessions/${sid}/grill`, { stopLossCny: 20000, owner: '林舟，自习室店长' }));
  writeFileSync(`${dir}/${name}.grill.json`, JSON.stringify({ sessionId: sid, idea: IDEA, answers: ANSWERS, statusAfterEach: grill }, null, 2));
  console.log('grill done, clarity', grill.at(-1).clarity);
  await api('POST', `/api/sessions/${sid}/run`);
} else {
  await api('POST', `/api/sessions/${sid}/resume`);
}
console.log('session', sid);

// 读 SSE：seat.delta 不落库，只记条数，其余事件原样写入 ndjson。遇到 verdict 或 suspended 结束。
// resume 时从文件里最后一个事件 id 续读，不重复写，也不会读到上次的 suspended。
let lastId = 0;
try { lastId = Math.max(0, ...readFileSync(eventsFile, 'utf8').trim().split('\n').map(l => JSON.parse(l).id)); } catch {}
const res = await fetch(`${base}/api/sessions/${sid}/events?token=${token}`, { headers: { 'last-event-id': String(lastId) } });
const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
let buf = '', deltas = 0;
for (;;) {
  const { value, done } = await reader.read();
  if (done) throw new Error('SSE closed early');
  buf += value;
  for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
    const frame = buf.slice(0, i);
    const data = /^data: (.*)$/m.exec(frame)?.[1];
    if (!data) continue;
    const ev = JSON.parse(data);
    if (ev.type === 'seat.delta') { deltas++; continue; }
    const id = /^id: (\d+)$/m.exec(frame)?.[1];
    appendFileSync(eventsFile, JSON.stringify({ id: Number(id), ...ev }) + '\n');
    console.log(id, ev.type, ev.seat ?? '', ev.to ?? '', ev.reason?.slice(0, 120) ?? '');
    if (ev.type === 'verdict') {
      writeFileSync(`${dir}/${name}.verdict.json`, JSON.stringify(ev.order, null, 2));
      writeFileSync(`${dir}/${name}.audit.json`, JSON.stringify(ev.audit, null, 2));
      console.log('verdict', ev.order.verdict, 'deltas', deltas);
      process.exit(0);
    }
    if (ev.type === 'state' && ev.to === 'suspended') { console.log('suspended, deltas', deltas); process.exit(2); }
  }
}
