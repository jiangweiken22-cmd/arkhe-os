import { useCallback, useEffect, useState } from 'react';
import type {
  AudiencePanelSummary,
  M34BotDispatchPreview,
  M34BotDispatchRecord,
  SeatSpec,
} from '@arkhe/shared-contracts';
import type { VerdictItem } from './thread';
import { derive48hAction } from './decisionMap';
import { formatCny } from './format';
import {
  dispatchM34ToOrcaBot,
  fetchM34Dispatches,
  fetchM34DispatchPreview,
} from './m34Client';

/**
 * 供 VerdictCard（由总队长合流时接线）与 ThreadView 共用的「结论卡一键派活」组件。
 * 严格遵循外发确认红线：
 * 1. 点按钮只展开确认单，绝不静默派出；
 * 2. 明确展示「要派什么」和「派给谁」，用户勾选确认后才真发；
 * 3. 任何派活失败都如实显示报错，绝不假装成功。
 */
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
    const stepText = action ? action.minimalTest : '先用最小成本找真实客户验证付费意愿';
    const stopText = verdict && verdict.stopLossCny > 0 ? formatCny(verdict.stopLossCny) : '开工前先定好上限';
    const ownerText = verdict?.owner || '待定';
    const shortIdea = (idea || '当前方案').replace(/\s+/g, ' ').trim().slice(0, 48);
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
  }, [verdict, audience, seats, idea]);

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
      setError('请先选定或填写要派给哪位本机助手');
      return;
    }
    if (!cleanTitle || !cleanBrief) {
      setError('请把任务标题和要做的事写完整再派出');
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
      // 严格如实报错，绝不假装派活成功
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
          把 48 小时验证小事派给本机助手
        </button>
        {history.length > 0 && (
          <span className="m34-dispatch-badge num">已确认派出 {history.length} 次</span>
        )}
      </div>

      {open && (
        <div className="m34-dispatch-card" role="region" aria-label="派活前确认单">
          <div className="m34-dispatch-head">
            <b>派活前确认（看清再发，不会悄悄派出）</b>
            <button type="button" className="rp-link-btn" onClick={() => setOpen(false)}>
              收起
            </button>
          </div>

          {loading ? (
            <div className="meta">正在读取本机可用的 Orca 助手列表…</div>
          ) : (
            <>
              <div className="m34-field">
                <label className="m34-label" htmlFor={`m34-bot-${sessionId}`}>
                  派给谁（本机 Orca 助手）
                </label>
                {preview && preview.availableBots.length > 0 ? (
                  <div className="m34-bot-chips" role="radiogroup" aria-label="选择本机助手">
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
                        {b.paused ? '（已暂停）' : ''}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="meta">
                    {preview && !preview.orcadReachable
                      ? '当前未连上本机 Orca 服务；如果现在点派出，系统会如实报错提示。'
                      : '未自动扫描到已建好的助手，你可以直接填写本机 Orca 助手名字。'}
                  </div>
                )}
                <input
                  id={`m34-bot-${sessionId}`}
                  type="text"
                  className="rp-input"
                  value={botName}
                  placeholder="填写本机 Orca 助手名字（例如：执行小助手）"
                  onChange={(e) => setBotName(e.target.value)}
                />
              </div>

              <div className="m34-field">
                <label className="m34-label" htmlFor={`m34-title-${sessionId}`}>
                  要派什么（任务标题）
                </label>
                <input
                  id={`m34-title-${sessionId}`}
                  type="text"
                  className="rp-input"
                  maxLength={160}
                  value={title}
                  placeholder="一句话写清这项 48 小时小验证"
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="m34-field">
                <label className="m34-label" htmlFor={`m34-brief-${sessionId}`}>
                  发给助手的具体内容与停手底线
                </label>
                <textarea
                  id={`m34-brief-${sessionId}`}
                  className="m34-textarea"
                  rows={5}
                  value={brief}
                  placeholder="写清 48 小时要验证什么、花钱上限和停手条件"
                  onChange={(e) => setBrief(e.target.value)}
                />
              </div>

              <label className="m34-confirm-check">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                <span>我已看清要派什么、派给谁，确认现在派给本机助手</span>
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
                  {sending ? '正在派给本机助手…' : '确认派给本机助手'}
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
                  先不派
                </button>
              </div>

              {history.length > 0 && (
                <div className="m34-dispatch-history">
                  <div className="meta">最近已确认派出的记录：</div>
                  {history.slice(0, 3).map((rec) => (
                    <div className="m34-history-row" key={rec.id}>
                      <b>派给：{rec.botName}</b>
                      <span>{rec.title}</span>
                      {rec.messageId && <span className="meta num">单号 {rec.messageId}</span>}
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
