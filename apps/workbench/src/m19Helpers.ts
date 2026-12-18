// M1.9/M3.1/M3.5 前端纯逻辑工具：顶栏短标题提炼、流式增量预览解析、模型诚实标注、会话笔记、双语切入胶囊与未定前提持久化
import { createContext } from 'react';
import {
  BILINGUAL_BASELINE_HOLD,
  BILINGUAL_OPEN_STARTERS,
  BILINGUAL_SPARK_STARTERS,
  type UiLocale,
} from '@arkhe/i18n-locales';
import type { Edition, GuideTurn } from '@arkhe/shared-contracts';

/** 将长篇原话提炼为 ≤ max 字的简洁顶栏短语，避免把几百字原话硬塞成单行截断。 */
export function distillShortTitle(raw: string, max = 24): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return '新思考';
  const stripped = clean
    .replace(/^(?:请问|想请教一下|帮我分析一下|帮我看看|我想做一个|我正在考虑|我在思考要|我在纠结|关于)\s*/u, '')
    .trim();
  const base = stripped || clean;
  const firstSentence = base.split(/[。！？!?；;\n]/u)[0]?.trim() || base;
  const commaParts = firstSentence.split(/[，,]/u).map((s) => s.trim()).filter(Boolean);
  const candidate = commaParts.length > 1 && [...commaParts[0]].length >= 6 && [...commaParts[0]].length <= max
    ? commaParts[0]
    : firstSentence;
  const chars = [...candidate];
  if (chars.length <= max) return candidate;
  return `${chars.slice(0, max - 1).join('')}…`;
}

/** 从尚未闭合的流式 JSON 片段中增量提取 restated 与 preliminaryTake，让用户不用干等整段完成。 */
export function extractStreamingGuidePreview(raw: string): {
  restated?: string;
  preliminaryTake?: string;
} {
  if (!raw) return {};
  const extractField = (key: string): string | undefined => {
    const marker = `"${key}"`;
    const idx = raw.indexOf(marker);
    if (idx < 0) return undefined;
    const colon = raw.indexOf(':', idx + marker.length);
    if (colon < 0) return undefined;
    const quoteStart = raw.indexOf('"', colon + 1);
    if (quoteStart < 0) return undefined;
    let out = '';
    let escaped = false;
    for (let i = quoteStart + 1; i < raw.length; i++) {
      const ch = raw[i];
      if (escaped) {
        if (ch === 'n') out += '\n';
        else if (ch === 't') out += '\t';
        else out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') break;
      out += ch;
    }
    return out.trim() || undefined;
  };
  const restated = extractField('restated');
  const preliminaryTake = extractField('preliminaryTake');
  return {
    ...(restated ? { restated } : {}),
    ...(preliminaryTake ? { preliminaryTake } : {}),
  };
}

/** 诚实格式化模型名：离线回放绝不伪装成实时真模型。 */
export function formatModelBadge(
  model: string,
  opts: { isOfflineReplay?: boolean; liveModel?: boolean } = {},
): string {
  const clean = model.trim() || 'unknown-model';
  if (opts.isOfflineReplay || opts.liveModel === false) {
    return `离线回放（${clean}）`;
  }
  return clean;
}

function notesKey(sessionId: string): string {
  return `arkhe.m19.notes.${sessionId}`;
}

function storage(): { getItem(k: string): string | null; setItem(k: string, v: string): void } | null {
  const g = globalThis as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } };
  return g.localStorage ?? null;
}

export function loadThinkingNote(sessionId: string): string {
  try {
    return storage()?.getItem(notesKey(sessionId)) ?? '';
  } catch {
    return '';
  }
}

export function saveThinkingNote(sessionId: string, content: string): void {
  try {
    storage()?.setItem(notesKey(sessionId), content);
  } catch {
    /* ignore quota */
  }
}

export function appendSnippetToNote(current: string, sourceLabel: string, snippet: string): string {
  const clean = snippet.replace(/\s+/g, ' ').trim();
  if (!clean) return current;
  const line = `- **${sourceLabel}**：${clean}`;
  if (!current.trim()) return `### 摘录与思考\n\n${line}\n`;
  const sep = current.endsWith('\n') ? '' : '\n';
  return `${current}${sep}${line}\n`;
}

export interface StarterScenario {
  id: string;
  tag: string;
  title: string;
  desc: string;
  prompt: string;
}

/** M3.1 定稿 5 种白话切入胶囊（标题原文不可改，tag/title/desc 须通过反黑话门禁）。 */
export const OPEN_INQUIRY_STARTERS: readonly StarterScenario[] = [
  {
    id: 'chat_sort',
    tag: '先聊开',
    title: '随便聊聊，理理思路',
    desc: '想法还很散也没关系，先说几句大白话，一起把真正纠结的点理出来',
    prompt:
      '最近脑子里一直转一个念头，说不清到底该不该动手：手头老业务还能稳稳赚钱，但感觉增长慢下来了，想试试新方向又怕把精力扯散，帮我先理理真正卡在哪。',
  },
  {
    id: 'have_assets',
    tag: '盘手头牌',
    title: '我有点东西，看能干啥',
    desc: '把你手里现成的人脉、手艺、货源或老客户摊开，看看顺手能长出什么新路子',
    prompt:
      '我手里有几年积累下来的几百个精准老客户微信，还有一套熟门熟路的供应链关系，平时闲着挺可惜的，想看看拿手上这点家底能试什么风险小的新生意。',
  },
  {
    id: 'customer_day',
    tag: '看买家',
    title: '还原客户真实的一天',
    desc: '别光听自己觉得好，跟着真实买家从早到晚走一遍，看他什么时候真愿意掏钱',
    prompt:
      '我想给附近写字楼上班族做一款工作日午餐包月，总觉得大家天天愁吃什么，但我心里没底——帮我还原一个普通打工人中午点餐真实的一天，看他到底会不会换掉现在的外卖。',
  },
  {
    id: 'compare_options',
    tag: '做取舍',
    title: '几个方案比一比',
    desc: '把手里两三个纠结的选项摆到一张桌上，算清各自赚头、投入和退路',
    prompt:
      '现在面前有两条路二选一：一是把现有工具降价到 99 元/月冲量，二是定 299 元/月配人工上手辅导保毛利，两条路各有诱惑也各有坑，帮我把它们摆一起比一比。',
  },
  {
    id: 'find_flaws',
    tag: '找毛病',
    title: '专挑死穴，泼我冷水',
    desc: '先别夸，把最容易亏钱、被抄走或中途卡壳的地方直接指出来',
    prompt:
      '我打算投 20 万在社区底商开一家 24 小时自助自习室，自己越算越觉得能成，但我怕当局者迷——先别顺着我说，专门挑这套计划最容易亏钱和做不下去的死穴，狠狠泼点冷水。',
  },
];

export interface BaselineStarter {
  id: string;
  badge: string;
  title: string;
  desc: string;
  promptPrefix: string;
  standalonePrompt: string;
}

/** M3.1 默认对照基准胶囊：与 5 张白话切入胶囊分开独立呈现，拿「不折腾」当标尺。 */
export const BASELINE_HOLD_STARTER: BaselineStarter = {
  id: 'baseline_hold',
  badge: '默认对照基准',
  title: '如果不做这事（守好老本行）',
  desc: '先拿「维持现状、把钱和精力留在老本行」当标尺对照，看新动作值不值得折腾',
  promptPrefix: '请同时拿「如果不做这事（守好老本行）」当默认对照基准来比：',
  standalonePrompt:
    '在决定要不要动手之前，我想先以「如果不做这事（守好老本行）」为对照基准算一笔账：如果我不折腾新事，把这笔钱和精力全留给现有老本行，一年后会是什么样？再帮我对比动手做新事到底值不值。',
};

/** 将「守好老本行」默认对照基准预填或追加到当前输入框草稿中（幂等，不重复追加）。 */
export function applyBaselineHoldToDraft(currentDraft: string, locale: UiLocale = 'zh-CN'): string {
  const starter = getBaselineHoldStarter(locale);
  const trimmed = currentDraft.trim();
  if (!trimmed) return starter.standalonePrompt;
  if (trimmed.includes(starter.title)) return currentDraft;
  return locale === 'en-US'
    ? `${trimmed}\n${starter.promptPrefix}If I keep my cash and energy in my current lane for a year, is this new move really worth it?`
    : `${trimmed}\n${starter.promptPrefix}如果不做这件事、把钱和精力守在老本行里，一年后对比值不值得折腾？`;
}

export function getOpenInquiryStarters(locale: UiLocale = 'zh-CN', edition: Edition = 'executive'): StarterScenario[] {
  const src = edition === 'spark' ? BILINGUAL_SPARK_STARTERS : BILINGUAL_OPEN_STARTERS;
  return src.map((item) => ({
    id: item.id,
    tag: item.tag[locale],
    title: item.title[locale],
    desc: item.desc[locale],
    prompt: item.prompt[locale],
  }));
}

export function getBaselineHoldStarter(locale: UiLocale = 'zh-CN'): BaselineStarter {
  return {
    id: BILINGUAL_BASELINE_HOLD.id,
    badge: BILINGUAL_BASELINE_HOLD.badge[locale],
    title: BILINGUAL_BASELINE_HOLD.title[locale],
    desc: BILINGUAL_BASELINE_HOLD.desc[locale],
    promptPrefix: BILINGUAL_BASELINE_HOLD.promptPrefix[locale],
    standalonePrompt: BILINGUAL_BASELINE_HOLD.standalonePrompt[locale],
  };
}

/** M3.1 零压力出口按钮原文（严禁改字，严禁走普通回答路径）。 */
export const ZERO_PRESSURE_EXIT_LABEL = '还不确定，先把这当未知风险往下聊';

export function getZeroPressureExitLabel(locale: UiLocale = 'zh-CN'): string {
  return locale === 'en-US'
    ? 'Not sure yet — mark this as an open risk and keep going'
    : ZERO_PRESSURE_EXIT_LABEL;
}

function undecidedPremisesKey(sessionId: string): string {
  return `arkhe.m31.undecided.${sessionId}`;
}

/** 合并并去重多来源未定前提，保持原有顺序。 */
export function mergeUndecidedPremises(
  ...lists: Array<readonly string[] | undefined | null>
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const raw of list) {
      const clean = raw.replace(/\s+/g, ' ').trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/** 向未定前提列表追加一条前提（自动去空、去重、保序）。 */
export function appendUndecidedPremise(
  current: readonly string[],
  label: string,
): string[] {
  return mergeUndecidedPremises(current, [label]);
}

/** 从当前追问轮提炼一条简洁、可读的未定前提短语。 */
export function extractUndecidedPremiseLabel(
  turn: Pick<GuideTurn, 'missing' | 'topicLabel' | 'nextQuestion'>,
): string {
  const qText = turn.nextQuestion?.question?.trim() ?? '';
  const missing = (turn.missing ?? []).map((m) => m.trim()).filter(Boolean);
  if (missing.length > 0) {
    if (qText) {
      const matched = missing.find((m) => {
        const parts = m.split(/[与和及、/\s]+/).filter((p) => [...p].length >= 2);
        return parts.some((p) => qText.includes(p));
      });
      if (matched) return matched;
    }
    return missing[0];
  }
  if (qText) {
    const stripped = qText
      .replace(/^(?:关于|回到)你提到的[「“"][^」”"]+[」”"][，,：:]\s*/u, '')
      .replace(/[？?！!。.\s]+$/u, '')
      .trim();
    if (stripped) {
      const chars = [...stripped];
      return chars.length <= 18 ? stripped : `${chars.slice(0, 17).join('')}…`;
    }
  }
  return turn.topicLabel?.trim() || '关键前提';
}

/**
 * M3.1 结论卡顶部诚实前提声明条格式化函数。
 * 空列表返回 null（整条声明不渲染）；中文严格按原文模板输出，英文自然白话输出。
 */
export function formatUndecidedPremisesBanner(premises: readonly string[], locale: UiLocale = 'zh-CN'): string | null {
  const merged = mergeUndecidedPremises(premises);
  if (merged.length === 0) return null;
  if (locale === 'en-US') {
    return `This takeaway assumes "${merged.join(', ')}" are still undecided — if those change, the conclusion may flip.`;
  }
  return `下面的结论是在「${merged.join('、')}」还没定的前提下给的，这几项一变，结论可能就变`;
}

export function loadUndecidedPremises(sessionId: string): string[] {
  try {
    const raw = storage()?.getItem(undecidedPremisesKey(sessionId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return mergeUndecidedPremises(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return [];
  }
}

export function saveUndecidedPremises(sessionId: string, premises: readonly string[]): void {
  try {
    const clean = mergeUndecidedPremises(premises);
    storage()?.setItem(undecidedPremisesKey(sessionId), JSON.stringify(clean));
  } catch {
    /* ignore quota */
  }
}

export interface UndecidedPremisesContextValue {
  premises: readonly string[];
  deferPremise(premiseLabel: string, questionText: string): void;
}

/** 跨组件会话级未定前提上下文（Shell 提供，GuideCard 写入，VerdictCard 顶部声明条消费，零侵入 ThreadView）。 */
export const UndecidedPremisesContext = createContext<UndecidedPremisesContextValue>({
  premises: [],
  deferPremise: () => {},
});
