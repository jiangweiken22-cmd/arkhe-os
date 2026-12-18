import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { createServer as createViteServer } from 'vite';
import {
  appendUndecidedPremise,
  applyBaselineHoldToDraft,
  BASELINE_HOLD_STARTER,
  extractUndecidedPremiseLabel,
  formatUndecidedPremisesBanner,
  loadUndecidedPremises,
  mergeUndecidedPremises,
  OPEN_INQUIRY_STARTERS,
  saveUndecidedPremises,
  ZERO_PRESSURE_EXIT_LABEL,
} from './m19Helpers.js';
import type { VerdictItem } from './thread.js';
import {
  plainBlockerReason,
  plainMissingFactors,
  plainSuspendReason,
  plainThinkingHeadline,
  plainVerdictHeadline,
} from './plainCopy.js';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
// 兼容 tsc 编译到 build/ 目录运行测试：从当前目录向上定位 apps/workbench/src
const WORKBENCH_ROOT = THIS_DIR.endsWith('/build') || THIS_DIR.endsWith('\\build')
  ? resolve(THIS_DIR, '..')
  : resolve(THIS_DIR, '..');
const WORKBENCH_SRC = join(WORKBENCH_ROOT, 'src');
const REPO_ROOT = resolve(WORKBENCH_ROOT, '../..');

/**
 * Opus 5.5 定稿反黑话门禁禁词表（opus-m3-plain-ux-and-coach-spec.md §六）
 * 限定扫描真实渲染路径，零盲扫假阳性。
 */
const BANNED: readonly string[] = [
  // 英文缩写、底层系统词与商学院黑话
  'VoI', 'Base-0', 'Worktree', 'Scenario Diff', 'NPV', 'EV 决策树', 'BMC', 'Ansoff',
  '7 Powers', 'Kano', 'CCC', 'Slicing Pie', 'Pre-Mortem', 'BATNA', 'ShadowBox',
  'Brier', 'Kelly', 'Sharpe', 'ACT', 'Ego Depletion', 'orcad', 'Ollama', 'PII',
  'Van Westendorp', 'Worker', 'Agent', 'Cassette', 'SSR', 'Needs you', 'Bots',
  'Unit Economics', 'Sunk Cost', 'Liquidation Preference', 'Anti-Dilution',
  'Value Proposition', 'Synergy', 'Paradigm', 'Echo Chamber', 'Hard Veto',
  // 中文黑话与内部战略标签（严禁出现在界面文案中）
  '信息增益', '认知拓扑', '分诊', '机会成本基准', '反事实', '净现值', '单向门', '双向门',
  '思考帽', '平行思维', '非对称赔率', '认知解离', '斯多葛', '凯利', '夏普', '量化分',
  '一票否决', '回音室', '门禁', '清晰度', '席位', '推演', '编排底座', '脱敏', '赋能',
  '抓手', '颗粒度', '闭环', '对齐', '链路', '透镜', '业态', '重推',
  '沉没成本隔离法', '单位经济模型', '优先清算权', '反稀释',
  'AI教育出海', 'OPC辅助', '跨境咨询', '远程教学',
];

const VISIBLE_JSX_ATTRS = new Set(['aria-label', 'title', 'placeholder']);
const SHELL_COPY_EXPORT_ONLY_KEYS = new Set([
  'sharpe',
  'sharpePlain',
  'kelly',
  'kellyPlain',
  'kellyDetail',
]);

function matchesBannedTerm(text: string, term: string): boolean {
  if (/^[A-Za-z0-9 -]+$/.test(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 英文缩写/词按词边界匹配，避免把 "active" 误判成 "ACT"
    const re = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, term.length <= 4 ? '' : 'i');
    return re.test(text);
  }
  return text.includes(term);
}

interface Violation {
  file: string;
  line: number;
  term: string;
  excerpt: string;
}

function checkText(
  sf: ts.SourceFile,
  relFile: string,
  node: ts.Node,
  text: string,
  out: Violation[],
) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  for (const term of BANNED) {
    if (matchesBannedTerm(clean, term)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      out.push({ file: relFile, line, term, excerpt: clean.slice(0, 80) });
    }
  }
}

function hasAuditDetailAttr(attrs: ts.JsxAttributes): boolean {
  return attrs.properties.some(
    (p) => ts.isJsxAttribute(p) && p.name.getText() === 'data-audit-detail',
  );
}

function collectStringsInExpr(
  sf: ts.SourceFile,
  relFile: string,
  node: ts.Node,
  out: Violation[],
) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    checkText(sf, relFile, node, node.text, out);
    return;
  }
  if (ts.isTemplateExpression(node)) {
    checkText(sf, relFile, node.head, node.head.text, out);
    for (const span of node.templateSpans) {
      checkText(sf, relFile, span.literal, span.literal.text, out);
      // 递归检查插值里的三元字符串等
      collectStringsInExpr(sf, relFile, span.expression, out);
    }
    return;
  }
  // 跳过类型/属性访问/比较等非展示字面量（如 mode === 'open_inquiry'）
  if (ts.isBinaryExpression(node) && [
    ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ].includes(node.operatorToken.kind)) {
    return;
  }
  if (ts.isCallExpression(node)) {
    // 只扫描明确用于拼接文案的数组/函数参数，跳过 className/format/split 等纯符号调用
    const callee = node.expression.getText(sf);
    if (/(?:split|join|replace|slice|startsWith|endsWith|includes|test|match|getItem|setItem)$/.test(callee)) {
      return;
    }
  }
  if (ts.isConditionalExpression(node)) {
    collectStringsInExpr(sf, relFile, node.whenTrue, out);
    collectStringsInExpr(sf, relFile, node.whenFalse, out);
    return;
  }
  if (ts.isBinaryExpression(node) && (
    node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    || node.operatorToken.kind === ts.SyntaxKind.BarBarToken
    || node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
  )) {
    collectStringsInExpr(sf, relFile, node.right, out);
    return;
  }
  ts.forEachChild(node, (child) => collectStringsInExpr(sf, relFile, child, out));
}

function scanTsxRenderedPaths(absPath: string, relFile: string, out: Violation[]) {
  const src = readFileSync(absPath, 'utf8');
  const sf = ts.createSourceFile(absPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  const visit = (node: ts.Node) => {
    // 跳过 data-audit-detail 标记的 B 档折叠区子树（Opus §六 明确豁免）
    if (ts.isJsxElement(node) && hasAuditDetailAttr(node.openingElement.attributes)) {
      return;
    }
    if (ts.isJsxSelfClosingElement(node) && hasAuditDetailAttr(node.attributes)) {
      return;
    }

    if (ts.isJsxText(node)) {
      checkText(sf, relFile, node, node.getText(sf), out);
      return;
    }
    if (ts.isJsxAttribute(node)) {
      const attrName = node.name.getText(sf);
      if (VISIBLE_JSX_ATTRS.has(attrName) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          checkText(sf, relFile, node.initializer, node.initializer.text, out);
        } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          collectStringsInExpr(sf, relFile, node.initializer.expression, out);
        }
      }
      return;
    }
    if (ts.isJsxExpression(node) && node.expression) {
      // 若表达式内含嵌套 JSX，继续递归遍历 JSX；否则提取直接渲染的字符串字面量
      let hasNestedJsx = false;
      const detectJsx = (n: ts.Node) => {
        if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
          hasNestedJsx = true;
          return;
        }
        ts.forEachChild(n, detectJsx);
      };
      detectJsx(node.expression);
      if (hasNestedJsx) {
        ts.forEachChild(node.expression, visit);
      } else {
        collectStringsInExpr(sf, relFile, node.expression, out);
      }
      return;
    }

    // 扫描 RightPanel.tsx 等文件中的 *_LABELS 常量对象
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /_LABELS$/.test(node.name.text) && node.initializer) {
      collectAllStringsInObject(sf, relFile, node.initializer, new Set(), out);
      return;
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
}

function collectAllStringsInObject(
  sf: ts.SourceFile,
  relFile: string,
  node: ts.Node,
  skipKeys: ReadonlySet<string>,
  out: Violation[],
) {
  const walk = (n: ts.Node) => {
    if (ts.isPropertyAssignment(n)) {
      const key = ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) ? n.name.text : n.name.getText(sf);
      if (skipKeys.has(key)) return;
      walk(n.initializer);
      return;
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      checkText(sf, relFile, n, n.text, out);
      return;
    }
    if (ts.isTemplateExpression(n)) {
      checkText(sf, relFile, n.head, n.head.text, out);
      for (const span of n.templateSpans) {
        checkText(sf, relFile, span.literal, span.literal.text, out);
      }
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
}

function scanNamedConst(
  absPath: string,
  relFile: string,
  constName: string,
  skipKeys: ReadonlySet<string>,
  out: Violation[],
) {
  const src = readFileSync(absPath, 'utf8');
  const sf = ts.createSourceFile(absPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === constName && node.initializer) {
      collectAllStringsInObject(sf, relFile, node.initializer, skipKeys, out);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

test('plainVerdictHeadline 转写委员会结论开头并把分数与学术术语剥离干净', () => {
  assert.equal(
    plainVerdictHeadline('委员会本轮结论为“观察”，量化分 55.3：多数席位有条件支持试点。'),
    '本轮评估建议“观察”：多数席位有条件支持试点。',
  );
  assert.equal(
    plainVerdictHeadline('委员会本轮结论是先小规模试（量化分 72.5）。'),
    '本轮评估建议先小规模试。',
  );
  assert.equal(
    plainVerdictHeadline('本轮裁决为观察，量化分 52 分。没有席位行使否决。'),
    '本轮裁决为观察。没有席位行使否决。',
  );
  assert.equal(
    plainVerdictHeadline('需求与复购证据成立，建议先把三家楼宇做成单城样板。'),
    '需求与复购证据成立，建议先把三家楼宇做成单城样板。',
  );
  const stripped = plainVerdictHeadline('Brier 校准与 Kelly 分析都提示风险，SSR 评分偏高。');
  assert.ok(!/Brier|Kelly|SSR|参考指标|校准/.test(stripped), `术语应被剥离干净，实际：${stripped}`);
  assert.equal(
    plainVerdictHeadline('本轮评估建议“观察”（综合得分 61.5）：先跑小样本。'),
    '本轮评估建议“观察”：先跑小样本。',
  );
});

test('plainBlockerReason 转写责任人与止损红线文案（已废除 85% 清晰度拦路虎）', () => {
  assert.equal(
    plainBlockerReason('禁止填“老板兼管”或空缺：必须指定脱产盯盘的一号位责任人'),
    '请填一个具体姓名：这件事由他一人全职负责，不能写“老板兼管”，也不能空着',
  );
  assert.equal(
    plainBlockerReason('必须锁定最大可承受净亏损止损金额（触线无条件停损）'),
    '请先定一个数：最多亏到多少钱就必须停手（亏到这个数就不再追加投入）',
  );
  assert.equal(plainBlockerReason('其他自定义提示'), '其他自定义提示');
});

test('plainSuspendReason 转写底层通道技术报错，保留普通原因', () => {
  const expected = '本机模型通道暂时连不上，已出的发言都保住了，恢复后可以接着跑';
  assert.equal(plainSuspendReason('claude-cli: spawn claude ENOENT; dsh: dsh: fetch failed'), expected);
  assert.equal(plainSuspendReason('cassette miss for seat cto'), expected);
  assert.equal(plainSuspendReason('dsh: timeout'), expected);
  assert.equal(plainSuspendReason('claude-cli: exit: network down'), expected);
  assert.equal(plainSuspendReason('上游维护中，请稍后恢复'), '上游维护中，请稍后恢复');
});

test('plainMissingFactors 转写缺失英文因子名', () => {
  assert.equal(
    plainMissingFactors('缺少：demand, cash_safety, kelly'),
    '部分评估数据不足，暂不算分（缺少：需求验证、现金安全度、投入比例依据）',
  );
  assert.equal(plainMissingFactors('普通提示'), '普通提示');
});

test('plainThinkingHeadline 剥离首屏综合得分与学术术语', () => {
  assert.equal(
    plainThinkingHeadline('委员会本轮结论为“观察”，量化分 55.3：先验证复购再扩店。'),
    '先验证复购再扩店。',
  );
  const stripped = plainThinkingHeadline('Van Westendorp 与 Kelly 分析提示风险');
  assert.ok(!stripped.includes('Van Westendorp'));
  assert.ok(!/Kelly|参考指标/.test(stripped), `术语不应留下占位词，实际：${stripped}`);
});

test('M3.2 死代码清理：历史重度黑话源 uiCopy.ts 必须已彻底删除', () => {
  assert.equal(existsSync(join(WORKBENCH_SRC, 'uiCopy.ts')), false, 'apps/workbench/src/uiCopy.ts 应已被删除');
});

function scanNamedFunction(
  absPath: string,
  relFile: string,
  fnName: string,
  out: Violation[],
) {
  const src = readFileSync(absPath, 'utf8');
  const sf = ts.createSourceFile(absPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === fnName && node.body) {
      collectStringsInExpr(sf, relFile, node.body, out);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

function scanCallTargets(
  absPath: string,
  relFile: string,
  calleeNames: ReadonlySet<string>,
  out: Violation[],
) {
  const src = readFileSync(absPath, 'utf8');
  const sf = ts.createSourceFile(absPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sf);
      if (calleeNames.has(callee)) {
        for (const arg of node.arguments) {
          collectStringsInExpr(sf, relFile, arg, out);
        }
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

test('M3.2 + M3.5 扩大真实渲染路径与中英文反黑话门禁：零禁词、零内部标签命中', () => {
  const violations: Violation[] = [];

  // 1. 扫描 apps/workbench/src/*.tsx 的真实 JSX 渲染文本与 aria-label/title/placeholder 属性（豁免 data-audit-detail 子树）
  const tsxFiles = readdirSync(WORKBENCH_SRC).filter((f) => f.endsWith('.tsx')).sort();
  for (const file of tsxFiles) {
    scanTsxRenderedPaths(join(WORKBENCH_SRC, file), `apps/workbench/src/${file}`, violations);
  }

  // 2. 扫描 shellCopy.ts 的 zhCN 与 enUS（豁免仅给导出 Markdown 用的夏普/凯利三项）
  scanNamedConst(
    join(WORKBENCH_SRC, 'shellCopy.ts'),
    'apps/workbench/src/shellCopy.ts',
    'zhCN',
    SHELL_COPY_EXPORT_ONLY_KEYS,
    violations,
  );
  scanNamedConst(
    join(WORKBENCH_SRC, 'shellCopy.ts'),
    'apps/workbench/src/shellCopy.ts',
    'enUS',
    SHELL_COPY_EXPORT_ONLY_KEYS,
    violations,
  );

  // 3. 扫描 m19Helpers.ts 的 OPEN_INQUIRY_STARTERS 与 BASELINE_HOLD_STARTER
  scanNamedConst(
    join(WORKBENCH_SRC, 'm19Helpers.ts'),
    'apps/workbench/src/m19Helpers.ts',
    'OPEN_INQUIRY_STARTERS',
    new Set(['id', 'prompt']),
    violations,
  );
  scanNamedConst(
    join(WORKBENCH_SRC, 'm19Helpers.ts'),
    'apps/workbench/src/m19Helpers.ts',
    'BASELINE_HOLD_STARTER',
    new Set(['id', 'promptPrefix', 'standalonePrompt']),
    violations,
  );

  // 4. 扫描 orcaWorkbench.ts 的中英文斜杠指令、头像徽标、待拍板与群聊拼接函数
  const orcaPath = join(WORKBENCH_SRC, 'orcaWorkbench.ts');
  scanNamedConst(orcaPath, 'apps/workbench/src/orcaWorkbench.ts', 'SLASH_COMMANDS', new Set(['id', 'cmd', 'usage']), violations);
  scanNamedConst(orcaPath, 'apps/workbench/src/orcaWorkbench.ts', 'SLASH_COMMANDS_EN', new Set(['id', 'cmd', 'usage']), violations);
  scanNamedFunction(orcaPath, 'apps/workbench/src/orcaWorkbench.ts', 'seatAvatarMeta', violations);
  scanNamedFunction(orcaPath, 'apps/workbench/src/orcaWorkbench.ts', 'deriveNeedsYouItems', violations);
  scanNamedFunction(orcaPath, 'apps/workbench/src/orcaWorkbench.ts', 'assembleOrcaGroupStream', violations);

  // 5. 扫描 useWorkbench.ts 中的全部 Toast 与界面双语文案
  scanCallTargets(
    join(WORKBENCH_SRC, 'useWorkbench.ts'),
    'apps/workbench/src/useWorkbench.ts',
    new Set(['pushToast', 't']),
    violations,
  );

  // 6. 扫描 JumpPalette.tsx 中的命令项数组文案与 SeatsConfigPanel.tsx 中的预设列表
  scanCallTargets(
    join(WORKBENCH_SRC, 'JumpPalette.tsx'),
    'apps/workbench/src/JumpPalette.tsx',
    new Set(['t']),
    violations,
  );
  scanNamedConst(
    join(WORKBENCH_SRC, 'SeatsConfigPanel.tsx'),
    'apps/workbench/src/SeatsConfigPanel.tsx',
    'SEAT_PRESETS',
    new Set(['id', 'slug', 'coreFocus']),
    violations,
  );

  // 7. 扫描 thinkingTools.ts 的 THINKING_TOOLS（豁免仅在 data-audit-detail 折叠显示的 methodOrigin）
  scanNamedConst(
    join(WORKBENCH_SRC, 'thinkingTools.ts'),
    'apps/workbench/src/thinkingTools.ts',
    'THINKING_TOOLS',
    new Set(['id', 'group', 'methodOrigin']),
    violations,
  );

  // 8. 扫描 packages/i18n-locales/src/index.ts 的全站中英文白话词典（含 7 套模板、顾问白话名、切入胶囊与 12 小工具）
  const i18nPath = join(REPO_ROOT, 'packages/i18n-locales/src/index.ts');
  for (const constName of [
    'ARKHE_LOCALES',
    'BILINGUAL_BUSINESS_TEMPLATES',
    'PLAIN_ADVISOR_NAMES',
    'PLAIN_ADVISOR_TAGLINES',
    'BILINGUAL_OPEN_STARTERS',
    'BILINGUAL_SPARK_STARTERS',
    'BILINGUAL_BASELINE_HOLD',
    'BILINGUAL_THINKING_TOOLS',
    'BILINGUAL_COLLAB_M40',
  ]) {
    scanNamedConst(
      i18nPath,
      'packages/i18n-locales/src/index.ts',
      constName,
      new Set(['id', 'group', 'methodOrigin', 'prompt', 'promptPrefix', 'standalonePrompt']),
      violations,
    );
  }

  // 9. 扫描 packages/core-engine/src/openInquiry.ts 的 KIND_LABELS
  scanNamedConst(
    join(REPO_ROOT, 'packages/core-engine/src/openInquiry.ts'),
    'packages/core-engine/src/openInquiry.ts',
    'KIND_LABELS',
    new Set(),
    violations,
  );

  assert.equal(
    violations.length,
    0,
    `真实渲染路径发现 ${violations.length} 处违禁黑话：\n`
      + violations.map((v) => `  - ${v.file}:${v.line} [${v.term}] → "${v.excerpt}"`).join('\n'),
  );
});

test('M3.1 5 种白话切入胶囊与独立默认对照基准「如果不做这事（守好老本行）」', () => {
  assert.equal(OPEN_INQUIRY_STARTERS.length, 5, '空态必须提供 5 种白话切入胶囊');
  assert.deepEqual(
    OPEN_INQUIRY_STARTERS.map((s) => s.title),
    [
      '随便聊聊，理理思路',
      '我有点东西，看能干啥',
      '还原客户真实的一天',
      '几个方案比一比',
      '专挑死穴，泼我冷水',
    ],
  );
  for (const starter of OPEN_INQUIRY_STARTERS) {
    assert.ok(starter.tag.trim().length > 0);
    assert.ok(starter.desc.trim().length >= 10);
    assert.ok(starter.prompt.trim().length >= 20);
  }

  assert.equal(BASELINE_HOLD_STARTER.title, '如果不做这事（守好老本行）');
  const fromEmpty = applyBaselineHoldToDraft('');
  assert.ok(fromEmpty.includes('如果不做这事（守好老本行）'));
  const appended = applyBaselineHoldToDraft('想投 18 万开社区自习室');
  assert.ok(appended.startsWith('想投 18 万开社区自习室'));
  assert.ok(appended.includes('如果不做这事（守好老本行）'));
  assert.equal(applyBaselineHoldToDraft(appended), appended, '重复点击基准胶囊应幂等，不重复拼接');

  // 确认 Shell.tsx 将默认对照基准渲染在独立的 .baseline-hold-bar 中，未混入 5 张 starter-grid
  const shellSrc = readFileSync(join(WORKBENCH_SRC, 'Shell.tsx'), 'utf8');
  const gridIdx = shellSrc.indexOf('starter-grid-5');
  const barIdx = shellSrc.indexOf('baseline-hold-bar');
  assert.ok(gridIdx > 0 && barIdx > gridIdx, 'Shell.tsx 应在 5 张切入胶囊网格外独立渲染 baseline-hold-bar');
  assert.ok(shellSrc.includes('UndecidedPremisesContext.Provider'), 'Shell.tsx 必须用 UndecidedPremisesContext.Provider 包住 ThreadView');
});

test('M3.1 零压力出口独立路径、未定前提提取与会话级持久化', () => {
  assert.equal(ZERO_PRESSURE_EXIT_LABEL, '还不确定，先把这当未知风险往下聊');

  // 提取简洁未定前提短语
  assert.equal(
    extractUndecidedPremiseLabel({
      topicLabel: '想做一件新事',
      missing: ['预算与止损线', '谁全职负责'],
      nextQuestion: {
        id: 'q1',
        seatLabel: '总管',
        question: '这件事你的预算上限和最多能亏多少大概在什么范围？',
        whyItMatters: '决定风险边界',
        quickOptions: ['10万以内', '30万以内'],
      },
    }),
    '预算与止损线',
  );
  assert.equal(
    extractUndecidedPremiseLabel({
      topicLabel: '先理理思路',
      missing: [],
      nextQuestion: {
        id: 'q2',
        seatLabel: '总管',
        question: '关于你提到的「社区自习室」：首批付费客户从哪来？',
        whyItMatters: '决定获客成本',
        quickOptions: [],
      },
    }),
    '首批付费客户从哪来',
  );

  // 会话级 localStorage 读写去重保序
  const g = globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } };
  const prevStorage = g.localStorage;
  const mem = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  try {
    const next1 = appendUndecidedPremise([], '预算与止损线');
    const next2 = appendUndecidedPremise(next1, '首批获客渠道');
    const next3 = appendUndecidedPremise(next2, '预算与止损线');
    saveUndecidedPremises('sess-m31-test', next3);
    assert.deepEqual(loadUndecidedPremises('sess-m31-test'), ['预算与止损线', '首批获客渠道']);
  } finally {
    g.localStorage = prevStorage;
  }

  // 确认 GuideCard.tsx 零压力按钮绑定独立 handleDeferPremise，绝不伪装走 onQuickReply
  const guideSrc = readFileSync(join(WORKBENCH_SRC, 'GuideCard.tsx'), 'utf8');
  assert.ok(guideSrc.includes('data-zero-pressure-exit="true"'));
  assert.ok(guideSrc.includes('onClick={handleDeferPremise}'));
  const deferHandlerMatch = /const handleDeferPremise = \(\) => \{[\s\S]*?\};/.exec(guideSrc);
  assert.ok(deferHandlerMatch, 'GuideCard.tsx 应定义独立 handleDeferPremise');
  assert.ok(deferHandlerMatch[0].includes('onDeferPremise'), '应优先调用独立回调 onDeferPremise');
  assert.ok(deferHandlerMatch[0].includes('undecidedCtx.deferPremise'), '应写入 UndecidedPremisesContext');
  assert.equal(deferHandlerMatch[0].includes('onQuickReply'), false, '严禁把零压力出口混入 onQuickReply 普通回答');

  // 格式化函数边界断言
  assert.equal(formatUndecidedPremisesBanner([]), null);
  assert.equal(
    formatUndecidedPremisesBanner(mergeUndecidedPremises(['预算与止损线'], ['预算与止损线', '首批获客渠道'])),
    '下面的结论是在「预算与止损线、首批获客渠道」还没定的前提下给的，这几项一变，结论可能就变',
  );
});

test('M3.1 端到端真组件渲染：零压力出口标记未定前提 → VerdictCard 顶部精确渲染声明条，空列表时不渲染', async () => {
  const viteServer = await createViteServer({
    root: WORKBENCH_ROOT,
    configFile: false,
    logLevel: 'silent',
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
  });

  try {
    const [m19Mod, guideMod, verdictMod] = await Promise.all([
      viteServer.ssrLoadModule('/src/m19Helpers.ts'),
      viteServer.ssrLoadModule('/src/GuideCard.tsx'),
      viteServer.ssrLoadModule('/src/VerdictCard.tsx'),
    ]);

    const { UndecidedPremisesContext, extractUndecidedPremiseLabel: extractLabel } = m19Mod;
    const { GuideCard } = guideMod;
    const { VerdictCard } = verdictMod;

    const sampleTurn = {
      id: 'guide-1',
      turn: 1,
      kind: 'venture' as const,
      topicLabel: '想做一件新事',
      restated: '你真正要决定的是：要不要投 20 万开社区自习室。',
      preliminaryTake: '先别急着签长租约，先把周边客流和定价摸清。',
      diagnosis: '',
      assumptions: ['周边学生和考公人群足够稳定'],
      blindSpots: ['寒暑假淡季房租照付'],
      nextQuestion: {
        id: 'g1-q1',
        seatLabel: '总管',
        question: '关于社区自习室，你现在能承受的预算上限和停手线大概是多少？',
        whyItMatters: '决定选址面积和装修投入',
        quickOptions: ['10 万以内', '20 万左右'],
      },
      requiredElements: ['预算上限', '首批获客渠道'],
      filled: [],
      missing: ['预算上限', '首批获客渠道'],
      skipStreak: 0,
      selectedSeats: ['steward', 'ceo', 'cost_analyst'],
      recommendedRoleSummary: '已挑 3 位对口顾问',
      modelUsed: 'claude-opus-5-5',
      channelUsed: 'claude-cli',
      liveModel: true,
      createdAt: 1700000000000,
    };

    // 1. 验证 GuideCard 在 isLatest && !hasProcess && nextQuestion 时渲染零压力出口按钮
    const quickReplies: string[] = [];
    const deferredLog: Array<{ label: string; question: string }> = [];
    let sessionPremises: string[] = [];
    const deferPremise = (label: string, question: string) => {
      deferredLog.push({ label, question });
      sessionPremises = appendUndecidedPremise(sessionPremises, label);
    };

    const guideHtml = renderToStaticMarkup(
      React.createElement(
        UndecidedPremisesContext.Provider,
        { value: { premises: sessionPremises, deferPremise } },
        React.createElement(GuideCard, {
          turn: sampleTurn,
          idea: '开一家社区 24 小时自助自习室',
          isLatest: true,
          hasProcess: false,
          busy: false,
          onQuickReply: (t: string) => quickReplies.push(t),
          onDeferPremise: deferPremise,
          onStartDebate: () => {},
        }),
      ),
    );
    assert.ok(guideHtml.includes('data-zero-pressure-exit="true"'), 'GuideCard 应渲染零压力出口按钮');
    assert.ok(guideHtml.includes('还不确定，先把这当未知风险往下聊'), '零压力出口按钮文案必须一字不差');

    // 非最新或已开跑时不渲染零压力出口按钮
    const guideClosedHtml = renderToStaticMarkup(
      React.createElement(GuideCard, {
        turn: sampleTurn,
        isLatest: true,
        hasProcess: true,
        busy: false,
        onQuickReply: () => {},
        onStartDebate: () => {},
      }),
    );
    assert.equal(guideClosedHtml.includes('data-zero-pressure-exit="true"'), false);

    // 2. 模拟用户点击零压力出口（不经 onQuickReply），写入未定前提并通过 Context 传入 VerdictCard
    const extracted = extractLabel(sampleTurn);
    deferPremise(extracted, sampleTurn.nextQuestion.question);
    assert.equal(quickReplies.length, 0, '零压力出口绝不能调用 onQuickReply');
    assert.deepEqual(sessionPremises, ['预算上限']);

    const makeVerdictItem = (premiseGaps?: string[]): VerdictItem => ({
      kind: 'verdict',
      id: 'verdict',
      verdict: 'pilot',
      veto: null,
      headline: '建议先做两周预售试水再签长约。',
      reasons: [{ sentence: '先拿定金验证周边付费意愿', utteranceIds: ['ceo@1'] }],
      moreCount: 0,
      score: null,
      stopLossCny: 80_000,
      investPct: null,
      investCny: null,
      dissents: [{ seat: 'cost_analyst', claim: '淡季房租压力大', utteranceId: 'cost_analyst@1' }],
      flips: [{ seat: 'cost_analyst', condition: '预售满 40 张月卡再签约', utteranceId: 'cost_analyst@1' }],
      owner: '发起人',
      reviewDates: { t30: '2027-01-16', t90: '2027-03-17' },
      predictionCount: 0,
      snapshotHash: 'm31hash001',
      order: {
        sessionId: 's-m31-1',
        verdict: 'pilot',
        quant: null,
        stopLossCny: 80_000,
        owner: '发起人',
        reviewDates: { t30: '2027-01-16', t90: '2027-03-17' },
        dissents: [{ seat: 'cost_analyst', claim: '淡季房租压力大', utteranceId: 'cost_analyst@1' }],
        predictions: [],
        snapshotHash: 'm31hash001',
        cashflow: null,
        ...(premiseGaps ? { premiseGaps } : {}),
      },
      audit: {
        sessionId: 's-m31-1',
        path: ['grilling', 'issued'],
        rounds: 1,
        echoBlocks: 0,
        rewrites: 0,
        failedGates: 0,
        vetoes: [],
        flipThresholds: [{ seat: 'cost_analyst', condition: '预售满 40 张月卡再签约', utteranceId: 'cost_analyst@1' }],
        dissents: [{ seat: 'cost_analyst', claim: '淡季房租压力大', utteranceId: 'cost_analyst@1' }],
        conclusion: [{ sentence: '先拿定金验证周边付费意愿', utteranceIds: ['ceo@1'] }],
        channels: [{ seat: 'steward', channel: 'claude-cli', model: 'claude-opus-5-5', latencyMs: 120 }],
        ...(premiseGaps ? { premiseGaps } : {}),
      },
    });

    // 合并 Context（预算上限）与 order.premiseGaps（预算上限 + 首批获客渠道）→ 去重保序并渲染在 VerdictCard 最顶部
    const verdictWithPremisesHtml = renderToStaticMarkup(
      React.createElement(
        UndecidedPremisesContext.Provider,
        { value: { premises: sessionPremises, deferPremise } },
        React.createElement(VerdictCard, {
          item: makeVerdictItem(['预算上限', '首批获客渠道']),
          onOpenSeat: () => {},
          onOpenAudit: () => {},
          onRerun: () => {},
          onExport: () => {},
          exporting: false,
        }),
      ),
    );
    const expectedBanner =
      '下面的结论是在「预算上限、首批获客渠道」还没定的前提下给的，这几项一变，结论可能就变';
    assert.ok(verdictWithPremisesHtml.includes('data-undecided-premises="true"'), 'VerdictCard 应渲染顶部未定前提声明条');
    assert.ok(verdictWithPremisesHtml.includes(expectedBanner), `声明条文案必须精确匹配，实际片段：${verdictWithPremisesHtml.slice(0, 320)}`);
    const bannerPos = verdictWithPremisesHtml.indexOf('data-undecided-premises="true"');
    const headMetaPos = verdictWithPremisesHtml.indexOf('v-head-meta');
    assert.ok(bannerPos > 0 && bannerPos < headMetaPos, '未定前提声明条必须位于裁决卡顶部（在总管汇总与结论行之前）');

    // 3. 当未定前提为空列表且无 premiseGaps 时，整条声明绝不渲染
    const verdictCleanHtml = renderToStaticMarkup(
      React.createElement(
        UndecidedPremisesContext.Provider,
        { value: { premises: [], deferPremise: () => {} } },
        React.createElement(VerdictCard, {
          item: makeVerdictItem(undefined),
          undecidedPremises: [],
          onOpenSeat: () => {},
          onOpenAudit: () => {},
          onRerun: () => {},
          onExport: () => {},
          exporting: false,
        }),
      ),
    );
    assert.equal(verdictCleanHtml.includes('data-undecided-premises="true"'), false, '无未定前提时整条声明绝不渲染');
    assert.equal(verdictCleanHtml.includes('还没定的前提下给的'), false, '无未定前提时不应出现声明文案');
  } finally {
    await viteServer.close();
  }
});
