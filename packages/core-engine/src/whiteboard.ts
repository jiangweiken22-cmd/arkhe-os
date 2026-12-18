import type { Locale, WhiteboardSnapshot } from '@arkhe/shared-contracts';
import { redact } from './redact.js';

const PLACEHOLDER_GLOBAL_RE = /\[(?:EMAIL|ID|PHONE|AMOUNT|ORG|PERSON)_\d+\]/g;

function redactWithCount(raw: string): { text: string; count: number } {
  const res = redact(raw);
  const keys = new Set(Object.keys(res.map));
  if (keys.size === 0) return { text: res.text, count: 0 };
  let count = 0;
  for (const m of res.text.matchAll(PLACEHOLDER_GLOBAL_RE)) {
    if (keys.has(m[0])) count++;
  }
  return { text: res.text, count: Math.max(count, keys.size) };
}

export interface WhiteboardAnalyzeInput {
  sessionId: string;
  textElements: readonly string[];
  noteSummary?: string;
  imageDataUrl?: string;
  question?: string;
  locale?: Locale;
  updatedBy?: string;
  now?: number;
}

export interface WhiteboardAnalyzeOutput {
  extractedPoints: string[];
  redactedSummary?: string;
  redactedQuestion?: string;
  redactedCount: number;
  snapshot: WhiteboardSnapshot;
  roomMessageText: string;
  promptEvidence: string;
}

/**
 * M4.0 白板内容提取与脱敏：
 * - 所有白板文本标签、备注摘要与提问在送往顾问团或落库证据上下文前，必须经过 `redact()` 脱敏；
 * - 去除空白与重复标签，输出结构化要点、脱敏计数与双语顾问团上下文块。
 */
export function analyzeWhiteboardInput(input: WhiteboardAnalyzeInput): WhiteboardAnalyzeOutput {
  const now = input.now ?? Date.now();
  const locale: Locale = input.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const seen = new Set<string>();
  const extractedPoints: string[] = [];
  let redactedCount = 0;

  for (const rawEl of input.textElements) {
    if (typeof rawEl !== 'string') continue;
    const lines = rawEl
      .split(/\r?\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const line of lines) {
      const clipped = line.slice(0, 500);
      const r = redactWithCount(clipped);
      redactedCount += r.count;
      const normalized = r.text.replace(/\s+/g, ' ').trim();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      extractedPoints.push(normalized);
      if (extractedPoints.length >= 100) break;
    }
    if (extractedPoints.length >= 100) break;
  }

  let redactedSummary: string | undefined;
  if (typeof input.noteSummary === 'string' && input.noteSummary.trim()) {
    const r = redactWithCount(input.noteSummary.trim().slice(0, 2000));
    redactedCount += r.count;
    redactedSummary = r.text.trim();
    if (extractedPoints.length === 0 && redactedSummary) {
      for (const line of redactedSummary.split(/\r?\n+/).map((s) => s.trim()).filter(Boolean)) {
        if (!seen.has(line)) {
          seen.add(line);
          extractedPoints.push(line);
        }
      }
    }
  }

  let redactedQuestion: string | undefined;
  if (typeof input.question === 'string' && input.question.trim()) {
    const r = redactWithCount(input.question.trim().slice(0, 1000));
    redactedCount += r.count;
    redactedQuestion = r.text.trim();
  }

  const hasImage = typeof input.imageDataUrl === 'string' && input.imageDataUrl.trim().startsWith('data:image/');

  const snapshot: WhiteboardSnapshot = {
    sessionId: input.sessionId,
    extractedPoints,
    ...(redactedSummary ? { noteSummary: redactedSummary } : {}),
    redactedCount,
    ...(hasImage ? { hasImage: true } : {}),
    updatedAt: now,
    ...(input.updatedBy ? { updatedBy: input.updatedBy } : {}),
  };

  const promptEvidence = formatWhiteboardForPrompt(snapshot, 1600, locale);

  const previewPoints = extractedPoints.slice(0, 8).map((p, i) => `${i + 1}. ${p}`).join('\n');
  const header = isEn
    ? `[Whiteboard Snapshot (${extractedPoints.length} points, ${redactedCount} redacted)]`
    : `【白板要点已喂给顾问团（共 ${extractedPoints.length} 条，已脱敏 ${redactedCount} 处）】`;
  const parts: string[] = [header];
  if (redactedSummary) {
    parts.push(isEn ? `Summary: ${redactedSummary}` : `摘要：${redactedSummary}`);
  }
  if (previewPoints) {
    parts.push(previewPoints);
  }
  if (redactedQuestion) {
    parts.push(isEn ? `Question: ${redactedQuestion}` : `追问：${redactedQuestion}`);
  }
  const roomMessageText = parts.join('\n').slice(0, 1500);

  return {
    extractedPoints,
    ...(redactedSummary ? { redactedSummary } : {}),
    ...(redactedQuestion ? { redactedQuestion } : {}),
    redactedCount,
    snapshot,
    roomMessageText,
    promptEvidence,
  };
}

/** 将脱敏后的白板快照格式化为顾问团提示词证据块 */
export function formatWhiteboardForPrompt(
  snapshot: WhiteboardSnapshot | null | undefined,
  maxChars = 1400,
  locale: Locale = 'zh-CN',
): string {
  if (!snapshot) return '';
  if (snapshot.extractedPoints.length === 0 && !snapshot.noteSummary) return '';
  const isEn = locale === 'en-US';
  const lines: string[] = [
    isEn
      ? `[Collaborative Whiteboard Snapshot${snapshot.hasImage ? ' (with diagram)' : ''}]`
      : `【多人协同白板结构化要点${snapshot.hasImage ? '（含白板示意图）' : ''}】`,
  ];
  if (snapshot.noteSummary) {
    lines.push(isEn ? `Summary: ${snapshot.noteSummary}` : `核心摘要：${snapshot.noteSummary}`);
  }
  for (const pt of snapshot.extractedPoints) {
    lines.push(`- ${pt}`);
  }
  const joined = lines.join('\n');
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
}
