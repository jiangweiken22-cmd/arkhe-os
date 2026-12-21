import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import type {
  ChannelId,
  DiscoveredLocalAgent,
  LocalAgentRadarReport,
  LocalAgentSourceKind,
  LocalAgentSpecialty,
  OrcadRuntimeStatus,
  PrivacyMode,
} from '@arkhe/shared-contracts';

export interface LocalRadarScanOptions {
  /** 已获取的 Orca 运行时状态（含全部 Bots 与已装引擎） */
  orcadStatus?: OrcadRuntimeStatus | null;
  /** 可选覆盖 fetch，用于单测与零公网环境 */
  fetchImpl?: typeof fetch;
  /** DSH 本地网关端口（默认 8326） */
  dshPort?: number;
  /** Ollama 本地端口（默认 11434） */
  ollamaPort?: number;
  /** Claude 本地自定义 Agent 目录（默认 ~/.claude/agents） */
  claudeAgentsDir?: string;
  /** 检查二进制是否存在的自定义探针（测试可注入） */
  probeBinary?: (bin: string) => Promise<boolean>;
  /** 检查桌面 App/本地路径是否存在（测试可注入） */
  pathExists?: (p: string) => boolean;
  /** 当前隐私模式 */
  privacyMode?: PrivacyMode;
  /** 当前绝密模式选定的本机离线模型 */
  activeOfflineModel?: string | null;
  /** 是否处于离线回放测试模式（true 时跳过真实宿主机探测） */
  isReplay?: boolean;
  /** 探测超时毫秒数（默认 1500ms） */
  timeoutMs?: number;
  now?: () => number;
}

const EMPTY_COUNTS: Record<LocalAgentSourceKind, number> = {
  orca_bot: 0,
  claude_agent: 0,
  codex_cli: 0,
  dsh_gateway: 0,
  doubao_minimax: 0,
  ollama_local: 0,
};

function defaultProbeBinary(bin: string, timeoutMs = 1200): Promise<boolean> {
  return new Promise((resolve) => {
    const child = execFile('which', [bin], { timeout: timeoutMs }, (err, stdout) => {
      resolve(!err && Boolean(stdout?.trim()));
    });
    child.on('error', () => resolve(false));
  });
}

function inferSpecialty(name: string, modelId: string, summary: string): {
  specialty: LocalAgentSpecialty;
  recommendedSeats: string[];
} {
  const bag = `${name} ${modelId} ${summary}`.toLowerCase();
  if (/(r1|reasoner|math|quant|cpa|finance|财税|算账|o3|o4|opus)/.test(bag)) {
    return { specialty: 'math_finance', recommendedSeats: ['cost_analyst', 'cpa', 'ceo'] };
  }
  if (/(coach|eq|doubao|豆包|minimax|sonnet|心智|心理|共情|人际)/.test(bag)) {
    return { specialty: 'mind_coach', recommendedSeats: ['steward', 'hrd'] };
  }
  if (/(flash|mini|haiku|fast|lite|3b|4b|7b|8b|1\.5b|swarm|批量|测价)/.test(bag)) {
    return { specialty: 'high_concurrency', recommendedSeats: ['guest:picky-buyer', 'guest:cmo'] };
  }
  if (/(codex|code|cto|engineer|dev|neon|技术|研发|架构)/.test(bag)) {
    return { specialty: 'coding_execution', recommendedSeats: ['cto', 'guest:cpo'] };
  }
  if (/(carbon|gemini|strategy|战略|总管|ceo|architect)/.test(bag)) {
    return { specialty: 'strategy_deep', recommendedSeats: ['steward', 'ceo', 'guest:rival'] };
  }
  return { specialty: 'general', recommendedSeats: ['ceo', 'guest:cmo'] };
}

function readClaudeCustomAgents(dir: string, exists: (p: string) => boolean): DiscoveredLocalAgent[] {
  if (!exists(dir)) return [];
  let entries: string[];
  try {
    entries = readdirSync(dir).filter((f) => f.endsWith('.md')).slice(0, 32);
  } catch {
    return [];
  }
  const out: DiscoveredLocalAgent[] = [];
  for (const file of entries) {
    const slug = basename(file, '.md');
    let summary = '本机自定义专家配置';
    try {
      const content = readFileSync(join(dir, file), 'utf8').slice(0, 600);
      const descMatch = /^description\s*:\s*(.+)$/im.exec(content);
      if (descMatch?.[1]?.trim()) {
        summary = descMatch[1].trim().replace(/^["']|["']$/g, '').slice(0, 100);
      } else {
        const firstLine = content.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('---') && !l.startsWith('#'));
        if (firstLine) summary = firstLine.slice(0, 100);
      }
    } catch {
      /* ignore unreadable file */
    }
    const cls = inferSpecialty(slug, `claude/${slug}`, summary);
    out.push({
      id: `claude-agent:${slug}`,
      name: slug,
      modelId: 'claude-opus-5-5',
      channelId: 'claude-cli',
      source: 'claude_agent',
      summary,
      specialty: cls.specialty,
      recommendedSeats: cls.recommendedSeats,
      isOfflineLocal: false,
      available: true,
    });
  }
  return out;
}

async function probeDshModels(port: number, fetchImpl: typeof fetch, timeoutMs: number): Promise<string[]> {
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/v1/models`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const list: any[] = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    return list
      .map((item) => (typeof item === 'string' ? item : typeof item?.id === 'string' ? item.id : ''))
      .filter((s): s is string => Boolean(s && s.trim()))
      .slice(0, 30);
  } catch {
    return [];
  }
}

async function probeOllamaModels(portOrHost: number | string, fetchImpl: typeof fetch, timeoutMs: number): Promise<{ reachable: boolean; models: string[] }> {
  try {
    const base = typeof portOrHost === 'number'
      ? `http://127.0.0.1:${portOrHost}`
      : (/^https?:\/\//i.test(portOrHost) ? portOrHost : `http://${portOrHost}`).replace(/\/+$/, '');
    const res = await fetchImpl(`${base}/api/tags`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { reachable: false, models: [] };
    const data: any = await res.json();
    const list: any[] = Array.isArray(data?.models) ? data.models : [];
    const models = list
      .map((m) => (typeof m?.name === 'string' ? m.name.trim() : typeof m?.model === 'string' ? m.model.trim() : ''))
      .filter(Boolean)
      .slice(0, 30);
    return { reachable: true, models };
  } catch {
    return { reachable: false, models: [] };
  }
}

function buildRecommendedSeatBindings(
  agents: readonly DiscoveredLocalAgent[],
  offlineConfidentialMode: boolean,
  activeOfflineModel: string | null,
): Record<string, { primaryModel: string; fallbackModel: string; channelId?: ChannelId; reason: string }> {
  const usable = agents.filter((a) => a.available);
  const pool = offlineConfidentialMode ? usable.filter((a) => a.isOfflineLocal) : usable;
  const pickAgent = (specialty: LocalAgentSpecialty, fallbackModelId: string, fallbackChannel: ChannelId): { modelId: string; channelId: ChannelId } => {
    if (offlineConfidentialMode && activeOfflineModel) {
      return { modelId: activeOfflineModel, channelId: 'ollama' };
    }
    const found = pool.find((a) => a.specialty === specialty) ?? pool[0];
    if (found) return { modelId: found.modelId, channelId: found.channelId };
    return { modelId: fallbackModelId, channelId: fallbackChannel };
  };
  const fallbackModel = offlineConfidentialMode
    ? (activeOfflineModel ?? pool[0]?.modelId ?? 'ollama/qwen3:8b')
    : (pool.find((a) => a.specialty === 'high_concurrency')?.modelId ?? 'deepseek-account/deepseek-flash');

  const costPick = pickAgent('math_finance', 'claude-opus-5-5', 'claude-cli');
  const stewardPick = pickAgent('strategy_deep', 'gemini-carbon-max', 'gemini-web');
  const ctoPick = pickAgent('coding_execution', 'gemini-4-neon', 'orcad');
  const coachPick = pickAgent('mind_coach', 'claude-opus-5-5', 'claude-cli');
  const audPick = pickAgent('high_concurrency', 'deepseek-account/deepseek-flash', 'dsh');

  return {
    cost_analyst: {
      primaryModel: costPick.modelId,
      fallbackModel,
      channelId: costPick.channelId,
      reason: '算账和现金流测算优先交给推理更稳的帮手',
    },
    steward: {
      primaryModel: stewardPick.modelId,
      fallbackModel,
      channelId: stewardPick.channelId,
      reason: '汇总分歧和收口判断交给统筹力强的帮手',
    },
    cto: {
      primaryModel: ctoPick.modelId,
      fallbackModel,
      channelId: ctoPick.channelId,
      reason: '看技术方案和交付工期交给工程强的帮手',
    },
    coach: {
      primaryModel: coachPick.modelId,
      fallbackModel,
      channelId: coachPick.channelId,
      reason: '私密定心锦囊交给分寸感和表达更稳的帮手',
    },
    audience: {
      primaryModel: audPick.modelId,
      fallbackModel,
      channelId: audPick.channelId,
      reason: '多人测价和快速访谈交给高并发快帮手',
    },
  };
}

/**
 * M3.2 本机全生态智能体雷达：
 * 一键扫描本机 Orca Bots / Claude 本地自定义 Agent / Codex CLI / DSH (8326) / 豆包与 MiniMax / 本机离线 Ollama (11434)，
 * 并按专长自动推荐配席与支持一键「纯本机断网绝密模式」。
 */
export async function scanLocalAgentEcosystem(opts: LocalRadarScanOptions = {}): Promise<LocalAgentRadarReport> {
  const now = opts.now ?? Date.now;
  const privacyMode: PrivacyMode = opts.privacyMode ?? 'masked';
  const offlineConfidentialMode = privacyMode === 'offline_confidential';

  if (opts.isReplay) {
    const replayAgents: DiscoveredLocalAgent[] = [
      {
        id: 'claude-cli:default',
        name: 'Claude 主力帮手',
        modelId: 'claude-opus-5-5',
        channelId: 'claude-cli',
        source: 'claude_agent',
        summary: '深度拆解与算账把关',
        specialty: 'math_finance',
        recommendedSeats: ['cost_analyst', 'cpa', 'ceo'],
        isOfflineLocal: false,
        available: true,
      },
      {
        id: 'dsh:deepseek-flash',
        name: 'DSH 高并发快帮手',
        modelId: 'deepseek-account/deepseek-flash',
        channelId: 'dsh',
        source: 'dsh_gateway',
        summary: '高并发买家测价与快速补数',
        specialty: 'high_concurrency',
        recommendedSeats: ['guest:picky-buyer', 'guest:cmo'],
        isOfflineLocal: false,
        available: true,
      },
      {
        id: 'ollama:qwen3-8b',
        name: '本机离线模型（qwen3:8b）',
        modelId: 'ollama/qwen3:8b',
        channelId: 'ollama',
        source: 'ollama_local',
        summary: '纯本机断网运行，数据不出电脑',
        specialty: 'general',
        recommendedSeats: ['steward', 'ceo', 'cost_analyst'],
        isOfflineLocal: true,
        available: true,
      },
    ];
    const countsBySource: Record<LocalAgentSourceKind, number> = {
      ...EMPTY_COUNTS,
      claude_agent: 1,
      dsh_gateway: 1,
      ollama_local: 1,
    };
    const activeOffline = opts.activeOfflineModel ?? 'ollama/qwen3:8b';
    return {
      scannedAt: now(),
      privacyMode,
      offlineConfidentialMode,
      activeOfflineModel: activeOffline,
      agents: replayAgents,
      countsBySource,
      ollamaReachable: true,
      ollamaModels: ['qwen3:8b'],
      recommendedSeatBindings: buildRecommendedSeatBindings(replayAgents, offlineConfidentialMode, activeOffline),
    };
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 1500;
  const dshPort = opts.dshPort ?? 8326;
  const envOllamaHost = (process.env.ARKHE_OLLAMA_HOST ?? process.env.OLLAMA_HOST)?.trim();
  const ollamaTarget: number | string = opts.ollamaPort ?? (envOllamaHost || 11434);
  const claudeDir = opts.claudeAgentsDir ?? join(homedir(), '.claude', 'agents');
  const probeBin = opts.probeBinary ?? ((bin: string) => defaultProbeBinary(bin, timeoutMs));
  const checkPath = opts.pathExists ?? existsSync;

  const [hasClaudeBin, hasCodexBin, hasMmxBin, dshModels, ollamaRes] = await Promise.all([
    probeBin('claude'),
    probeBin('codex'),
    probeBin('mmx'),
    probeDshModels(dshPort, fetchImpl, timeoutMs),
    probeOllamaModels(ollamaTarget, fetchImpl, timeoutMs),
  ]);

  const agents: DiscoveredLocalAgent[] = [];
  const seenIds = new Set<string>();
  const push = (item: DiscoveredLocalAgent) => {
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    agents.push(item);
  };

  // 1. Orca Bots（读取每个 Bot 的真实名称与职责简介）
  for (const bot of opts.orcadStatus?.bots ?? []) {
    if (bot.paused) continue;
    const summary = bot.roleSummary || `本机编排帮手（${bot.agent}）`;
    const cls = inferSpecialty(bot.name, `orca-bot:${bot.id}`, summary);
    push({
      id: `orca-bot:${bot.id}`,
      name: bot.name,
      modelId: `orca-bot:${bot.id}`,
      channelId: 'orcad',
      source: 'orca_bot',
      summary,
      specialty: cls.specialty,
      recommendedSeats: cls.recommendedSeats,
      isOfflineLocal: false,
      available: true,
    });
  }

  // 2. Claude CLI & 本机自定义 Agent (~/.claude/agents/*.md)
  if (hasClaudeBin) {
    push({
      id: 'claude-cli:opus',
      name: 'Claude 深度思考',
      modelId: 'claude-opus-5-5',
      channelId: 'claude-cli',
      source: 'claude_agent',
      summary: '长文深度拆解、算账复核与私密锦囊',
      specialty: 'math_finance',
      recommendedSeats: ['cost_analyst', 'cpa', 'ceo'],
      isOfflineLocal: false,
      available: true,
    });
  }
  for (const custom of readClaudeCustomAgents(claudeDir, checkPath)) {
    push(custom);
  }

  // 3. Codex CLI
  if (hasCodexBin) {
    push({
      id: 'codex-cli:default',
      name: 'Codex 工程帮手',
      modelId: 'codex/default',
      channelId: 'codex-cli',
      source: 'codex_cli',
      summary: '技术可行性评估、研发排期与代码验收',
      specialty: 'coding_execution',
      recommendedSeats: ['cto', 'guest:cpo'],
      isOfflineLocal: false,
      available: true,
    });
  }

  // 4. DSH 本地网关 (127.0.0.1:8326)
  for (const m of dshModels) {
    const cls = inferSpecialty(m, m, 'DSH 本地模型网关');
    push({
      id: `dsh:${m}`,
      name: m,
      modelId: m,
      channelId: 'dsh',
      source: 'dsh_gateway',
      summary: '本机高速模型通道',
      specialty: cls.specialty,
      recommendedSeats: cls.recommendedSeats,
      isOfflineLocal: false,
      available: true,
    });
  }

  // 5. 豆包 / MiniMax 本地通道
  const hasDoubao = checkPath('/Applications/Doubao.app');
  const hasMiniMaxApp = checkPath('/Applications/MiniMax Code.app');
  if (hasMiniMaxApp || hasMmxBin) {
    push({
      id: 'minimax:m4',
      name: 'MiniMax 帮手',
      modelId: 'minimax-m4',
      channelId: 'minimax-api',
      source: 'doubao_minimax',
      summary: '中文商业表达与快速分析',
      specialty: 'mind_coach',
      recommendedSeats: ['steward', 'guest:cmo'],
      isOfflineLocal: false,
      available: true,
    });
  }
  if (hasDoubao) {
    const orcadReachable = Boolean(opts.orcadStatus?.reachable);
    push({
      id: 'doubao:local',
      name: '豆包本地帮手',
      modelId: 'doubao/local',
      channelId: 'orcad',
      source: 'doubao_minimax',
      summary: orcadReachable
        ? '高情商沟通、内容与多模态辅助（经本机 Orca 桥接）'
        : '已检测到本机豆包桌面端（需连接本机 Orca 桥接后调用）',
      specialty: 'mind_coach',
      recommendedSeats: ['steward', 'hrd'],
      isOfflineLocal: false,
      available: orcadReachable,
    });
  }

  // 6. 本机离线 Ollama (127.0.0.1:11434)
  for (const om of ollamaRes.models) {
    const modelId = om.startsWith('ollama/') ? om : `ollama/${om}`;
    const cls = inferSpecialty(om, modelId, '纯本机离线模型，零外发');
    push({
      id: `ollama:${om}`,
      name: `本机离线 · ${om}`,
      modelId,
      channelId: 'ollama',
      source: 'ollama_local',
      summary: '纯本机断网运行，资料绝不离开这台电脑',
      specialty: cls.specialty,
      recommendedSeats: cls.recommendedSeats,
      isOfflineLocal: true,
      available: true,
    });
  }

  const countsBySource: Record<LocalAgentSourceKind, number> = { ...EMPTY_COUNTS };
  for (const a of agents) countsBySource[a.source] = (countsBySource[a.source] ?? 0) + 1;

  const firstOffline = ollamaRes.models[0] ? `ollama/${ollamaRes.models[0]}` : null;
  const activeOfflineModel = opts.activeOfflineModel ?? firstOffline;

  return {
    scannedAt: now(),
    privacyMode,
    offlineConfidentialMode,
    activeOfflineModel,
    agents,
    countsBySource,
    ollamaReachable: ollamaRes.reachable,
    ollamaModels: ollamaRes.models,
    recommendedSeatBindings: buildRecommendedSeatBindings(agents, offlineConfidentialMode, activeOfflineModel),
  };
}

/**
 * 动态模型路由解析：解除 5 模型硬编码限制，按模型前缀/特征路由至对应本机通道。
 */
export function resolveChannelIdForAnyModel(
  model: string,
  registeredChannels: ReadonlySet<ChannelId>,
): ChannelId | undefined {
  const m = model.trim();
  const lower = m.toLowerCase();
  if (!m) return undefined;

  if (lower.startsWith('ollama/') || lower.startsWith('ollama:')) {
    return registeredChannels.has('ollama') ? 'ollama' : undefined;
  }
  if (lower.startsWith('codex/') || lower.startsWith('codex:') || /^(?:gpt-|o1|o3|o4)/.test(lower)) {
    if (registeredChannels.has('codex-cli')) return 'codex-cli';
    if (registeredChannels.has('orcad')) return 'orcad';
    return undefined;
  }
  if (lower.startsWith('orca-bot:') || lower.startsWith('orcad/')) {
    return registeredChannels.has('orcad') ? 'orcad' : undefined;
  }
  if (lower.startsWith('claude')) {
    return registeredChannels.has('claude-cli') ? 'claude-cli' : undefined;
  }
  if (lower.startsWith('deepseek') || lower.startsWith('dsh/') || lower.includes('/deepseek')) {
    return registeredChannels.has('dsh') ? 'dsh' : undefined;
  }
  if (lower.startsWith('minimax')) {
    if (registeredChannels.has('minimax-api')) return 'minimax-api';
    if (registeredChannels.has('orcad')) return 'orcad';
    return undefined;
  }
  if (lower.startsWith('doubao')) {
    if (registeredChannels.has('orcad')) return 'orcad';
    if (registeredChannels.has('dsh')) return 'dsh';
    return undefined;
  }
  if (lower.startsWith('gemini-4-neon')) {
    return registeredChannels.has('orcad') ? 'orcad' : undefined;
  }
  if (lower.startsWith('gemini')) {
    if (registeredChannels.has('gemini-web')) return 'gemini-web';
    if (registeredChannels.has('orcad')) return 'orcad';
    return undefined;
  }
  // 其余 DSH 网关发现的开源/第三方模型走 dsh（若已注册）
  if (registeredChannels.has('dsh')) return 'dsh';
  if (registeredChannels.has('orcad')) return 'orcad';
  return undefined;
}
