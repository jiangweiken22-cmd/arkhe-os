import { useState } from 'react';
import type { AudienceDraft, AudienceMode, PersonaSample, SeatSpec } from '@arkhe/shared-contracts';
import type { StopLossItem, Thread } from './thread';
import { copy } from './shellCopy';
import { formatCny } from './format';
import { AudienceChip } from './AudienceChip';
import { ProcessCard } from './ProcessCard';
import { VerdictCard } from './VerdictCard';
import { RichText } from './RichText';
import { extractStopLoss } from './stopLoss';
import { plainBlockerReason, plainSuspendReason } from './plainCopy';

/**
 * 对话流：把 ThreadItem 一条条渲染出来。
 * 文件名不能叫 Thread.tsx：和 thread.ts（Neon 的纯函数模块）在大小写不敏感的文件系统上会撞名。
 */
export interface ThreadViewProps {
  thread: Thread;
  seats?: readonly SeatSpec[];
  answersCount?: number;
  audienceDraft?: AudienceDraft | null;
  savingAudience?: boolean;
  onConfigureAudience?(body: {
    mode: AudienceMode;
    draft?: Partial<AudienceDraft>;
    importedSamples?: Array<Partial<PersonaSample>>;
  }): Promise<boolean>;
  onStartRun?(): void;
  /** 责任人被拒时总管的那句解释（服务端 owner 红线原文）；兼容旧调用方，优先取 OwnerAskItem.reason */
  ownerRetryReason: string | null;
  /** 快照里的清晰度（0–1）；兼容旧调用方，优先取 ReadyItem.clarity */
  clarity: number | null;
  elapsedMs: number;
  selectedUtteranceId: string | null;
  resuming: boolean;
  exporting: boolean;
  onConfirmStopLoss(amount: number): void;
  onQuickOwner(): void;
  onRestart(): void;
  onResume(): void;
  onOpenSeat(utteranceId: string): void;
  onOpenAudit(): void;
  onRerun(): void;
  onExport(): void;
}

export function ThreadView({
  thread,
  seats,
  answersCount = 0,
  audienceDraft = null,
  savingAudience = false,
  onConfigureAudience,
  onStartRun,
  ownerRetryReason,
  clarity,
  elapsedMs,
  selectedUtteranceId,
  resuming,
  exporting,
  onConfirmStopLoss,
  onQuickOwner,
  onRestart,
  onResume,
  onOpenSeat,
  onOpenAudit,
  onRerun,
  onExport,
}: ThreadViewProps) {
  const items = thread.items;
  // 责任人已经答过之后，“我自己”快捷按钮不再留着（mock.html：回答之后只剩那句追问）
  const ownerAnswered = items.some((it) => it.kind === 'user' && it.role === 'owner');
  const hasProcess = items.some((it) => it.kind === 'process');
  const isBlocked = items.some((it) => it.kind === 'blocked');
  const showAudienceChip = answersCount >= 1 && !hasProcess && !isBlocked && Boolean(onConfigureAudience);
  const metaLine = (...parts: Array<string | null>) => parts.filter(Boolean).join(' · ');
  return (
    <>
      {items.map((item, i) => {
        switch (item.kind) {
          case 'user':
            return (
              <div className="msg user" key={item.id}>
                <div className="bubble">{item.text}</div>
              </div>
            );
          case 'grill_q': {
            const meta = [
              copy.thread.steward,
              copy.thread.question(item.index, item.total),
              item.clarity !== null ? copy.thread.clarity(Math.round(item.clarity * 100)) : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <div className="msg bot" key={item.id}>
                <div className="meta">{meta}</div>
                <p>
                  <RichText text={item.text} />
                </p>
              </div>
            );
          }
          case 'stop_loss': {
            const next = items[i + 1];
            const withOwnerAsk = item.status === 'confirmed' && next?.kind === 'owner_ask' && !next.retry;
            return (
              <div className="msg bot" key={item.id}>
                <div className="meta">{copy.thread.steward}</div>
                {item.status === 'ask' ? (
                  <p>{copy.thread.stopLossAsk}</p>
                ) : (
                  <ConfirmChip item={item} onConfirm={onConfirmStopLoss} />
                )}
                {withOwnerAsk && <OwnerAsk onQuick={ownerAnswered ? undefined : onQuickOwner} />}
              </div>
            );
          }
          case 'owner_ask': {
            const prev = items[i - 1];
            // 第一次追问和确认片在同一条总管消息里（design.md §4.4）
            if (!item.retry && prev?.kind === 'stop_loss') return null;
            const retryReason = item.reason ?? ownerRetryReason;
            return (
              <div className="msg bot" key={item.id}>
                <div className="meta">{copy.thread.steward}</div>
                {item.retry && retryReason && (
                  <p>
                    <RichText text={plainBlockerReason(retryReason)} />
                  </p>
                )}
                <OwnerAsk onQuick={onQuickOwner} />
              </div>
            );
          }
          case 'ready': {
            const readyClarity = item.clarity ?? clarity;
            const manualStart = !hasProcess && !thread.autoRun && Boolean(onStartRun);
            return (
              <div className="msg bot" key={item.id}>
                <div className="meta">{metaLine(copy.thread.steward, readyClarity !== null ? copy.thread.clarity(Math.round(readyClarity * 100)) : null)}</div>
                <p>{copy.thread.ready(item.seatTotal)}</p>
                {manualStart && (
                  <div className="row quick">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={audienceDraft?.mode === 'draft'}
                      onClick={onStartRun}
                    >
                      开始推演
                    </button>
                    {audienceDraft?.mode === 'draft' && (
                      <span className="meta">请先确认或关闭下方目标人群模拟草稿</span>
                    )}
                  </div>
                )}
              </div>
            );
          }
          case 'blocked':
            return (
              <div className="msg bot" key={item.id}>
                <div className="meta">{copy.thread.steward}</div>
                <ul>
                  {item.reasons.map((reason, k) => (
                    <li key={k}>
                      <RichText text={plainBlockerReason(reason)} />
                    </li>
                  ))}
                </ul>
                <div className="row quick">
                  <button className="btn primary" onClick={onRestart}>
                    {copy.thread.restart}
                  </button>
                </div>
              </div>
            );
          case 'suspended':
            return (
              <div key={item.id}>
                <div className="suspend">
                  <span className="grow">{copy.suspend.text}</span>
                  <button className="btn primary" onClick={onResume} disabled={resuming}>
                    {resuming && <span className="spin" />}
                    {resuming ? copy.suspend.resuming : copy.suspend.resume}
                  </button>
                </div>
                {item.reason && (
                  <div className="suspend-why">
                    <RichText text={plainSuspendReason(item.reason)} />
                  </div>
                )}
              </div>
            );
          case 'process':
            return (
              <ProcessCard
                key={item.id}
                item={item}
                seats={seats}
                elapsedMs={elapsedMs}
                selectedUtteranceId={selectedUtteranceId}
                onSelect={onOpenSeat}
              />
            );
          case 'verdict':
            return (
              <VerdictCard
                key={item.id}
                item={item}
                seats={seats}
                onOpenSeat={onOpenSeat}
                onOpenAudit={onOpenAudit}
                onRerun={onRerun}
                onExport={onExport}
                exporting={exporting}
              />
            );
          default:
            // error 条目由 Shell 抽出去当 toast，不在流里占位
            return null;
        }
      })}
      {showAudienceChip && onConfigureAudience && (
        <div className="msg bot" key="audience:chip">
          <AudienceChip draft={audienceDraft} busy={savingAudience} onUpdate={onConfigureAudience} />
        </div>
      )}
    </>
  );
}

function OwnerAsk({ onQuick }: { onQuick?: () => void }) {
  return (
    <>
      <p className="after-card">{copy.thread.ownerAsk}</p>
      {onQuick && (
        <div className="row quick">
          <button className="btn ghost" onClick={onQuick}>
            {copy.thread.ownerMe}
          </button>
        </div>
      )}
    </>
  );
}

/** 止损线确认片（design.md §4.4）。只有“改一下”的编辑态是本地 UI 状态。 */
function ConfirmChip({ item, onConfirm }: { item: StopLossItem; onConfirm(amount: number): void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.amount !== null ? String(item.amount) : '');
  const [bad, setBad] = useState(false);
  const amount = item.amount ?? 0;

  const submit = () => {
    const guess = extractStopLoss(draft.trim());
    if (!guess) {
      setBad(true);
      return;
    }
    setEditing(false);
    onConfirm(guess.amount);
  };

  const quote = item.source ? <div className="quote">{copy.thread.confirmQuote(item.source)}</div> : null;

  if (item.status === 'confirmed') {
    return (
      <div className="card confirm">
        <div className="lead">{copy.thread.confirmLead}</div>
        <div className="big num">
          {formatCny(amount)}
          <span className="ok">{copy.thread.confirmed}</span>
        </div>
        {quote}
      </div>
    );
  }

  if (editing) {
    return (
      <div className="card confirm">
        <div className="lead">{copy.thread.confirmLead}</div>
        <div className="row">
          <input
            type="text"
            autoFocus
            value={draft}
            aria-label={copy.thread.confirmInputLabel}
            onChange={(e) => {
              setDraft(e.target.value);
              setBad(false);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              } else if (e.key === 'Escape') {
                setEditing(false);
              }
            }}
          />
          <button className="btn primary" onClick={submit}>
            {copy.thread.confirmYes}
          </button>
          <button className="btn ghost" onClick={() => setEditing(false)}>
            {copy.thread.confirmCancel}
          </button>
        </div>
        {bad && <div className="quote">{copy.thread.notANumber}</div>}
      </div>
    );
  }

  return (
    <div className="card confirm">
      <div className="lead">{copy.thread.confirmLead}</div>
      <div className="big num">{formatCny(amount)}</div>
      {quote}
      <div className="row">
        <button className="btn primary" onClick={() => onConfirm(amount)}>
          {copy.thread.confirmYes}
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            setDraft(String(amount));
            setBad(false);
            setEditing(true);
          }}
        >
          {copy.thread.confirmEdit}
        </button>
      </div>
    </div>
  );
}
