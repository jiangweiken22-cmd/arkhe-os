import { useState } from 'react';
import type { SeatId, SeatSpec, SeatUtterance } from '@arkhe/shared-contracts';
import type { ChallengeRecord } from './m18Types';
import { seatName } from './shellCopy';
import { RichText } from './RichText';

export interface ChallengePanelProps {
  utterance: SeatUtterance<SeatId>;
  seats?: readonly SeatSpec[];
  history: readonly ChallengeRecord[];
  busy: boolean;
  defaultOpen?: boolean;
  compact?: boolean;
  onSubmit(utterance: SeatUtterance<SeatId>, question: string, newEvidence: string): Promise<ChallengeRecord | null>;
}

/**
 * 「点名追问 / 和顾问当面辩一辩」反滑跪交锋框：
 * - 两行简洁输入：① 你想反驳或追问他什么？ ② 手头有新证据/新数据吗？（选填）
 * - 没有新事实证据时顾问绝不讨好改口，直观呈现「不滑跪」壁垒。
 */
export function ChallengePanel({
  utterance,
  seats,
  history,
  busy,
  defaultOpen = false,
  compact = false,
  onSubmit,
}: ChallengePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [question, setQuestion] = useState('');
  const [newEvidence, setNewEvidence] = useState('');

  const label = seatName(utterance.seat, seats);

  const handleSend = async () => {
    if (!question.trim() || busy) return;
    const res = await onSubmit(utterance, question, newEvidence);
    if (res) {
      setQuestion('');
      setNewEvidence('');
    }
  };

  return (
    <div className={`challenge-wrap${compact ? ' compact' : ''}`}>
      <div className="challenge-trigger-row">
        <button
          type="button"
          className="challenge-btn"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '收起追问' : '追问这位顾问'}
        </button>
        {history.length > 0 && !open && (
          <span className="meta num">已交锋 {history.length} 次</span>
        )}
      </div>

      {open && (
        <div className="challenge-box">
          <div className="challenge-head">
            <span>和 {label} 当面辩一辩</span>
            <span className="meta">没有新证据不会轻易改口</span>
          </div>
          <label className="challenge-field">
            <span>你想反驳或追问他什么？</span>
            <input
              type="text"
              className="rp-input"
              placeholder={`比如：${label}，我觉得这个风险没有你想得那么大…`}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && question.trim() && !busy) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
          </label>
          <label className="challenge-field">
            <span>手头有新证据/新数据吗？（选填——没有新证据他不会轻易改口）</span>
            <input
              type="text"
              className="rp-input"
              placeholder="比如：已签 3 份意向合同 / 昨天实测 20 人有 6 人付了定金"
              value={newEvidence}
              onChange={(e) => setNewEvidence(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && question.trim() && !busy) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
          </label>
          <div className="row">
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={!question.trim() || busy}
              onClick={() => void handleSend()}
            >
              {busy ? '顾问核验中…' : '提交追问'}
            </button>
            <button type="button" className="btn ghost rp-btn-sm" onClick={() => setOpen(false)}>
              取消
            </button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="challenge-log">
          {history.map((item) => (
            <div className="challenge-item" key={item.id}>
              <div className="challenge-q">
                <b>你的追问：</b>
                {item.question}
                {item.newEvidence && <div className="meta">补充新证据：{item.newEvidence}</div>}
              </div>
              <div className="challenge-a">
                <span className={`stance ${item.verdict === 'revised' ? 's-conditional' : 's-oppose'}`}>
                  {item.verdict === 'revised'
                    ? '有条件调整'
                    : item.blockedSycophancy || item.lockedToOriginal
                      ? '反滑跪锁拦截 · 维持原判断'
                      : '维持原判断'}
                </span>
                <span>
                  <RichText text={item.reply} />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
