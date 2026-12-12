import type { FourFieldSeatOutput } from '@arkhe/shared-contracts';

const JARGON_REPLACEMENTS: Array<[RegExp, string]> = [
  [/赋能/g, '直接帮到'],
  [/抓手/g, '具体切入动作'],
  [/生态闭环/g, '自己能赚回钱的完整流程'],
  [/闭环/g, '跑通收钱'],
  [/颗粒度/g, '具体细节'],
  [/组合拳/g, '连贯动作'],
  [/总而言之[，,]?/g, '直说结论：'],
  [/综上所述[，,]?/g, '看实测账本：'],
  [/值得注意的是[，,]?/g, '重点盯死：'],
  [/是一把双刃剑/g, '既有收益也有明确亏损风险'],
  [/双刃剑/g, '利弊对赌'],
  [/\bsynergistic\b/gi, 'combined'],
  [/\bleverage\b/gi, 'use'],
  [/\bholistic\b/gi, 'complete'],
];

/**
 * Strips leading boss/founder authorship cues and issues a blind proposal ID
 * so downstream seats evaluate the proposal without RLHF sycophancy.
 */
export function maskFounderProposal(rawTitle: string): {
  anonymousMaskId: string;
  neutralizedProposal: string;
} {
  let hash = 2166136261;
  for (let i = 0; i < rawTitle.length; i++) {
    hash ^= rawTitle.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
  const stripped = rawTitle
    .replace(/(我|老板|创始人|董事长)(觉得|非常看好|决定|想做|认为)/g, '待审提案主张')
    .replace(/\b(I really love|as founder I want|my pet idea)\b/gi, 'Candidate proposal:');
  return {
    anonymousMaskId: `ANON-PROP-${hex}`,
    neutralizedProposal: stripped.trim(),
  };
}

function tokenizeShingles(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/[\s.,!?;:，。！？；：、"'()（）【】[\]]+/g, '');
  const set = new Set<string>();
  if (clean.length <= 2) {
    if (clean) set.add(clean);
    return set;
  }
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

export function computeJaccardSimilarity(a: string, b: string): number {
  const sa = tokenizeShingles(a);
  const sb = tokenizeShingles(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  let inter = 0;
  for (const tok of sa) {
    if (sb.has(tok)) inter++;
  }
  const union = sa.size + sb.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Enforces the <60% Jaccard Echo-Chamber Rejection Gate & 4-Field Seat Contract.
 */
export function detectEchoChamber(outputs: FourFieldSeatOutput[]): {
  rejected: boolean;
  maxSimilarity: number;
  collidingPair: [string, string] | null;
  contractViolations: string[];
} {
  const contractViolations: string[] = [];
  for (const item of outputs) {
    if (!item.plainVerdict?.trim() || !item.lethalFlaw?.trim() || !item.flipThreshold?.trim() || !item.hardEvidence?.length) {
      contractViolations.push(`${item.seatId}: missing mandatory 4-field contract entry`);
    }
  }

  let maxSimilarity = 0;
  let collidingPair: [string, string] | null = null;
  for (let i = 0; i < outputs.length; i++) {
    for (let j = i + 1; j < outputs.length; j++) {
      const sim = computeJaccardSimilarity(
        `${outputs[i].plainVerdict} ${outputs[i].lethalFlaw}`,
        `${outputs[j].plainVerdict} ${outputs[j].lethalFlaw}`
      );
      if (sim > maxSimilarity) {
        maxSimilarity = sim;
        collidingPair = [outputs[i].seatId, outputs[j].seatId];
      }
    }
  }

  return {
    rejected: maxSimilarity >= 0.6 || contractViolations.length > 0,
    maxSimilarity: Number(maxSimilarity.toFixed(3)),
    collidingPair: maxSimilarity >= 0.6 ? collidingPair : null,
    contractViolations,
  };
}

/**
 * Tramstop-inspired Plain-Spoken De-Slop Output Linter ("强制说人话网关").
 */
export function enforcePlainSpoken(text: string): {
  cleanedText: string;
  rewriteCount: number;
} {
  let cleaned = text;
  let rewriteCount = 0;
  for (const [rx, replacement] of JARGON_REPLACEMENTS) {
    const matches = cleaned.match(rx);
    if (matches) {
      rewriteCount += matches.length;
      cleaned = cleaned.replace(rx, replacement);
    }
  }
  return { cleanedText: cleaned, rewriteCount };
}
