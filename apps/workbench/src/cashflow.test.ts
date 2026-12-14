import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWhatIfCashflow, computeCashflowSummary, cumulative12, formatAxisCny } from './cashflow.js';

test('cumulative12 正确计算 12 个月累计现金流', () => {
  const cum = cumulative12([1000, -500, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 500]);
  assert.equal(cum.length, 12);
  assert.equal(cum[0], 1000);
  assert.equal(cum[1], 500);
  assert.equal(cum[2], 2500);
  assert.equal(cum[11], 3000);
});

test('computeCashflowSummary 正确识别最差回撤点与触及止损月份', () => {
  const summary = computeCashflowSummary({
    optimistic: [5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000],
    base: [-8000, -8000, -5000, 3000, 6000, 8000, 8000, 8000, 8000, 8000, 8000, 8000],
    pessimistic: [-12000, -10000, -6000, -2000, 1000, 2000, 2000, 2000, 2000, 2000, 2000, 2000],
    stopLossCny: 20000,
    sourceUtteranceId: 'cost_analyst@1',
  });

  assert.equal(summary.baseTotal, 44000);
  assert.equal(summary.worstDrawdown, -30000);
  assert.equal(summary.pessimisticBreachMonth, 2); // -12000 + -10000 = -22000 <= -20000
  assert.equal(summary.baseBreachMonth, 3); // -8000 - 8000 - 5000 = -21000 <= -20000
  assert.ok(summary.yMin < -30000);
  assert.ok(summary.yMax > 60000);
});

test('computeCashflowSummary 在未触及止损线时返回 null', () => {
  const summary = computeCashflowSummary({
    optimistic: Array(12).fill(10000),
    base: Array(12).fill(5000),
    pessimistic: Array(12).fill(1000),
    stopLossCny: 50000,
    sourceUtteranceId: 'cost_analyst@1',
  });
  assert.equal(summary.baseTotal, 60000);
  assert.equal(summary.worstDrawdown, 1000);
  assert.equal(summary.pessimisticBreachMonth, null);
  assert.equal(summary.baseBreachMonth, null);
  assert.ok(summary.yMin <= -50000);
});

test('formatAxisCny 格式化万/千/负数刻度', () => {
  assert.equal(formatAxisCny(0), '0');
  assert.equal(formatAxisCny(25000), '2.5万');
  assert.equal(formatAxisCny(-50000), '-5万');
  assert.equal(formatAxisCny(3000), '3k');
});

test('applyWhatIfCashflow 在 0/0 时返回原基准，拖动收入与成本滑块时单调重算并更新触线月份', () => {
  const cf = {
    optimistic: [5000, 6000, 7000, 8000, 8000, 8000, 8000, 8000, 8000, 8000, 8000, 8000],
    base: [-6000, -6000, -2000, 4000, 6000, 6000, 6000, 6000, 6000, 6000, 6000, 6000],
    pessimistic: [-9000, -8000, -2500, 1000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000],
    stopLossCny: 20000,
    sourceUtteranceId: 'cost_analyst@1',
  };

  // 0% / 0% 与原基准完全一致
  assert.equal(applyWhatIfCashflow(cf, 0, 0), cf);
  const baseSummary = computeCashflowSummary(cf);
  assert.equal(baseSummary.pessimisticBreachMonth, null); // -9000 - 8000 - 2000 = -19000 > -20000

  // 收入 -30%、成本 +20%：悲观现金流恶化并触发止损线
  const worse = applyWhatIfCashflow(cf, -30, 20);
  const worseSummary = computeCashflowSummary(worse);
  assert.ok(worseSummary.baseTotal < baseSummary.baseTotal);
  assert.ok(worseSummary.worstDrawdown < baseSummary.worstDrawdown);
  assert.equal(worseSummary.pessimisticBreachMonth, 2);

  // 收入 +30%、成本 -20%：三态曲线保持顺序且净现金显著改善
  const better = applyWhatIfCashflow(cf, 30, -20);
  const betterSummary = computeCashflowSummary(better);
  assert.ok(betterSummary.baseTotal > baseSummary.baseTotal);
  for (let i = 0; i < 12; i++) {
    assert.ok(better.pessimistic[i] <= better.base[i]);
    assert.ok(better.base[i] <= better.optimistic[i]);
  }
});
