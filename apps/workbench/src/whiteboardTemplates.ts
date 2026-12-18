/**
 * M4.0 白板商业模板生成、文本便签提取、Yjs 同步合并与只读保护纯函数（无 DOM 依赖，可直接在 Node 跑单测）。
 * 全站 100% 极简大白话 + 中英文双语，零技术黑话。
 */
import * as Y from 'yjs';
import { BILINGUAL_COLLAB_M40, type UiLocale } from '@arkhe/i18n-locales';

export type WhiteboardTemplateId = 'business_grid' | 'pros_risks_wall' | 'customer_journey';

export interface WhiteboardTemplateInfo {
  id: WhiteboardTemplateId;
  title: string;
  subtitle: string;
}

export interface WhiteboardDraftRect {
  type: 'rectangle';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  backgroundColor: string;
  strokeColor: string;
  fillStyle?: 'solid' | 'hachure' | 'cross-hatch';
  roundness?: { type: 3 };
  label?: {
    text: string;
    fontSize?: number;
    textAlign?: 'left' | 'center' | 'right';
    verticalAlign?: 'top' | 'middle';
  };
}

export interface WhiteboardDraftText {
  type: 'text';
  id: string;
  x: number;
  y: number;
  text: string;
  fontSize?: number;
  strokeColor?: string;
}

export interface WhiteboardDraftArrow {
  type: 'arrow';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
}

export type WhiteboardDraftElement = WhiteboardDraftRect | WhiteboardDraftText | WhiteboardDraftArrow;

export interface WhiteboardSyncElement {
  id: string;
  type: string;
  version?: number;
  versionNonce?: number;
  updated?: number;
  isDeleted?: boolean;
  x?: number;
  y?: number;
  text?: string;
  [key: string]: unknown;
}

export function getWhiteboardTemplates(locale: UiLocale = 'zh-CN'): WhiteboardTemplateInfo[] {
  const dict = BILINGUAL_COLLAB_M40[locale]?.whiteboard.templates ?? BILINGUAL_COLLAB_M40['zh-CN'].whiteboard.templates;
  return [
    { id: 'business_grid', title: dict.business_grid.title, subtitle: dict.business_grid.subtitle },
    { id: 'pros_risks_wall', title: dict.pros_risks_wall.title, subtitle: dict.pros_risks_wall.subtitle },
    { id: 'customer_journey', title: dict.customer_journey.title, subtitle: dict.customer_journey.subtitle },
  ];
}

export function canEditWhiteboard(readOnly: boolean): boolean {
  return !readOnly;
}

function makeId(prefix: string, index: number, seed: string): string {
  return `arkhe_${prefix}_${seed}_${index}`;
}

/** 生成 3 套一键可编辑商业白板模板（图形 + 便签 + 箭头），自动支持中英双语。 */
export function buildWhiteboardTemplateDrafts(
  templateId: WhiteboardTemplateId,
  locale: UiLocale = 'zh-CN',
  offsetX = 40,
  offsetY = 40,
  seed = 't',
): WhiteboardDraftElement[] {
  const isEn = locale === 'en-US';
  const out: WhiteboardDraftElement[] = [];

  if (templateId === 'business_grid') {
    out.push({
      type: 'text',
      id: makeId('grid_title', 0, seed),
      x: offsetX,
      y: offsetY,
      text: isEn ? 'Business Model Grid — Double-click any box to fill in' : '九宫格生意画布（双击任意格子直接写）',
      fontSize: 22,
      strokeColor: '#1e1e1e',
    });

    const cells: Array<{ title: string; hint: string; bg: string; stroke: string }> = isEn
      ? [
          { title: '1. Who Pays', hint: 'Exact buyer & budget', bg: '#e7f5ff', stroke: '#1971c2' },
          { title: '2. Real Pain', hint: 'What hurts enough to pay', bg: '#fff4e6', stroke: '#d9480f' },
          { title: '3. What You Sell', hint: 'Core product or service', bg: '#ebfbee', stroke: '#2b8a3e' },
          { title: '4. How They Find You', hint: 'First 100 real buyers', bg: '#f3f0ff', stroke: '#6741d9' },
          { title: '5. Why They Stay', hint: 'Hard to copy in 3 months', bg: '#fff9db', stroke: '#e67700' },
          { title: '6. How Money Comes In', hint: 'Price, repeat rate, deposit', bg: '#e6fcf5', stroke: '#099268' },
          { title: '7. Key Work Needed', hint: 'Who builds & delivers', bg: '#f8f9fa', stroke: '#495057' },
          { title: '8. Main Costs', hint: 'Fixed monthly + per order', bg: '#fff5f5', stroke: '#c92a2a' },
          { title: '9. Stop-Loss Line', hint: 'Max loss before stopping', bg: '#fff0f6', stroke: '#a61e4d' },
        ]
      : [
          { title: '1. 谁来买单', hint: '具体哪类人，掏钱痛快吗？', bg: '#e7f5ff', stroke: '#1971c2' },
          { title: '2. 解决啥痛点', hint: '不买你的会有什么麻烦？', bg: '#fff4e6', stroke: '#d9480f' },
          { title: '3. 具体卖什么', hint: '一句话说清产品或服务', bg: '#ebfbee', stroke: '#2b8a3e' },
          { title: '4. 怎么找到客户', hint: '前 100 个付费客户从哪来？', bg: '#f3f0ff', stroke: '#6741d9' },
          { title: '5. 凭啥不被抄走', hint: '对手 3 个月学不走什么？', bg: '#fff9db', stroke: '#e67700' },
          { title: '6. 靠什么收钱', hint: '定多少钱、收定金还是复购？', bg: '#e6fcf5', stroke: '#099268' },
          { title: '7. 关键要干哪些活', hint: '谁全职盯盘、怎么交付？', bg: '#f8f9fa', stroke: '#495057' },
          { title: '8. 要花哪些钱', hint: '房租人工等固定开销 + 每单成本', bg: '#fff5f5', stroke: '#c92a2a' },
          { title: '9. 停手底线', hint: '最多亏多少钱立刻停手？', bg: '#fff0f6', stroke: '#a61e4d' },
        ];

    const colW = 240;
    const rowH = 148;
    const gap = 16;
    const startY = offsetY + 46;

    cells.forEach((cell, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      out.push({
        type: 'rectangle',
        id: makeId('grid_cell', idx + 1, seed),
        x: offsetX + col * (colW + gap),
        y: startY + row * (rowH + gap),
        width: colW,
        height: rowH,
        backgroundColor: cell.bg,
        strokeColor: cell.stroke,
        fillStyle: 'solid',
        roundness: { type: 3 },
        label: {
          text: `${cell.title}\n\n${cell.hint}`,
          fontSize: 15,
          textAlign: 'left',
          verticalAlign: 'top',
        },
      });
    });
    return out;
  }

  if (templateId === 'pros_risks_wall') {
    out.push({
      type: 'text',
      id: makeId('wall_title', 0, seed),
      x: offsetX,
      y: offsetY,
      text: isEn ? 'Pros & Risks Sticky Wall' : '支持 vs 风险便签墙',
      fontSize: 22,
      strokeColor: '#1e1e1e',
    });

    const startY = offsetY + 46;
    const colW = 340;
    const colH = 340;
    const gap = 28;

    // 左栏：支持与机会
    out.push({
      type: 'rectangle',
      id: makeId('wall_pro_col', 1, seed),
      x: offsetX,
      y: startY,
      width: colW,
      height: colH,
      backgroundColor: '#ebfbee',
      strokeColor: '#2b8a3e',
      fillStyle: 'solid',
      roundness: { type: 3 },
      label: {
        text: isEn ? 'Reasons to Go / Upside' : '支持理由 / 值得做的点',
        fontSize: 16,
        textAlign: 'center',
        verticalAlign: 'top',
      },
    });

    // 右栏：风险与顾虑
    out.push({
      type: 'rectangle',
      id: makeId('wall_risk_col', 2, seed),
      x: offsetX + colW + gap,
      y: startY,
      width: colW,
      height: colH,
      backgroundColor: '#fff5f5',
      strokeColor: '#c92a2a',
      fillStyle: 'solid',
      roundness: { type: 3 },
      label: {
        text: isEn ? 'Risks & Red Flags' : '风险顾虑 / 最怕踩的坑',
        fontSize: 16,
        textAlign: 'center',
        verticalAlign: 'top',
      },
    });

    const proNotes = isEn
      ? ['Sticky 1: Why buyers need this now', 'Sticky 2: Our unfair advantage']
      : ['便签 1：客户为什么现在就愿意买？', '便签 2：这件事我们最占便宜的地方'];
    const riskNotes = isEn
      ? ['Risk 1: What could drain cash fast?', 'Risk 2: What if customers do not return?']
      : ['顾虑 1：最容易烧光现金的坑在哪？', '顾虑 2：如果首批客户不复购怎么办？'];

    proNotes.forEach((text, i) => {
      out.push({
        type: 'rectangle',
        id: makeId('wall_pro_note', i + 1, seed),
        x: offsetX + 24,
        y: startY + 64 + i * 124,
        width: colW - 48,
        height: 102,
        backgroundColor: '#d3f9d8',
        strokeColor: '#2f9e44',
        fillStyle: 'solid',
        roundness: { type: 3 },
        label: { text, fontSize: 15, textAlign: 'left', verticalAlign: 'middle' },
      });
    });

    riskNotes.forEach((text, i) => {
      out.push({
        type: 'rectangle',
        id: makeId('wall_risk_note', i + 1, seed),
        x: offsetX + colW + gap + 24,
        y: startY + 64 + i * 124,
        width: colW - 48,
        height: 102,
        backgroundColor: '#ffe3e3',
        strokeColor: '#e03131',
        fillStyle: 'solid',
        roundness: { type: 3 },
        label: { text, fontSize: 15, textAlign: 'left', verticalAlign: 'middle' },
      });
    });

    // 底部：48 小时小步验证条
    out.push({
      type: 'rectangle',
      id: makeId('wall_next_test', 9, seed),
      x: offsetX,
      y: startY + colH + 22,
      width: colW * 2 + gap,
      height: 112,
      backgroundColor: '#fff9db',
      strokeColor: '#e67700',
      fillStyle: 'solid',
      roundness: { type: 3 },
      label: {
        text: isEn
          ? 'Next 48h Small Test: Spend the smallest budget possible to prove or disprove the #1 risk'
          : '48 小时小步验证：花最少钱，先把头号顾虑测出真假（写下具体动作和达标数字）',
        fontSize: 15,
        textAlign: 'left',
        verticalAlign: 'middle',
      },
    });
    return out;
  }

  // customer_journey: 客户怎么掏钱流程图
  out.push({
    type: 'text',
    id: makeId('journey_title', 0, seed),
    x: offsetX,
    y: offsetY,
    text: isEn ? 'Customer Journey — How a Buyer Decides to Pay' : '客户怎么掏钱流程图（一步步找卡点）',
    fontSize: 22,
    strokeColor: '#1e1e1e',
  });

  const steps: Array<{ stage: string; note: string; bg: string; stroke: string }> = isEn
    ? [
        { stage: '1. Hear About You', note: 'Where do they first see you?', bg: '#e7f5ff', stroke: '#1971c2' },
        { stage: '2. Stop & Care', note: 'What hook makes them click?', bg: '#f3f0ff', stroke: '#6741d9' },
        { stage: '3. Try It Out', note: 'Lowest-friction first trial', bg: '#fff9db', stroke: '#e67700' },
        { stage: '4. Pay Real Money', note: 'Price & trust guarantee', bg: '#ebfbee', stroke: '#2b8a3e' },
        { stage: '5. Buy Again & Refer', note: 'Why they come back next month', bg: '#e6fcf5', stroke: '#099268' },
      ]
    : [
        { stage: '1. 怎么知道你', note: '客户第一次在哪刷到或听到你？', bg: '#e7f5ff', stroke: '#1971c2' },
        { stage: '2. 为什么停下来看', note: '哪一句话让他觉得跟自己有关？', bg: '#f3f0ff', stroke: '#6741d9' },
        { stage: '3. 怎么先试一下', note: '体验装 / 免费试聊 / 样品怎么给？', bg: '#fff9db', stroke: '#e67700' },
        { stage: '4. 凭啥愿意掏钱', note: '定价多少、有什么售后兜底？', bg: '#ebfbee', stroke: '#2b8a3e' },
        { stage: '5. 为啥复购和转介绍', note: '用完还会再来买或拉朋友吗？', bg: '#e6fcf5', stroke: '#099268' },
      ];

  const boxW = 186;
  const boxH = 112;
  const arrowW = 42;
  const stepSpan = boxW + arrowW + 16;
  const row1Y = offsetY + 54;
  const row2Y = row1Y + boxH + 28;

  steps.forEach((step, idx) => {
    const x = offsetX + idx * stepSpan;
    out.push({
      type: 'rectangle',
      id: makeId('journey_stage', idx + 1, seed),
      x,
      y: row1Y,
      width: boxW,
      height: boxH,
      backgroundColor: step.bg,
      strokeColor: step.stroke,
      fillStyle: 'solid',
      roundness: { type: 3 },
      label: { text: step.stage, fontSize: 16, textAlign: 'center', verticalAlign: 'middle' },
    });

    out.push({
      type: 'rectangle',
      id: makeId('journey_note', idx + 1, seed),
      x,
      y: row2Y,
      width: boxW,
      height: 120,
      backgroundColor: '#fffdf0',
      strokeColor: '#adb5bd',
      fillStyle: 'solid',
      roundness: { type: 3 },
      label: { text: step.note, fontSize: 14, textAlign: 'left', verticalAlign: 'top' },
    });

    if (idx < steps.length - 1) {
      out.push({
        type: 'arrow',
        id: makeId('journey_arrow', idx + 1, seed),
        x: x + boxW + 8,
        y: row1Y + Math.round(boxH / 2),
        width: arrowW,
        height: 0,
        strokeColor: '#495057',
      });
    }
  });

  return out;
}

/** 提取白板上全部未删除的文本便签（按从上到下、从左到右排序并去重）。 */
export function extractWhiteboardTextNotes(elements: readonly WhiteboardSyncElement[]): string[] {
  const candidates: Array<{ text: string; x: number; y: number }> = [];
  for (const el of elements) {
    if (!el || el.isDeleted) continue;
    const rawText =
      typeof el.text === 'string'
        ? el.text
        : el.label && typeof el.label === 'object' && typeof (el.label as { text?: unknown }).text === 'string'
          ? (el.label as { text: string }).text
          : '';
    const cleaned = rawText.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    candidates.push({
      text: cleaned,
      x: typeof el.x === 'number' ? el.x : 0,
      y: typeof el.y === 'number' ? el.y : 0,
    });
  }
  candidates.sort((a, b) => {
    const rowDiff = Math.floor(a.y / 60) - Math.floor(b.y / 60);
    if (rowDiff !== 0) return rowDiff;
    return a.x - b.x;
  });

  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of candidates) {
    if (seen.has(item.text)) continue;
    seen.add(item.text);
    out.push(item.text);
  }
  return out;
}

/**
 * 将 Excalidraw 元素列表写入 Y.Doc（仅在非只读模式下执行，按 version/versionNonce 去重防环）。
 * 返回本次变更产生的二进制增量；若无实质变动或处于只读模式则返回 null。
 */
export function syncElementsToYDoc(
  doc: Y.Doc,
  elements: readonly WhiteboardSyncElement[],
  readOnly: boolean,
  origin = 'local',
): Uint8Array | null {
  if (!canEditWhiteboard(readOnly)) return null;

  const yMap = doc.getMap<string>('elements');
  const pendingWrites: Array<[string, string]> = [];

  for (const el of elements) {
    if (!el || typeof el.id !== 'string' || !el.id) continue;
    const prevRaw = yMap.get(el.id);
    if (prevRaw) {
      try {
        const prev = JSON.parse(prevRaw) as WhiteboardSyncElement;
        const prevVer = typeof prev.version === 'number' ? prev.version : 0;
        const nextVer = typeof el.version === 'number' ? el.version : 0;
        if (nextVer < prevVer) continue;
        if (nextVer === prevVer && prev.versionNonce === el.versionNonce && prev.isDeleted === el.isDeleted) {
          continue;
        }
      } catch {
        /* overwrite malformed entry */
      }
    }
    const serialized = JSON.stringify(el);
    if (serialized !== prevRaw) {
      pendingWrites.push([el.id, serialized]);
    }
  }

  if (pendingWrites.length === 0) return null;

  let producedUpdate: Uint8Array | null = null;
  const capture = (update: Uint8Array, txOrigin: unknown) => {
    if (txOrigin === origin) {
      producedUpdate = update;
    }
  };
  doc.on('update', capture);
  try {
    doc.transact(() => {
      for (const [id, json] of pendingWrites) {
        yMap.set(id, json);
      }
    }, origin);
  } finally {
    doc.off('update', capture);
  }
  return producedUpdate;
}

/** 从 Y.Doc 读取当前白板的全部元素快照。 */
export function readElementsFromYDoc(doc: Y.Doc): WhiteboardSyncElement[] {
  const yMap = doc.getMap<string>('elements');
  const out: WhiteboardSyncElement[] = [];
  yMap.forEach((raw) => {
    if (typeof raw !== 'string') return;
    try {
      const parsed = JSON.parse(raw) as WhiteboardSyncElement;
      if (parsed && typeof parsed.id === 'string') {
        out.push(parsed);
      }
    } catch {
      /* ignore corrupt entry */
    }
  });
  return out;
}
