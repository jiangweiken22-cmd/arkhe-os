/**
 * M3.3/M3.5 底牌盲投面板（支持 30 秒倒计时 & 跨时区异步手动开票两种模式 + 完整中英双语）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { BlindVoteRoundView, BlindVoteStance } from '@arkhe/shared-contracts';
import { castBlindVote, getBlindVoteState, revealBlindVote, startBlindVote } from './collabApi';
import { useAppPrefs } from './i18n';

export interface BlindVotePanelProps {
  sessionId: string;
  isHost?: boolean;
  defaultQuestion?: string;
  voterName?: string;
  /** 收到 SSE blind_vote.update 时直接注入最新状态 */
  liveRound?: BlindVoteRoundView | null;
  /** 开票揭晓后通知宿主刷新脑图与意见列表 */
  onRevealed?(round: BlindVoteRoundView): void;
  /** 同步最新盲投状态回宿主（用于顶部横幅即时更新） */
  onRoundChange?(round: BlindVoteRoundView | null): void;
  /** 一键把最大分歧点带入输入框发起讨论 */
  onDiscussDivergence?(prompt: string): void;
}

const VOTE_STANCES: readonly BlindVoteStance[] = ['support', 'conditional', 'oppose'];

export function isAsyncManualVote(round: BlindVoteRoundView | null): boolean {
  return Boolean(round && (round.asyncMode === true || round.durationSec === 0 || round.endsAt === 0));
}

export function BlindVotePanel({
  sessionId,
  isHost = true,
  defaultQuestion = '',
  voterName,
  liveRound = null,
  onRevealed,
  onRoundChange,
  onDiscussDivergence,
}: BlindVotePanelProps) {
  const { isEn, t } = useAppPrefs();
  const [round, setRound] = useState<BlindVoteRoundView | null>(liveRound);
  const [questionDraft, setQuestionDraft] = useState(defaultQuestion);
  const [voteMode, setVoteMode] = useState<'countdown_30s' | 'async_manual'>('countdown_30s');
  const [anonymous, setAnonymous] = useState(true);
  const [stance, setStance] = useState<BlindVoteStance>('conditional');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const stanceLabels: Record<BlindVoteStance, string> = {
    support: t('支持做', 'Go for it'),
    conditional: t('有条件再做', 'Only if...'),
    oppose: t('先别做', 'Hold off'),
  };

  useEffect(() => {
    if (liveRound) setRound(liveRound);
  }, [liveRound]);

  const updateRound = useCallback(
    (next: BlindVoteRoundView | null) => {
      setRound(next);
      onRoundChange?.(next);
    },
    [onRoundChange],
  );

  const refresh = useCallback(async () => {
    try {
      const res = await getBlindVoteState(sessionId);
      updateRound(res.active);
      if (res.active?.status === 'revealed') {
        onRevealed?.(res.active);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [sessionId, onRevealed, updateRound]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!round || round.status !== 'open' || isAsyncManualVote(round)) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= round.endsAt) {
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
        question:
          questionDraft.trim()
          || defaultQuestion
          || t('这件事你现在最真实的直觉判断是什么？', 'What is your honest gut call on this right now?'),
        durationSeconds: voteMode === 'async_manual' ? 0 : 30,
        durationSec: voteMode === 'async_manual' ? 0 : 30,
        anonymous,
        mode: voteMode,
        manualReveal: voteMode === 'async_manual',
      });
      updateRound(res.round);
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
      updateRound(res.round);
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
      updateRound(res.round);
      onRevealed?.(res.round);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const asyncMode = isAsyncManualVote(round);
  const remainSec = round && round.status === 'open' && !asyncMode
    ? Math.max(0, Math.ceil((round.endsAt - nowMs) / 1000))
    : 0;
  const pctLeft = round && round.status === 'open' && !asyncMode
    ? Math.max(0, Math.min(100, (remainSec / Math.max(1, round.durationSec)) * 100))
    : 100;

  return (
    <section className="m33-panel m33-vote-panel" aria-label={t('互不可见盲投', 'Blind Team Vote')}>
      <header className="m33-panel-head">
        <div>
          <h3 className="m33-panel-title">{t('开聊前底牌盲投', 'Blind Vote Before Talking')}</h3>
          <p className="m33-panel-sub">
            {t(
              '先各自把真实想法锁下来，开票前谁也看不到别人的选择，避免先说话的人带偏全场',
              'Lock in honest views privately first — nobody sees anyone else until reveal, so the loudest voice cannot steer the room',
            )}
          </p>
        </div>
        {round && (
          <span className={`m33-pill ${round.status === 'open' ? 'is-live' : 'is-done'} num`}>
            {round.status === 'open'
              ? asyncMode
                ? t('异步收集 · 手动开票', 'Async · Manual reveal')
                : (isEn ? `${remainSec}s left` : `还剩 ${remainSec} 秒`)
              : t('已开票', 'Revealed')}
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
              placeholder={t('输入本次要大家先匿名表态的一句话问题…', 'One short question for everyone to vote on privately...')}
              aria-label={t('盲投问题', 'Vote question')}
              value={questionDraft}
              onChange={(e) => setQuestionDraft(e.target.value)}
            />
            <div className="m33-stance-row" role="radiogroup" aria-label={t('盲投节奏模式', 'Vote timing mode')}>
              <button
                type="button"
                role="radio"
                aria-checked={voteMode === 'countdown_30s'}
                className={`capsule-btn${voteMode === 'countdown_30s' ? ' on' : ''}`}
                onClick={() => setVoteMode('countdown_30s')}
              >
                {t('30 秒现场倒计时', '30s live countdown')}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={voteMode === 'async_manual'}
                className={`capsule-btn${voteMode === 'async_manual' ? ' on' : ''}`}
                onClick={() => setVoteMode('async_manual')}
              >
                {t('跨时区异步（房主手动开票）', 'Cross-timezone async (manual reveal)')}
              </button>
            </div>
            <div className="m33-row between">
              <label className="rp-check-row">
                <input
                  type="checkbox"
                  checked={anonymous}
                  onChange={(e) => setAnonymous(e.target.checked)}
                />
                <span>{t('开票时隐去投票人名字', 'Hide voter names on reveal')}</span>
              </label>
              <button
                type="button"
                className="btn primary rp-btn-sm"
                disabled={busy}
                onClick={() => void handleStart()}
              >
                {round
                  ? (voteMode === 'async_manual' ? t('再发起一轮异步盲投', 'Start new async vote') : t('再发起一轮 30 秒盲投', 'Start new 30s vote'))
                  : (voteMode === 'async_manual' ? t('发起异步盲投', 'Start async vote') : t('发起 30 秒盲投', 'Start 30s vote'))}
              </button>
            </div>
          </div>
        </div>
      )}

      {round && round.status === 'open' && (
        <div className="m33-card m33-vote-live">
          <div className="m33-vote-question">{round.question}</div>
          {!asyncMode && (
            <div className="m33-progress-track" aria-hidden="true">
              <div className="m33-progress-fill" style={{ width: `${pctLeft}%` }} />
            </div>
          )}
          <div className="m33-row between">
            <span className="meta num">
              {isEn
                ? `${round.submittedCount} locked in · Hidden until reveal`
                : `已有 ${round.submittedCount} 人锁好底牌 · 开票前严格互不可见`}
            </span>
            {isHost && (
              <button
                type="button"
                className="btn ghost rp-btn-sm"
                disabled={busy}
                onClick={() => void handleReveal()}
              >
                {asyncMode ? t('立即手动开票', 'Reveal votes now') : t('提前开票', 'Reveal early')}
              </button>
            )}
          </div>

          <div className="m33-stance-row" role="radiogroup" aria-label={t('你的真实立场', 'Your honest call')}>
            {VOTE_STANCES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={stance === s}
                className={`capsule-btn${stance === s ? ' on' : ''}`}
                onClick={() => setStance(s)}
              >
                {stanceLabels[s]}
              </button>
            ))}
          </div>

          <div className="m33-row">
            <input
              type="text"
              className="rp-input"
              maxLength={200}
              placeholder={t('一句话写下你最看重或最担心的理由…', 'One line on what matters most or worries you most...')}
              aria-label={t('你的投票理由', 'Your reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={!reason.trim() || busy}
              onClick={() => void handleCast()}
            >
              {round.myBallot ? t('更新我的底牌', 'Update my vote') : t('锁住我的底牌', 'Lock my vote')}
            </button>
          </div>

          {round.myBallot && (
            <div className="meta">
              {isEn
                ? `Locked in: ${stanceLabels[round.myBallot.stance]} — "${round.myBallot.reason}" (private until reveal)`
                : `你已锁好：${stanceLabels[round.myBallot.stance]} — “${round.myBallot.reason}”（仅你自己可见，开票时统一揭晓）`}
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
                  onClick={() =>
                    onDiscussDivergence(
                      isEn
                        ? `@Everyone Our blind vote split here: ${round.summary!.divergences[0]} — let's unpack this together`
                        : `@所有人 刚开票出现分歧：${round.summary!.divergences[0]}，请大家和顾问一起拆解这个分歧点`,
                    )
                  }
                >
                  {t('把这条分歧直接 @所有人 讨论 →', 'Discuss this split with @Everyone →')}
                </button>
              )}
            </div>
          )}
          <div className="m33-list">
            {(round.ballots ?? []).map((b, idx) => (
              <div className="m33-ballot-row" key={`${b.voterId}:${idx}`}>
                <span className={`stance s-${b.stance}`}>{stanceLabels[b.stance]}</span>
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
