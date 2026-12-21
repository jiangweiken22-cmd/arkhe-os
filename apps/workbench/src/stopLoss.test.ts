import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractStopLoss } from './stopLoss.js';

const e2eDir = fileURLToPath(new URL('../../../fixtures/recordings/', import.meta.url));
const realGrill = JSON.parse(readFileSync(`${e2eDir}real-01.grill.json`, 'utf8')) as { answers: string[] };
const faultGrill = JSON.parse(readFileSync(`${e2eDir}fault-01.grill.json`, 'utf8')) as { answers: string[] };

const CASES: ReadonlyArray<[string, number | null]> = [
  ['¥50万', 500000],
  ['50w', 500000],
  ['50W', 500000],
  ['五十万', 500000],
  ['500000', 500000],
  ['500,000', 500000],
  ['50万元', 500000],
  ['1.5万', 15000],
  ['5k', 5000],
  ['2万5', 25000],
  ['两万五', 25000],
  ['三千五百元', 3500],
  ['三千五', 3500],
  ['一百二十万', 1200000],
  ['1,200,000 元', 1200000],
  ['十万', 100000],
  ['两万零五百', 20500],
  ['8000元', 8000],
  ['8000块', 8000],
  ['最多亏 3 万，预算 10 万', 30000],
  ['预算 10 万，最多亏 3 万', 30000],
  ['预算 2 万，其中网络 3000 元', 20000],
  ['2–3 万', 30000],
  ['不超过5万', 50000],
  ['3 个月内亏损不超过 8000', 8000],
  [realGrill.answers[4], 20000],
  [faultGrill.answers[4], 20000],
  ['3 个月', null],
  ['40%', null],
  ['15 张', null],
  ['没有预算', null],
  ['0', null],
  ['0元', null],
  ['几万块', null],
  ['数十万', null],
  ['5000美元', null],
  ['$5000', null],
  ['一号位负责', null],
  ['卖 2万张月卡', null],
  ['预算 300', null],
];

test('extractStopLoss 覆盖 thread-spec §4.2 全部用例', () => {
  for (const [input, expected] of CASES) {
    const res = extractStopLoss(input);
    assert.equal(res?.amount ?? null, expected, `input=${JSON.stringify(input)} got=${JSON.stringify(res)}`);
  }
});

test('extractStopLoss 返回 source 与 candidates 去重计数', () => {
  const real = extractStopLoss(realGrill.answers[4]);
  assert.deepEqual(real, { amount: 20000, source: '2 万元', candidates: 1 });

  const multi = extractStopLoss('预算 10 万，最多亏 3 万');
  assert.deepEqual(multi, { amount: 30000, source: '3 万', candidates: 2 });
});
