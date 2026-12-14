// SSR 冒烟实验：10 条手写受访者回答（每档 2 条）→ 三组锚点平均 PMF。用法：node ssr-smoke.mjs <模型目录>
const { embed: E0 } = await import('./embed-reference.mjs');

const model = 'ort-web+wordpiece';


const E = E0;
const SETS = [
  ['我肯定不会买这个。', '我大概不会买。', '说不好，可能买也可能不买。', '我挺可能会买的。', '我肯定会买，现在就想下单。'],
  ['完全没兴趣，不会花这个钱。', '有点兴趣，但多半不会掏钱。', '还在犹豫，要再看看。', '比较心动，很可能会买。', '非常想要，一定会买。'],
  ['这对我没用，不买。', '对我用处不大，应该不买。', '看情况，一半一半。', '对我挺有用，多半会买。', '正是我需要的，马上买。'],
];
const sets = []; for (const s of SETS) sets.push(await E(s));
const cos = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const pmf1 = (v, A) => { const g = A.map(a => (1 + cos(v, a)) / 2); const m = Math.min(...g); const n = g.map(x => x - m); const d = n.reduce((s, x) => s + x, 0); return n.map(x => x / d); };
const pmf = v => { const ps = sets.map(A => pmf1(v, A)); return ps[0].map((_, k) => ps.reduce((s, p) => s + p[k], 0) / ps.length); };
const resp = [
  [1, '这个价格太离谱了，我在家用wifi就能办公，完全没必要花这个钱。'],
  [1, '我不是自由职业，白天都在公司，这个跟我没关系。'],
  [2, '听起来还行，但我一周就去两三次，月卡不太划算，估计还是按次付吧。'],
  [2, '有点贵，除非再便宜一百多块，不然我应该不会办。'],
  [3, '要看环境怎么样，如果安静、网速快，我可以先试一个月看看。'],
  [3, '我还没想好，得看看下个月接的活多不多再决定。'],
  [4, '离家近，白天正好需要一个固定位置开会，599 能接受，大概率会办。'],
  [4, '比咖啡馆强多了，只要能保证有插座的位置，我应该会买。'],
  [5, '我每天都在这儿写代码，月卡比按次便宜多了，开售我第一个买。'],
  [5, '早就在等这个了，直接给我开一张。'],
];
const R = await E(resp.map(r => r[1]));
let hit = 0, adj = 0; const means = [];
for (let i = 0; i < resp.length; i++) {
  const p = pmf(R[i]); const mean = p.reduce((s, x, k) => s + x * (k + 1), 0); means.push([resp[i][0], mean]);
  const top = p.indexOf(Math.max(...p)) + 1; if (top === resp[i][0]) hit++; if (Math.abs(top - resp[i][0]) <= 1) adj++;
}
// Spearman between label and mean
const rank = xs => { const s = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = Array(xs.length); s.forEach(([, i], k) => r[i] = k); return r; };
const a = rank(means.map(m => m[0] + Math.random() * 1e-6)), b = rank(means.map(m => m[1]));
const n = a.length; const d2 = a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0); const rho = 1 - 6 * d2 / (n * (n * n - 1));
console.log(model, 'argmax exact', hit, '/10, within±1', adj, '/10, spearman', rho.toFixed(2));
console.log(' means by label:', [1,2,3,4,5].map(l => means.filter(m => m[0] === l).map(m => m[1].toFixed(2)).join('/')).join('  '));
