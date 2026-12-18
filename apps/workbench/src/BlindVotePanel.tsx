/**
 * M3.3 开聊前 30 秒互不可见盲投面板（BlindVotePanel）。
 *
 * 合流挂载点与 Props 契约：
 * - 挂在讨论流顶部（开辩前 30 秒窗口）或右侧协作面板；
 * - 传入 sessionId、isHost、defaultQuestion 及可选 onRevealed 回调即可工作；
 * - 截止前绝不展示他人投票，仅展示服务端返回的已锁票人数；倒计时到 0 自动向服务端拉取揭晓结果。
 */
import { useCallback, useEffect, useState } from 'react';
import type { BlindVoteRoundView, BlindVoteStance } from '@arkhe/shared-contracts';
import { castBlindVote, getBlindVoteState, revealBlindVote, startBlindVote } from './collabApi';

export interface BlindVotePanelProps {
  sessionId: string;
  isHost?: boolean;
  defaultQuestion?: string;
  voterName?: string;
  /** 可选：收到 SSE blind_vote.update 时直接注入最新状态 */
  liveRound?: BlindVoteRoundView | null;
  /** 开票揭晓后通知宿主刷新脑图与意见列表 */
  onRevealed?(round: BlindVoteRoundView): void;
  /** 可选：一键把最大分歧点带入输入框发起讨论 */
  onDiscussDivergence?(prompt: string): void;
}

const VOTE_STANCE_LABELS: Record<BlindVoteStance, string> = {
  support: '支持做',
  conditional: '有条件再做',
  oppose: '先别做',
};

const VOTE_STANCES: readonly BlindVoteStance[] = ['support', 'conditional', 'oppose'];

export function BlindVotePanel({
  sessionId,
  isHost = true,
  defaultQuestion = '',
  voterName,
  liveRound = null,
  onRevealed,
  onDiscussDivergence,
}: BlindVotePanelProps) {
  const [round, setRound] = useState<BlindVoteRoundView | null>(liveRound);
  const [questionDraft, setQuestionDraft] = useState(defaultQuestion);
  const [anonymous, setAnonymous] = useState(true);
  const [stance, setStance] = useState<BlindVoteStance>('conditional');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (liveRound) setRound(liveRound);
  }, [liveRound]);

  const refresh = useCallback(async () => {
    try {
      const res = await getBlindVoteState(sessionId);
      setRound(res.active);
      if (res.active?.status === 'revealed') {
        onRevealed?.(res.active);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [sessionId, onRevealed]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 开票前每秒刷新倒计时，并在截止时间到达后立刻向服务端拉取统一揭晓结果
  useEffect(() => {
    if (!round || round.status !== 'open') return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (t >= round.endsAt) {
        clearInterval(timer);
        void refresh();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [round, refresh]);

  const handleStart = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await startBlindVote(sessionId, {
        question: questionDraft.trim() || defaultQuestion || '这件事你现在最真实的直觉判断是什么？',
        durationSec: 30,
        anonymous,
      });
      setRound(res.round);
      setReason('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCast = async () => {
    if (!round || !reason.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await castBlindVote(sessionId, round.id, {
        stance,
        reason: reason.trim(),
        ...(voterName ? { voterName } : {}),
      });
      setRound(res.round);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleReveal = async () => {
    if (!round || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await revealBlindVote(sessionId, round.id);
      setRound(res.round);
      onRevealed?.(res.round);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remainSec = round && round.status === 'open'
    ? Math.max(0, Math.ceil((round.endsAt - nowMs) / 1000))
    : 0;
  const pctLeft = round && round.status === 'open'
    ? Math.max(0, Math.min(100, (remainSec / Math.max(1, round.durationSec)) * 100))
    : 0;

  return (
    <section className="m33-panel m33-vote-panel" aria-label="30 秒互不可见盲投">
      <header className="m33-panel-head">
        <div>
          <h3 className="m33-panel-title">开聊前 30 秒底牌盲投</h3>
          <p className="m33-panel-sub">
            先各自把真实想法锁下来，截止前谁也看不到别人的选择，避免先说话的人带偏全场
          </p>
        </div>
        {round && (
          <span className={`m33-pill ${round.status === 'open' ? 'is-live' : 'is-done'} num`}>
            {round.status === 'open' ? `还剩 ${remainSec} 秒` : '已开票'}
          </span>
        )}
      </header>

      {error && <div className="rp-error">{error}</div>}

      {(!round || round.status === 'revealed') && isHost && (
        <div className="m33-card">
          <div className="m33-form-col">
            <input
              type="text"
              className="rp-input"
              maxLength={160}
              placeholder="输入本次要大家先匿名表态的一句话问题…"
              aria-label="盲投问题"
              value={questionDraft}
              onChange={(e) => setQuestionDraft(e.target.value)}
            />
            <div className="m33-row between">
              <label className="rp-check-row">
                <input
                  type="checkbox"
                  checked={anonymous}
                  onChange={(e) => setAnonymous(e.target.checked)}
                />
                <span>开票时隐去投票人名字</span>
              </label>
              <button
                type="button"
                className="btn primary rp-btn-sm"
                disabled={busy}
                onClick={() => void handleStart()}
              >
                {round ? '再发起一轮 30 秒盲投' : '发起 30 秒盲投'}
              </button>
            </div>
          </div>
        </div>
      )}

      {round && round.status === 'open' && (
        <div className="m33-card m33-vote-live">
          <div className="m33-vote-question">{round.question}</div>
          <div className="m33-progress-track" aria-hidden="true">
            <div className="m33-progress-fill" style={{ width: `${pctLeft}%` }} />
          </div>
          <div className="m33-row between">
            <span className="meta num">
              已有 {round.submittedCount} 人锁好底牌 · 截止前服务端严格互不可见
            </span>
            {isHost && (
              <button
                type="button"
                className="btn ghost rp-btn-sm"
                disabled={busy}
                onClick={() => void handleReveal()}
              >
                提前开票
              </button>
            )}
          </div>

          <div className="m33-stance-row" role="radiogroup" aria-label="你的真实立场">
            {VOTE_STANCES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={stance === s}
                className={`capsule-btn${stance === s ? ' on' : ''}`}
                onClick={() => setStance(s)}
              >
                {VOTE_STANCE_LABELS[s]}
              </button>
            ))}
          </div>

          <div className="m33-row">
            <input
              type="text"
              className="rp-input"
              maxLength={200}
              placeholder="一句话写下你最看重或最担心的理由…"
              aria-label="你的投票理由"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={!reason.trim() || busy}
              onClick={() => void handleCast()}
            >
              {round.myBallot ? '更新我的底牌' : '锁住我的底牌'}
            </button>
          </div>

          {round.myBallot && (
            <div className="meta">
              你已锁好：{VOTE_STANCE_LABELS[round.myBallot.stance]} — “{round.myBallot.reason}”（仅你自己可见，倒计时结束统一揭晓）
            </div>
          )}
        </div>
      )}

      {round && round.status === 'revealed' && round.summary && (
        <div className="m33-card m33-vote-result">
          <div className="m33-vote-question">{round.question}</div>
          <div className="m33-vote-headline num">{round.summary.headline}</div>
          {round.summary.divergences.length > 0 && (
            <div className="m33-divergence-box">
              {round.summary.divergences.map((d, i) => (
                <div key={i}>{d}</div>
              ))}
              {onDiscussDivergence && (
                <button
                  type="button"
                  className="rp-link-btn"
                  onClick={() => onDiscussDivergence(`@所有人 刚开票出现分歧：${round.summary!.divergences[0]}，请大家和顾问一起拆解这个分歧点`)}
                >
                  把这条分歧直接 @所有人 讨论 →
                </button>
              )}
            </div>
          )}
          <div className="m33-list">
            {(round.ballots ?? []).map((b, idx) => (
              <div className="m33-ballot-row" key={`${b.voterId}:${idx}`}>
                <span className={`stance s-${b.stance}`}>{VOTE_STANCE_LABELS[b.stance]}</span>
                <span className="m33-ballot-body">
                  <b>{b.voterName}</b>：{b.reason}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
