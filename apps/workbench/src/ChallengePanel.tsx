import { useState } from 'react';
import type { SeatId, SeatSpec, SeatUtterance } from '@arkhe/shared-contracts';
import type { ChallengeRecord } from './m18Types';
import { seatName } from './shellCopy';
import { RichText } from './RichText';
import { useAppPrefs } from './i18n';

export interface ChallengePanelProps {
  utterance: SeatUtterance<SeatId>;
  seats?: readonly SeatSpec[];
  history: readonly ChallengeRecord[];
  busy: boolean;
  defaultOpen?: boolean;
  compact?: boolean;
  onSubmit(utterance: SeatUtterance<SeatId>, question: string, newEvidence: string): Promise<ChallengeRecord | null>;
}

export function ChallengePanel({
  utterance,
  seats,
  history,
  busy,
  defaultOpen = false,
  compact = false,
  onSubmit,
}: ChallengePanelProps) {
  const { locale, t } = useAppPrefs();
  const [open, setOpen] = useState(defaultOpen);
  const [question, setQuestion] = useState('');
  const [newEvidence, setNewEvidence] = useState('');

  const label = seatName(utterance.seat, seats, locale);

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
          {open ? t('收起追问', 'Hide follow-up') : t('追问这位顾问', 'Push back')}
        </button>
        {history.length > 0 && !open && (
          <span className="meta num">{t(`已交锋 ${history.length} 次`, `${history.length} exchanges`)}</span>
        )}
      </div>

      {open && (
        <div className="challenge-box">
          <div className="challenge-head">
            <span>{t(`和 ${label} 当面辩一辩`, `Push back on ${label}`)}</span>
            <span className="meta">{t('没有新证据不会轻易改口', 'Needs new facts to change stance')}</span>
          </div>
          <label className="challenge-field">
            <span>{t('你想反驳或追问他什么？', 'What do you want to challenge or ask?')}</span>
            <input
              type="text"
              className="rp-input"
              placeholder={t(
                `比如：${label}，我觉得这个风险没有你想得那么大…`,
                `e.g. ${label}, I think this risk is smaller than you expect…`,
              )}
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
            <span>
              {t(
                '手头有新证据/新数据吗？（选填——没有新证据他不会轻易改口）',
                'Any new facts or numbers? (Optional — required to flip stance)',
              )}
            </span>
            <input
              type="text"
              className="rp-input"
              placeholder={t(
                '比如：已签 3 份意向合同 / 昨天实测 20 人有 6 人付了定金',
                'e.g. Signed 3 letters of intent / 6 of 20 paid a deposit yesterday',
              )}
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
              {busy ? t('顾问核验中…', 'Checking…') : t('提交追问', 'Send')}
            </button>
            <button type="button" className="btn ghost rp-btn-sm" onClick={() => setOpen(false)}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="challenge-log">
          {history.map((item) => (
            <div className="challenge-item" key={item.id}>
              <div className="challenge-q">
                <b>{t('你的追问：', 'You asked: ')}</b>
                {item.question}
                {item.newEvidence && (
                  <div className="meta">
                    {t('补充新证据：', 'New facts: ')}
                    {item.newEvidence}
                  </div>
                )}
              </div>
              <div className="challenge-a">
                <span className={`stance ${item.verdict === 'revised' ? 's-conditional' : 's-oppose'}`}>
                  {item.verdict === 'revised'
                    ? t('有条件调整', 'Revised with condition')
                    : item.blockedSycophancy || item.lockedToOriginal
                      ? t('无新证据 · 维持原判断', 'No new evidence · Stance held')
                      : t('维持原判断', 'Stance held')}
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
