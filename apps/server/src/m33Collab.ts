// M3.3 服务端辅助模块：局域网安全绑定与 Host 校验（严禁 0.0.0.0）、@混编（真人 + AI 顾问 + 合伙人分身）路由解析。
import type { IncomingMessage } from 'node:http';
import { networkInterfaces } from 'node:os';
import {
  CORE_SEATS,
  type DataFeedAttachment,
  type GuideTurn,
  type Locale,
  type RoomChatMessage,
  type RoomParticipant,
  type SeatId,
  type SeatSpec,
  type WhiteboardSnapshot,
} from '@arkhe/shared-contracts';
import { formatDataFeedsForPrompt, formatWhiteboardForPrompt } from '@arkhe/core-engine';
import { resolveMentionTargets } from './orcadBridge.js';

const PRIVATE_IPV4_RE = /^(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/;
const MDNS_LOCAL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/i;

export function isPrivateLanIpv4(ip: string): boolean {
  if (!PRIVATE_IPV4_RE.test(ip)) return false;
  return ip.split('.').every((part) => {
    const n = Number(part);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

/** 扫描本机网卡，返回首个私有局域网 IPv4（如 192.168.x.x / 10.x.x.x）；找不到则回退 127.0.0.1。绝不返回 0.0.0.0。 */
export function detectLanIpv4(): string {
  const ifaces = networkInterfaces();
  const candidates: string[] = [];
  for (const list of Object.values(ifaces)) {
    for (const addr of list ?? []) {
      if (addr.internal || addr.family !== 'IPv4') continue;
      if (isPrivateLanIpv4(addr.address)) {
        candidates.push(addr.address);
      }
    }
  }
  // 优先常见办公/家庭局域网 192.168.*，其次 10.*，再 172.16-31.*
  candidates.sort((a, b) => {
    const rank = (ip: string) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
    return rank(a) - rank(b);
  });
  return candidates[0] ?? '127.0.0.1';
}

export interface RemoteBindOptions {
  /** 显式远程安全模式所需的强访问口令（≥16 字符），绝不允许无鉴权暴露 0.0.0.0 */
  remoteAccessSecret?: string;
}

/**
 * 校验监听绑定地址：
 * - 默认只允许 127.0.0.1 / localhost 或明确私有局域网 IPv4，硬拒绝无鉴权 0.0.0.0 / :: 裸奔；
 * - M3.5 远程部署模式：显式设置 ARKHE_BIND_HOST=0.0.0.0 且提供强访问密钥（≥16 字符）时允许绑定 0.0.0.0。
 */
export function resolveSafeBindHost(rawHost?: string, lanEnabled = false, opts?: RemoteBindOptions): string {
  const host = rawHost?.trim();
  if (host) {
    if (host === '0.0.0.0' || host === '::' || host === '*') {
      const secret = opts?.remoteAccessSecret?.trim() ?? '';
      if (host === '0.0.0.0' && secret.length >= 16) {
        return '0.0.0.0';
      }
      throw new Error('安全红线：禁止无鉴权绑定 0.0.0.0 / :: 全网卡，请绑定 127.0.0.1 / 私有局域网 IPv4，或配置 ≥16 位强 ARKHE_ACCESS_SECRET 开启远程模式');
    }
    if (host === '127.0.0.1' || host === 'localhost' || isPrivateLanIpv4(host)) {
      return host;
    }
    throw new Error(`安全红线：拒绝绑定非局域网地址 ${host}`);
  }
  return lanEnabled ? detectLanIpv4() : '127.0.0.1';
}

export function normalizePublicOrigin(rawOrigin?: string): string | undefined {
  const trimmed = rawOrigin?.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return u.origin;
  } catch {
    return undefined;
  }
}

/**
 * 解析面向公网/局域网分享链接与二维码的外部基址：
 * 1) 优先显式环境变量 ARKHE_PUBLIC_ORIGIN (https://...)
 * 2) 其次兼容反向代理头 X-Forwarded-Proto + X-Forwarded-Host（安全字符白名单校验）
 * 3) 回退本机私有局域网地址 http://<lanIp>:<port>
 */
export function resolvePublicBaseUrl(
  req: Pick<IncomingMessage, 'headers'> | undefined,
  port: number,
  lanIp: string,
  publicOrigin?: string,
): string {
  const explicit = normalizePublicOrigin(publicOrigin);
  if (explicit) return explicit;
  if (req) {
    const xfHostRaw = req.headers['x-forwarded-host'];
    const xfProtoRaw = req.headers['x-forwarded-proto'];
    const xfHost = typeof xfHostRaw === 'string' ? xfHostRaw.split(',')[0].trim() : '';
    const xfProto = typeof xfProtoRaw === 'string' ? xfProtoRaw.split(',')[0].trim().toLowerCase() : '';
    if (xfHost && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(xfHost) && xfHost !== '0.0.0.0' && (xfProto === 'http' || xfProto === 'https')) {
      return `${xfProto}://${xfHost}`;
    }
  }
  return `http://${lanIp}:${port}`;
}

/**
 * 校验 HTTP Host 头（防 DNS rebinding）：
 * - 始终放行 127.0.0.1:<port> / localhost:<port>
 * - 当局域网协作开启时，放行 RFC1918 私有 IPv4:<port> 与 *.local:<port>
 * - 当远程模式配置了 publicOrigin（如 https://arkhe.example.com）时，放行匹配该公网域名（含带/不带端口与反代内网直连）
 * - 严格拒绝未授权公网域名与 0.0.0.0
 */
export function isAllowedHostHeader(
  hostHeader: string | undefined,
  port: number,
  allowLan: boolean,
  publicOrigin?: string,
): boolean {
  if (!hostHeader) return false;
  if (hostHeader === `127.0.0.1:${port}` || hostHeader === `localhost:${port}` || hostHeader === `[::1]:${port}`) {
    return true;
  }
  const normalizedPub = normalizePublicOrigin(publicOrigin);
  if (normalizedPub) {
    try {
      const pubUrl = new URL(normalizedPub);
      const lower = hostHeader.toLowerCase();
      if (lower === pubUrl.host.toLowerCase() || lower === pubUrl.hostname.toLowerCase() || lower === `${pubUrl.hostname.toLowerCase()}:${port}`) {
        return true;
      }
    } catch {}
  }
  if (!allowLan) return false;
  const suffix = `:${port}`;
  if (!hostHeader.endsWith(suffix)) return false;
  const hostname = hostHeader.slice(0, -suffix.length);
  if (hostname === '0.0.0.0') return false;
  return isPrivateLanIpv4(hostname) || MDNS_LOCAL_RE.test(hostname);
}

/** 校验 Origin 头（支持本机、局域网与显式配置的远程 publicOrigin） */
export function isAllowedOriginHeader(
  origin: string,
  port: number,
  extraOrigins: ReadonlySet<string>,
  allowLan: boolean,
  publicOrigin?: string,
): boolean {
  if (extraOrigins.has(origin)) return true;
  if (origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`) return true;
  const normalizedPub = normalizePublicOrigin(publicOrigin);
  if (normalizedPub && origin === normalizedPub) return true;
  if (!allowLan) return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== 'http:') return false;
    const uPort = u.port ? Number(u.port) : 80;
    if (uPort !== port) return false;
    return isPrivateLanIpv4(u.hostname) || MDNS_LOCAL_RE.test(u.hostname);
  } catch {
    return false;
  }
}

/* ---------- 多真人 + AI 顾问 + 合伙人分身 `@` 混编路由解析 ---------- */

const MENTION_ALL_HUMANS_RE = /@(?:全体真人|所有真人|全体队友|各位队友|humans?)(?=$|[\s,，。！!？?:：;；])/i;
const MENTION_EVERYONE_MIXED_RE = /@(?:所有人|全体成员|混编全体|everyone)(?=$|[\s,，。！!？?:：;；])/i;
const MENTION_ALL_AI_RE = /@(?:全体专家|全体顾问|全体|全體|全员|全員|all)(?=$|[\s,，。！!？?:：;；])/i;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface MixedMentionResolution {
  targetSeats: SeatId[];
  mentionedHumans: Array<{ id: string; displayName: string }>;
  error?: string;
}

/**
 * 解析混编 `@` 点名：同时支持点名房间内的真人参与者（`@老周`、`@全体真人`）与 AI 顾问/合伙人分身（`@管钱的人`、`@老周分身`、`@全体顾问`）。
 * - 若消息只点名了真人（未点名任何 AI 顾问）：`targetSeats = []`，不强行触发 AI 抢答。
 * - 若消息同时点名了真人和 AI（如 `@老周 @管钱的人 这个账期怎么看`）：两者全部命中。
 * - 若消息含 `@所有人`：同时通知全体真人并召集最多 3 位核心/在场 AI 顾问。
 */
export function resolveMixedMentionTargets(input: {
  message: string;
  targetSeats?: unknown;
  targetHumanIds?: unknown;
  sessionSeats: readonly SeatSpec[];
  participants: readonly RoomParticipant[];
  latestGuide?: GuideTurn;
}): MixedMentionResolution {
  const { message, targetSeats, targetHumanIds, sessionSeats, participants, latestGuide } = input;
  const mentionedHumans: Array<{ id: string; displayName: string }> = [];
  const pushHuman = (p: RoomParticipant) => {
    if (!mentionedHumans.some((h) => h.id === p.id)) {
      mentionedHumans.push({ id: p.id, displayName: p.displayName });
    }
  };

  // 1) 显式 targetHumanIds
  if (targetHumanIds !== undefined) {
    if (!Array.isArray(targetHumanIds)) {
      return { targetSeats: [], mentionedHumans: [], error: 'targetHumanIds must be an array' };
    }
    for (const raw of targetHumanIds) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const found = participants.find((p) => p.id === raw.trim());
      if (found) pushHuman(found);
    }
  }

  // 2) 从消息文本中匹配 `@真人姓名` / `@全体真人` / `@所有人`
  if (MENTION_ALL_HUMANS_RE.test(message) || MENTION_EVERYONE_MIXED_RE.test(message)) {
    for (const p of participants) pushHuman(p);
  }

  // 按名字长度降序匹配真人，避免短名抢吃长名；排除紧跟“分身”二字的情况（如 @老周分身 应命中合伙人分身而非真人老周）
  const sortedParticipants = [...participants].sort((a, b) => b.displayName.length - a.displayName.length);
  const humanMatchedSpans: Array<[number, number]> = [];
  let strippedForAi = message;

  for (const p of sortedParticipants) {
    const name = p.displayName.trim();
    if (!name) continue;
    // 如果某个 AI 顾问/分身名本身比真人名更长且匹配（例如“老周分身”），不要被真人名“老周”误吃
    const re = new RegExp(`@${escapeRegex(name)}(?!分身)(?=$|[\\s,，。！!？?:：;；@])`, 'gi');
    for (const m of message.matchAll(re)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const end = idx + m[0].length;
      if (humanMatchedSpans.some(([s, e]) => idx < e && end > s)) continue;
      humanMatchedSpans.push([idx, end]);
      pushHuman(p);
    }
    strippedForAi = strippedForAi.replace(re, ' ');
  }

  // 3) 若显式传了 targetSeats（非空数组），按原逻辑校验
  if (Array.isArray(targetSeats) && targetSeats.length > 0) {
    const res = resolveMentionTargets(message, targetSeats, sessionSeats, latestGuide);
    if (res.error) return { targetSeats: [], mentionedHumans, error: res.error };
    return { targetSeats: res.targets, mentionedHumans };
  }
  if (targetSeats !== undefined && !Array.isArray(targetSeats)) {
    return { targetSeats: [], mentionedHumans, error: 'targetSeats must be an array of seat ids' };
  }

  const hasExplicitTargetHumans = Array.isArray(targetHumanIds) && targetHumanIds.some((x) => typeof x === 'string' && x.trim().length > 0);

  // 4) 若请求含 targetHumanIds 且 targetSeats 为空数组（或命中真人且 targetSeats 为空数组）→ 纯真人点名，严格绝不触发 AI 抢答
  if (Array.isArray(targetSeats) && targetSeats.length === 0 && (mentionedHumans.length > 0 || hasExplicitTargetHumans)) {
    return { targetSeats: [], mentionedHumans };
  }

  // 5) 检测剩余文本里是否还包含对 AI 顾问 / 分身 / 全体顾问的 `@`
  const hasExplicitAiAll = MENTION_EVERYONE_MIXED_RE.test(message) || MENTION_ALL_AI_RE.test(strippedForAi);
  const stillHasAt = /@[^\s,，。！!？?:：;；]+/.test(strippedForAi.replace(MENTION_ALL_HUMANS_RE, ''));

  if ((mentionedHumans.length > 0 || hasExplicitTargetHumans) && !hasExplicitAiAll && !stillHasAt) {
    // 纯点名真人（如 `@老周 帮我看下上月房租` 或显式传 targetHumanIds 且未点名 AI），绝不触发 AI 抢答
    return { targetSeats: [], mentionedHumans };
  }

  const aiRes = resolveMentionTargets(
    hasExplicitAiAll ? message : strippedForAi,
    undefined,
    sessionSeats,
    latestGuide,
  );
  if (aiRes.error) return { targetSeats: [], mentionedHumans, error: aiRes.error };

  // 若原消息仅点名了真人（strippedForAi 里根本没有匹配任何 AI 别名，只是 resolveMentionTargets 兜底返回了 steward），
  // 检查 strippedForAi 是否真的命中了某席位名或 @all
  if (mentionedHumans.length > 0 && !hasExplicitAiAll && aiRes.targets.length === 1 && aiRes.targets[0] === 'steward') {
    const explicitSteward = /@(?:steward|大内总管|大內總管|总管|總管|小管家)/i.test(strippedForAi);
    if (!explicitSteward) {
      return { targetSeats: [], mentionedHumans };
    }
  }

  return { targetSeats: aiRes.targets, mentionedHumans };
}

/** 构造注入给 AI 顾问的房间近期对话 + 本地喂数 + 协同白板补充上下文 */
export function buildCollabExtraContext(input: {
  dataFeeds?: readonly DataFeedAttachment[];
  roomMessages?: readonly RoomChatMessage[];
  participants?: readonly RoomParticipant[];
  whiteboardSnapshot?: WhiteboardSnapshot | null;
  locale?: Locale;
}): string {
  const isEn = input.locale === 'en-US';
  const parts: string[] = [];
  const wbBlock = formatWhiteboardForPrompt(input.whiteboardSnapshot, 1200, input.locale ?? 'zh-CN');
  if (wbBlock) parts.push(wbBlock);
  const feedBlock = formatDataFeedsForPrompt(input.dataFeeds, 1400, input.locale ?? 'zh-CN');
  if (feedBlock) parts.push(feedBlock);
  if (input.participants && input.participants.length > 1) {
    parts.push(
      isEn
        ? `[Human participants in room] ${input.participants.map((p) => `${p.displayName}${p.roleTitle ? ` (${p.roleTitle})` : ''}`).join(', ')}`
        : `【当前同房真人参与者】${input.participants.map((p) => `${p.displayName}${p.roleTitle ? `（${p.roleTitle}）` : ''}`).join('、')}`,
    );
  }
  if (input.roomMessages && input.roomMessages.length > 0) {
    const recent = input.roomMessages.slice(-5).map((m) => `- ${m.senderName}: ${m.text.slice(0, 140)}`);
    parts.push(isEn ? `[Recent room discussion]\n${recent.join('\n')}` : `【房间近期真人讨论】\n${recent.join('\n')}`);
  }
  return parts.join('\n');
}

export function isCoreSeatId(id: string): boolean {
  return (CORE_SEATS as readonly string[]).includes(id);
}
