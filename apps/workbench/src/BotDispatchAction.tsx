import { useCallback, useEffect, useState } from 'react';
import type {
  AudiencePanelSummary,
  M34BotDispatchPreview,
  M34BotDispatchRecord,
  SeatSpec,
} from '@arkhe/shared-contracts';
import type { VerdictItem } from './thread';
import { derive48hAction } from './decisionMap';
import { formatMoney } from './format';
import { useAppPrefs } from './i18n';
import {
  dispatchM34ToOrcaBot,
  fetchM34Dispatches,
  fetchM34DispatchPreview,
} from './m34Client';

export interface BotDispatchActionProps {
  sessionId: string;
  verdict?: VerdictItem | null;
  audience?: AudiencePanelSummary | null;
  seats?: readonly SeatSpec[];
  idea?: string;
  compact?: boolean;
  onDispatched?(record: M34BotDispatchRecord): void;
}

export function BotDispatchAction({
  sessionId,
  verdict = null,
  audience = null,
  seats,
  idea = '',
  compact = false,
  onDispatched,
}: BotDispatchActionProps) {
  const { locale, isEn, currency, t } = useAppPrefs();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<M34BotDispatchPreview | null>(null);
  const [botName, setBotName] = useState('');
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<M34BotDispatchRecord[]>([]);

  const buildFallbackDraft = useCallback(() => {
    const action = verdict ? derive48hAction(verdict, audience, seats) : null;
    const stepText =
      action?.minimalTest ||
      (isEn
        ? 'Run a minimal low-cost test with real buyers to verify willingness to pay'
        : '先用最小成本找真实客户验证付费意愿');
    const stopText =
      verdict && verdict.stopLossCny > 0
        ? formatMoney(verdict.stopLossCny, currency, locale)
        : isEn
          ? 'Set a hard cap before starting'
          : '开工前先定好上限';
    const ownerText = verdict?.owner || (isEn ? 'TBD' : '待定');
    const shortIdea = (idea || (isEn ? 'Current plan' : '当前方案')).replace(/\s+/g, ' ').trim().slice(0, 48);
    if (isEn) {
      return {
        title: `48h Test: ${shortIdea}`,
        brief: [
          `Topic: ${idea || shortIdea}`,
          `First 48h step: ${stepText}`,
          ...(action?.passSignal ? [`Pass signal: ${action.passSignal}`] : []),
          `Owner: ${ownerText}`,
          `Stop-loss limit: ${stopText}`,
          'Safety reminder: check back with me before sending external messages, spending money, or making irreversible changes.',
        ].join('\n'),
      };
    }
    return {
      title: `48 小时验证：${shortIdea}`,
      brief: [
        `议题：${idea || shortIdea}`,
        `48 小时第一步：${stepText}`,
        ...(action?.passSignal ? [`过关信号：${action.passSignal}`] : []),
        `负责人：${ownerText}`,
        `停手底线：${stopText}`,
        '安全提醒：涉及对外发消息、花钱下单或不可逆改动前，先回来让我确认。',
      ].join('\n'),
    };
  }, [verdict, audience, seats, idea, isEn, currency, locale]);

  const loadPreview = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const [pv, list] = await Promise.all([
        fetchM34DispatchPreview(sessionId),
        fetchM34Dispatches(sessionId).catch(() => [] as M34BotDispatchRecord[]),
      ]);
      setPreview(pv);
      setHistory(list);
      const localDraft = buildFallbackDraft();
      setBotName((prev) => prev || pv.recommendedBot || pv.availableBots[0]?.name || '');
      setTitle(pv.title || localDraft.title);
      setBrief(pv.brief || localDraft.brief);
    } catch (e) {
      const localDraft = buildFallbackDraft();
      setTitle((prev) => prev || localDraft.title);
      setBrief((prev) => prev || localDraft.brief);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [sessionId, buildFallbackDraft]);

  useEffect(() => {
    setOpen(false);
    setChecked(false);
    setError(null);
    setPreview(null);
    setHistory([]);
  }, [sessionId]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    setChecked(false);
    setError(null);
    if (next) void loadPreview();
  };

  const handleConfirmSend = async () => {
    if (sending || !checked) return;
    const target = botName.trim();
    const cleanTitle = title.trim();
    const cleanBrief = brief.trim();
    if (!target) {
      setError(t('请先选定或填写要派给哪位本机助手', 'Please pick or type which local helper to assign'));
      return;
    }
    if (!cleanTitle || !cleanBrief) {
      setError(t('请把任务标题和要做的事写完整再派出', 'Please fill in both the task title and instructions'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      const record = await dispatchM34ToOrcaBot(sessionId, {
        botName: target,
        title: cleanTitle,
        brief: cleanBrief,
        confirmed: true,
        chatMode: 'new',
      });
      setHistory((prev) => [record, ...prev]);
      setChecked(false);
      onDispatched?.(record);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={`m34-dispatch${compact ? ' compact' : ''}`} data-m34-dispatch="true">
      <div className="m34-dispatch-trigger">
        <button
          type="button"
          className={`btn ${open ? 'primary' : 'ghost'}`}
          aria-expanded={open}
          onClick={handleToggle}
        >
          {t('把 48 小时验证小事派给本机助手', 'Assign 48h test to local helper')}
        </button>
        {history.length > 0 && (
          <span className="m34-dispatch-badge num">
            {t(`已确认派出 ${history.length} 次`, `Sent ${history.length}×`)}
          </span>
        )}
      </div>

      {open && (
        <div className="m34-dispatch-card" role="region" aria-label={t('派活前确认单', 'Confirm before assigning')}>
          <div className="m34-dispatch-head">
            <b>{t('派活前确认（看清再发，不会悄悄派出）', 'Review before sending (never sent silently)')}</b>
            <button type="button" className="rp-link-btn" onClick={() => setOpen(false)}>
              {t('收起', 'Hide')}
            </button>
          </div>

          {loading ? (
            <div className="meta">{t('正在读取本机可用的助手列表…', 'Checking available local helpers…')}</div>
          ) : (
            <>
              <div className="m34-field">
                <label className="m34-label" htmlFor={`m34-bot-${sessionId}`}>
                  {t('派给谁（本机助手）', 'Assign to (local helper)')}
                </label>
                {preview && preview.availableBots.length > 0 ? (
                  <div className="m34-bot-chips" role="radiogroup" aria-label={t('选择本机助手', 'Choose local helper')}>
                    {preview.availableBots.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        role="radio"
                        aria-checked={botName === b.name}
                        className={`capsule-btn${botName === b.name ? ' on' : ''}`}
                        onClick={() => setBotName(b.name)}
                      >
                        {b.name}
                        {b.paused ? t('（已暂停）', ' (paused)') : ''}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="meta">
                    {preview && !preview.orcadReachable
                      ? t(
                          '当前未连上本机助手服务；如果现在点派出，系统会如实报错提示。',
                          'Local helper service is not connected right now — clicking send will report the error honestly.',
                        )
                      : t(
                          '未自动扫描到已建好的助手，你可以直接填写本机助手名字。',
                          'No saved helpers found automatically — type a local helper name below.',
                        )}
                  </div>
                )}
                <input
                  id={`m34-bot-${sessionId}`}
                  type="text"
                  className="rp-input"
                  value={botName}
                  placeholder={t('填写本机助手名字（例如：执行小助手）', 'Local helper name (e.g. Ops Helper)')}
                  onChange={(e) => setBotName(e.target.value)}
                />
              </div>

              <div className="m34-field">
                <label className="m34-label" htmlFor={`m34-title-${sessionId}`}>
                  {t('要派什么（任务标题）', 'What to do (title)')}
                </label>
                <input
                  id={`m34-title-${sessionId}`}
                  type="text"
                  className="rp-input"
                  maxLength={160}
                  value={title}
                  placeholder={t('一句话写清这项 48 小时小验证', 'One-line title for this 48h test')}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="m34-field">
                <label className="m34-label" htmlFor={`m34-brief-${sessionId}`}>
                  {t('发给助手的具体内容与停手底线', 'Task brief & stop-loss guardrails')}
                </label>
                <textarea
                  id={`m34-brief-${sessionId}`}
                  className="m34-textarea"
                  rows={5}
                  value={brief}
                  placeholder={t('写清 48 小时要验证什么、花钱上限和停手条件', 'Specify the 48h test, spend cap, and stop rule')}
                  onChange={(e) => setBrief(e.target.value)}
                />
              </div>

              <label className="m34-confirm-check">
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                <span>
                  {t(
                    '我已看清要派什么、派给谁，确认现在派给本机助手',
                    'I reviewed the task and recipient — confirm sending now',
                  )}
                </span>
              </label>

              {error && (
                <div className="m34-error-box" role="alert">
                  {error}
                </div>
              )}

              <div className="m34-dispatch-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={!checked || sending || !botName.trim()}
                  onClick={() => void handleConfirmSend()}
                >
                  {sending ? t('正在派给本机助手…', 'Sending…') : t('确认派给本机助手', 'Confirm & send')}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={sending}
                  onClick={() => {
                    setOpen(false);
                    setChecked(false);
                  }}
                >
                  {t('先不派', 'Not now')}
                </button>
              </div>

              {history.length > 0 && (
                <div className="m34-dispatch-history">
                  <div className="meta">{t('最近已确认派出的记录：', 'Recent confirmed dispatches:')}</div>
                  {history.slice(0, 3).map((rec) => (
                    <div className="m34-history-row" key={rec.id}>
                      <b>{t(`派给：${rec.botName}`, `To: ${rec.botName}`)}</b>
                      <span>{rec.title}</span>
                      {rec.messageId && (
                        <span className="meta num">{t(`单号 ${rec.messageId}`, `ID ${rec.messageId}`)}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
