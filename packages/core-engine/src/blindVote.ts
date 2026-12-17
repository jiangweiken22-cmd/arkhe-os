// M3.3 30 秒匿名底牌盲投纯逻辑：开票前严格防偷看、到点自动揭晓、人机分歧与真人内部分歧汇总。
import type {
  BlindVoteBallot,
  BlindVoteRoundView,
  BlindVoteStance,
  BlindVoteSummary,
  HumanOpinion,
  SeatId,
  SeatUtterance,
} from '@arkhe/shared-contracts';

export const DEFAULT_BLIND_VOTE_DURATION_SEC = 30;
export const MIN_BLIND_VOTE_DURATION_SEC = 10;
export const MAX_BLIND_VOTE_DURATION_SEC = 300;

export interface StoredBlindVoteRound {
  id: string;
  sessionId: string;
  question: string;
  durationSec: number;
  anonymous: boolean;
  status: 'open' | 'revealed';
  startedAt: number;
  endsAt: number;
  revealedAt: number | null;
  createdBy: string;
}

const STANCE_ZH: Record<BlindVoteStance, string> = {
  support: '支持',
  conditional: '有条件推进',
  oppose: '反对',
};

function computeAiMajorityStance(
  aiUtterances?: readonly SeatUtterance<SeatId>[],
): BlindVoteStance | null {
  if (!aiUtterances || aiUtterances.length === 0) return null;
  const passed = aiUtterances.filter((u) => u.gate.passed && u.seat !== 'steward');
  if (passed.length === 0) return null;
  // 取每个席位最新有效发言
  const latestBySeat = new Map<string, SeatUtterance<SeatId>>();
  for (const u of passed) latestBySeat.set(u.seat, u);
  const counts: Record<BlindVoteStance, number> = { support: 0, conditional: 0, oppose: 0 };
  for (const u of latestBySeat.values()) {
    if (u.veto) counts.oppose += 2;
    else counts[u.stance]++;
  }
  const ranked = (Object.entries(counts) as Array<[BlindVoteStance, number]>).sort((a, b) => b[1] - a[1]);
  return ranked[0][1] > 0 ? ranked[0][0] : null;
}

export function summarizeBlindVoteRound(
  ballots: readonly BlindVoteBallot[],
  aiUtterances?: readonly SeatUtterance<SeatId>[],
): BlindVoteSummary {
  const tally = { support: 0, conditional: 0, oppose: 0, total: ballots.length };
  for (const b of ballots) {
    tally[b.stance]++;
  }

  let consensus: BlindVoteSummary['consensus'] = 'empty';
  let humanMajority: BlindVoteStance | null = null;
  if (tally.total > 0) {
    if (tally.support === tally.total) {
      consensus = 'unanimous_support';
      humanMajority = 'support';
    } else if (tally.oppose === tally.total) {
      consensus = 'unanimous_oppose';
      humanMajority = 'oppose';
    } else if (tally.support > tally.oppose && tally.support >= tally.conditional) {
      consensus = 'majority_support';
      humanMajority = 'support';
    } else if (tally.oppose > tally.support && tally.oppose >= tally.conditional) {
      consensus = 'majority_oppose';
      humanMajority = 'oppose';
    } else {
      consensus = 'split';
      humanMajority = 'conditional';
    }
  }

  const humanSplit = tally.support > 0 && tally.oppose > 0;
  const aiMajorityStance = computeAiMajorityStance(aiUtterances);
  const humanAiDivergent = Boolean(
    humanMajority
    && aiMajorityStance
    && ((humanMajority === 'support' && aiMajorityStance === 'oppose')
      || (humanMajority === 'oppose' && aiMajorityStance === 'support')),
  );

  const divergences: string[] = [];
  if (humanSplit) {
    const sup = ballots.filter((b) => b.stance === 'support').map((b) => b.voterName);
    const opp = ballots.filter((b) => b.stance === 'oppose').map((b) => b.voterName);
    divergences.push(`真人团队内部出现正面分歧：${tally.support} 人支持（${sup.join('、')}）vs ${tally.oppose} 人反对（${opp.join('、')}）`);
  }
  if (humanAiDivergent && humanMajority && aiMajorityStance) {
    divergences.push(`真人多数倾向「${STANCE_ZH[humanMajority]}」，而顾问团多数倾向「${STANCE_ZH[aiMajorityStance]}」，建议立刻针对分歧点追问`);
  }

  const headline =
    tally.total === 0
      ? '本轮无人锁票'
      : `共 ${tally.total} 人亮牌：支持 ${tally.support} · 有条件 ${tally.conditional} · 反对 ${tally.oppose}`;

  return {
    tally,
    consensus,
    humanSplit,
    humanAiDivergent,
    aiMajorityStance,
    headline,
    divergences,
  };
}

/**
 * 构造面向指定查看者的盲投视图：
 * - 严格防偷看：在 status === 'open' 且未到 endsAt 前，绝不暴露他人 stance / reason；仅返回提交人数与查看者自己的底牌。
 * - 开票后（或到点后）：公开所有选票与分歧统计；若开启 anonymous 且未实名，仍保留各自提交时展示的代称。
 */
export function buildBlindVoteView(
  round: StoredBlindVoteRound,
  ballots: readonly BlindVoteBallot[],
  viewerId: string | null,
  now: number,
  aiUtterances?: readonly SeatUtterance<SeatId>[],
): BlindVoteRoundView {
  const isRevealed = round.status === 'revealed' || now >= round.endsAt;
  const myBallot = viewerId ? (ballots.find((b) => b.voterId === viewerId) ?? null) : null;

  const base: BlindVoteRoundView = {
    id: round.id,
    sessionId: round.sessionId,
    question: round.question,
    durationSec: round.durationSec,
    anonymous: round.anonymous,
    status: isRevealed ? 'revealed' : 'open',
    startedAt: round.startedAt,
    endsAt: round.endsAt,
    revealedAt: isRevealed ? (round.revealedAt ?? Math.min(now, round.endsAt)) : null,
    createdBy: round.createdBy,
    submittedCount: ballots.length,
    submittedVoterIds: ballots.map((b) => b.voterId),
    myBallot,
  };

  if (!isRevealed) {
    return base;
  }

  const visibleBallots: BlindVoteBallot[] = round.anonymous
    ? ballots.map((b, idx) => ({
        ...b,
        voterName: b.voterId === viewerId ? `${b.voterName}（我）` : `匿名底牌 #${idx + 1}`,
      }))
    : [...ballots];

  return {
    ...base,
    ballots: visibleBallots,
    summary: summarizeBlindVoteRound(visibleBallots, aiUtterances),
  };
}

/** 将已揭晓的盲投选票转换为决策脑图可消费的 HumanOpinion 条目 */
export function blindVoteBallotsToHumanOpinions(
  round: Pick<StoredBlindVoteRound, 'id' | 'anonymous'>,
  ballots: readonly BlindVoteBallot[],
): HumanOpinion[] {
  return ballots.map((b, idx) => ({
    id: `bv:${round.id}:${b.voterId}`,
    authorName: round.anonymous ? `匿名底牌 #${idx + 1}` : b.voterName,
    ...(b.roleTitle ? { roleTitle: b.roleTitle } : {}),
    stance: b.stance,
    claim: b.reason,
    dimension: 'overall',
    createdAt: b.submittedAt,
  }));
}
