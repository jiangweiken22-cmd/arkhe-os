import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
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
  // 英文缩写与外来术语
  'VoI', 'Base-0', 'Worktree', 'Scenario Diff', 'NPV', 'EV 决策树', 'BMC', 'Ansoff',
  '7 Powers', 'Kano', 'CCC', 'Slicing Pie', 'Pre-Mortem', 'BATNA', 'ShadowBox',
  'Brier', 'Kelly', 'Sharpe', 'ACT', 'Ego Depletion', 'orcad', 'Ollama', 'PII',
  'Van Westendorp', 'Worker', 'Agent',
  // 中文黑话
  '信息增益', '认知拓扑', '分诊', '机会成本基准', '反事实', '净现值', '单向门', '双向门',
  '思考帽', '平行思维', '非对称赔率', '认知解离', '斯多葛', '凯利', '夏普', '量化分',
  '一票否决', '回音室', '门禁', '清晰度', '席位', '推演', '编排底座', '脱敏', '赋能',
  '抓手', '颗粒度', '闭环', '对齐', '链路', '透镜', '业态',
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

test('M3.2 限定真实渲染路径的反黑话门禁：所有默认可见界面与白话词典零禁词命中', () => {
  const violations: Violation[] = [];

  // 1. 扫描 apps/workbench/src/*.tsx 的真实 JSX 渲染文本与 aria-label/title/placeholder 属性（豁免 data-audit-detail 子树）
  const tsxFiles = readdirSync(WORKBENCH_SRC).filter((f) => f.endsWith('.tsx')).sort();
  for (const file of tsxFiles) {
    scanTsxRenderedPaths(join(WORKBENCH_SRC, file), `apps/workbench/src/${file}`, violations);
  }

  // 2. 扫描 shellCopy.ts 的 zhCN（豁免仅给导出 Markdown 用的夏普/凯利三项）
  scanNamedConst(
    join(WORKBENCH_SRC, 'shellCopy.ts'),
    'apps/workbench/src/shellCopy.ts',
    'zhCN',
    SHELL_COPY_EXPORT_ONLY_KEYS,
    violations,
  );

  // 3. 扫描 m19Helpers.ts 的 OPEN_INQUIRY_STARTERS
  scanNamedConst(
    join(WORKBENCH_SRC, 'm19Helpers.ts'),
    'apps/workbench/src/m19Helpers.ts',
    'OPEN_INQUIRY_STARTERS',
    new Set(['id', 'prompt']),
    violations,
  );

  // 4. 扫描 orcaWorkbench.ts 的 SLASH_COMMANDS
  scanNamedConst(
    join(WORKBENCH_SRC, 'orcaWorkbench.ts'),
    'apps/workbench/src/orcaWorkbench.ts',
    'SLASH_COMMANDS',
    new Set(['id', 'cmd', 'usage']),
    violations,
  );

  // 5. 扫描 thinkingTools.ts 的 THINKING_TOOLS（豁免仅在 data-audit-detail 折叠显示的 methodOrigin）
  scanNamedConst(
    join(WORKBENCH_SRC, 'thinkingTools.ts'),
    'apps/workbench/src/thinkingTools.ts',
    'THINKING_TOOLS',
    new Set(['id', 'group', 'methodOrigin']),
    violations,
  );

  // 6. 扫描 packages/core-engine/src/openInquiry.ts 的 KIND_LABELS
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
