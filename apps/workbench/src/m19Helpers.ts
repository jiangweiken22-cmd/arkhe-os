// M1.9 前端纯逻辑工具：顶栏短标题提炼、流式分诊增量预览解析、模型诚实标注与会话笔记持久化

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

export const OPEN_INQUIRY_STARTERS: readonly StarterScenario[] = [
  {
    id: 'equity',
    tag: '怎么分股',
    title: '合伙人怎么分股不伤和气',
    desc: '算清底薪、绩效、利润分成和话语权怎么配才合理',
    prompt:
      '我想做一个AI少年黑客松+俱乐部，我在思考要制定怎样的激励制度才能绑定住我的技术合伙人团队。他们想要20%利润+课时费+低底薪+偏高股份，我想用中高底薪+绩效+股份与分红权分离，这样对吗？',
  },
  {
    id: 'venture',
    tag: '想做新东西',
    title: '想做一件新事，先算值不值',
    desc: '看清谁真会付钱、多久回本，以及 48 小时怎么小试水',
    prompt: '我想开一家社区 24 小时自助自习室，前期投入 18 万，周边有三所中学和两个写字楼，这事值得做吗？',
  },
  {
    id: 'pricing',
    tag: '卖多少钱',
    title: '卖多少钱、怎么收钱更划算',
    desc: '权衡第一单好不好卖、赚的钱够不够垫、要不要分几档卖',
    prompt: '给团队现有的 B2B SaaS 加一个 AI 助手付费包，应该按 99 元/月低价走量，还是 299 元/月配专属模板保毛利？',
  },
  {
    id: 'hire',
    tag: '要不要招人',
    title: '团队要不要招人、怎么分工',
    desc: '判断该招全职核心岗还是先按项目试三个月',
    prompt: '目前业务刚到盈亏平衡点，我该花 40 万年薪招一名全职增长负责人，还是先用兼职顾问加绩效分成试跑三个月？',
  },
];
