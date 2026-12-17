import { Fragment, useState } from 'react';
import {
  isGuestSeat,
  type AudienceDraft,
  type AudienceMode,
  type CoachNote,
  type CoreSeat,
  type ForkPremise,
  type PersonaSample,
  type RuntimeInfo,
  type SeatId,
  type SeatSpec,
  type SeatUtterance,
  type SessionMode,
} from '@arkhe/shared-contracts';
import type { ProcessItem, StopLossItem, Thread } from './thread';
import type {
  ChallengeRecord,
  ChatRoomReplyRecord,
  ExtendedGuideTurn,
  ExtendedSessionSnapshot,
  GroundingBrief,
  MatchedFramework,
  OrcadSessionLink,
  ReferenceCase,
} from './m18Types';
import { copy } from './shellCopy';
import { formatCny } from './format';
import { formatModelBadge } from './m19Helpers';
import { AudienceChip } from './AudienceChip';
import { BotDispatchAction } from './BotDispatchAction';
import { CoachCard } from './CoachCard';
import { ComparePanel } from './ComparePanel';
import { GuideCard, StreamingGuideCard } from './GuideCard';
import { buildNodeForkPremise } from './decisionMap';
import { OrcaGroupStream } from './OrcaGroupStream';
import { ProcessCard } from './ProcessCard';
import { SEAT_PRESETS, type GuestDraft, type SeatPreset } from './SeatsConfigPanel';
import { VerdictCard } from './VerdictCard';
import { RichText } from './RichText';
import { extractStopLoss } from './stopLoss';
import { isDuplicateChatMentionNote } from './orcaWorkbench';
import { plainBlockerReason, plainSuspendReason } from './plainCopy';

/**
 * 对话流：把 ThreadItem 一条条渲染出来。
 * 文件名不能叫 Thread.tsx：和 thread.ts（Neon 的纯函数模块）在大小写不敏感的文件系统上会撞名。
 */
export interface ThreadViewProps {
  thread: Thread;
  mode?: SessionMode;
  snapshot?: ExtendedSessionSnapshot | null;
  runtimeInfo?: RuntimeInfo | null;
  guideStreamText?: string;
  busy?: boolean;
  grounding?: boolean;
  localKnowledge?: {
    frameworks?: MatchedFramework[];
    cases?: ReferenceCase[];
    groundingBrief?: GroundingBrief | null;
  } | null;
  onGround?(): void;
  seats?: readonly SeatSpec[];
  answersCount?: number;
  audienceDraft?: AudienceDraft | null;
  savingSeats?: boolean;
  savingAudience?: boolean;
  onSaveSeats?(payload: { coreFocus: Partial<Record<CoreSeat, string>>; guests: GuestDraft[] }): Promise<boolean>;
  onOpenSeatsDrawer?(openDistill?: boolean): void;
  onConfigureAudience?(body: {
    mode: AudienceMode;
    draft?: Partial<AudienceDraft>;
    importedSamples?: Array<Partial<PersonaSample>>;
  }): Promise<boolean>;
  onStartRun?(skipGrill?: boolean): void;
  onQuickGuideReply?(text: string): void;
  onFork?(premise: ForkPremise): void;
  onExcerpt?(label: string, text: string): void;
  /** 责任人被拒时总管的那句解释（服务端 owner 红线原文）；兼容旧调用方，优先取 OwnerAskItem.reason */
  ownerRetryReason: string | null;
  /** 快照里的清晰度（0–1）；兼容旧调用方，优先取 ReadyItem.clarity */
  clarity: number | null;
  elapsedMs: number;
  selectedUtteranceId: string | null;
  resuming: boolean;
  exporting: boolean;
  challenges?: Readonly<Record<string, ChallengeRecord[]>>;
  challengingId?: string | null;
  onChallenge?(utterance: SeatUtterance<SeatId>, question: string, newEvidence: string): Promise<ChallengeRecord | null>;
  chatReplies?: readonly ChatRoomReplyRecord[];
  chatStreams?: Readonly<Partial<Record<SeatId, string>>>;
  onMentionSeat?(seatDisplayName: string): void;
  orcadLink?: OrcadSessionLink | null;
  syncingOrcad?: boolean;
  onSyncOrcad?(): void;
  coachNotes?: readonly CoachNote[];
  onDismissCoach?(): void;
  onConfirmStopLoss(amount: number): void;
  onQuickOwner(): void;
  onRestart(): void;
  onResume(): void;
  onOpenSeat(utteranceId: string): void;
  onOpenMap?(): void;
  onOpenLedger?(): void;
  onOpenAudit(): void;
  onRerun(): void;
  onExport(): void;
}

function activePresetId(seats: readonly SeatSpec[]): string {
  const guests = seats.filter((s) => isGuestSeat(s.id));
  const hasFocus = seats.some((s) => !isGuestSeat(s.id) && Boolean(s.focus?.trim()));
  if (guests.length === 0 && !hasFocus) return 'standard';
  for (const p of SEAT_PRESETS) {
    if (guests.length === p.guests.length && guests.every((g, i) => g.name === p.guests[i]?.name)) {
      return p.id;
    }
  }
  return 'custom';
}

export function ThreadView({
  thread,
  mode = 'business_pitch',
  snapshot = null,
  runtimeInfo = null,
  guideStreamText = '',
  busy = false,
  grounding = false,
  localKnowledge = null,
  onGround,
  seats = [],
  answersCount = 0,
  audienceDraft = null,
  savingSeats = false,
  savingAudience = false,
  onSaveSeats,
  onOpenSeatsDrawer,
  onConfigureAudience,
  onStartRun,
  onQuickGuideReply,
  onFork,
  onExcerpt,
  ownerRetryReason,
  clarity,
  elapsedMs,
  selectedUtteranceId,
  resuming,
  exporting,
  challenges,
  challengingId,
  onChallenge,
  chatReplies = [],
  chatStreams = {},
  onMentionSeat,
  orcadLink = null,
  syncingOrcad = false,
  onSyncOrcad,
  coachNotes = [],
  onDismissCoach,
  onConfirmStopLoss,
  onQuickOwner,
  onRestart,
  onResume,
  onOpenSeat,
  onOpenMap,
  onOpenLedger,
  onOpenAudit,
  onRerun,
  onExport,
}: ThreadViewProps) {
  const items = thread.items;
  const ownerAnswered = items.some((it) => it.kind === 'user' && it.role === 'owner');
  const processItem = items.find((it): it is ProcessItem => it.kind === 'process') ?? null;
  const hasProcess = processItem !== null;
  const isBlocked = items.some((it) => it.kind === 'blocked');
  const isOpenInquiry = mode === 'open_inquiry';
  const showPreRunCapsules = !isOpenInquiry && answersCount >= 1 && !hasProcess && !isBlocked;
  const currentPreset = activePresetId(seats);
  const metaLine = (...parts: Array<string | null>) => parts.filter(Boolean).join(' · ');
  const isOfflineReplay = Boolean(runtimeInfo?.isOfflineReplay);
  const defaultModelLabel = runtimeInfo
    ? formatModelBadge(runtimeInfo.defaultModel, { isOfflineReplay })
    : null;
  const guideItems = items.filter((it) => it.kind === 'guide');
  const lastGuideId = guideItems.at(-1)?.id ?? null;
  const waitingFirstGuide = isOpenInquiry && guideItems.length === 0 && !hasProcess;
  const [compareOpen, setCompareOpen] = useState(false);
  const [nodeForkDraft, setNodeForkDraft] = useState<{ key: string; text: string } | null>(null);

  const submitThreadFork = () => {
    if (!nodeForkDraft || !nodeForkDraft.text.trim() || !onFork) return;
    onFork(buildNodeForkPremise({ text: nodeForkDraft.text, kind: 'assumption' }));
    setNodeForkDraft(null);
  };

  const applyQuickPreset = (preset: SeatPreset | 'standard') => {
    if (!onSaveSeats || savingSeats) return;
    if (preset === 'standard') {
      void onSaveSeats({ coreFocus: {}, guests: [] });
      return;
    }
    void onSaveSeats({
      coreFocus: { ...preset.coreFocus },
      guests: preset.guests.map((g) => ({ ...g, persona: { ...g.persona } })),
    });
  };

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
          case 'guide':
            return (
              <Fragment key={item.id}>
                <GuideCard
                  turn={item.turn as ExtendedGuideTurn}
                  idea={snapshot?.idea ?? ''}
                  isLatest={item.id === lastGuideId}
                  hasProcess={hasProcess}
                  busy={busy}
                  grounding={grounding}
                  localKnowledge={localKnowledge}
                  isOfflineReplay={isOfflineReplay}
                  onQuickReply={(txt) => onQuickGuideReply?.(txt)}
                  onStartDebate={() => onStartRun?.(true)}
                  onGround={onGround}
                  onExcerpt={onExcerpt}
                />
                {onFork && (
                  <div className="m34-node-fork-row">
                    <button
                      type="button"
                      className="excerpt-btn"
                      onClick={() =>
                        setNodeForkDraft({
                          key: item.id,
                          text: `在第 ${item.turn.turn} 轮换个设想：`,
                        })
                      }
                    >
                      ↳ 换个设想试试
                    </button>
                  </div>
                )}
                {nodeForkDraft?.key === item.id && onFork && (
                  <div className="m34-fork-box">
                    <input
                      type="text"
                      className="rp-input"
                      aria-label="新设想内容"
                      placeholder="写下想试的新设想…"
                      value={nodeForkDraft.text}
                      onChange={(e) => setNodeForkDraft((prev) => (prev ? { ...prev, text: e.target.value } : prev))}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter' && nodeForkDraft.text.trim()) {
                          e.preventDefault();
                          submitThreadFork();
                        } else if (e.key === 'Escape') {
                          setNodeForkDraft(null);
                        }
                      }}
                    />
                    <div className="row">
                      <button type="button" className="btn primary rp-btn-sm" disabled={!nodeForkDraft.text.trim()} onClick={submitThreadFork}>
                        开平行分支
                      </button>
                      <button type="button" className="btn ghost rp-btn-sm" onClick={() => setNodeForkDraft(null)}>
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </Fragment>
            );
          case 'human_note':
            if (isDuplicateChatMentionNote(item.note.text, chatReplies)) return null;
            return (
              <div className="msg human-note-msg" key={item.id}>
                <div className="human-note-pill">
                  <span className="human-note-tag">中途插话 · {item.note.author}</span>
                  <span><RichText text={item.note.text} /></span>
                  {onFork && (
                    <button
                      type="button"
                      className="excerpt-btn"
                      onClick={() =>
                        setNodeForkDraft({
                          key: item.id,
                          text: `按刚才的想法换个设想：${item.note.text.slice(0, 80)}`,
                        })
                      }
                    >
                      ↳ 换个设想试试
                    </button>
                  )}
                </div>
                {nodeForkDraft?.key === item.id && onFork && (
                  <div className="m34-fork-box">
                    <input
                      type="text"
                      className="rp-input"
                      aria-label="新设想内容"
                      placeholder="写下想试的新设想…"
                      value={nodeForkDraft.text}
                      onChange={(e) => setNodeForkDraft((prev) => (prev ? { ...prev, text: e.target.value } : prev))}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter' && nodeForkDraft.text.trim()) {
                          e.preventDefault();
                          submitThreadFork();
                        } else if (e.key === 'Escape') {
                          setNodeForkDraft(null);
                        }
                      }}
                    />
                    <div className="row">
                      <button type="button" className="btn primary rp-btn-sm" disabled={!nodeForkDraft.text.trim()} onClick={submitThreadFork}>
                        开平行分支
                      </button>
                      <button type="button" className="btn ghost rp-btn-sm" onClick={() => setNodeForkDraft(null)}>
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          case 'grill_q': {
            const meta = [
              copy.thread.steward,
              defaultModelLabel,
              copy.thread.question(item.index, item.total),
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
            const manualStart = !hasProcess && !thread.autoRun && Boolean(onStartRun);
            return (
              <div className="msg bot" key={item.id}>
                <div className="meta">{metaLine(copy.thread.steward)}</div>
                <p>{copy.thread.ready(item.seatTotal)}</p>
                {manualStart && (
                  <div className="row quick">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={audienceDraft?.mode === 'draft'}
                      onClick={() => onStartRun?.(false)}
                    >
                      让顾问团开聊
                    </button>
                    {audienceDraft?.mode === 'draft' && (
                      <span className="meta">请先确认或关闭下方目标客户探风草稿</span>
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
                  {onStartRun && (
                    <button type="button" className="btn ghost" onClick={() => onStartRun(true)}>
                      跳过剩余校验，直接开辩
                    </button>
                  )}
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
              <Fragment key={item.id}>
                <ProcessCard
                  item={item}
                  seats={seats}
                  isOfflineReplay={isOfflineReplay}
                  elapsedMs={elapsedMs}
                  selectedUtteranceId={selectedUtteranceId}
                  onSelect={onOpenSeat}
                />
                <OrcaGroupStream
                  process={item}
                  seats={seats}
                  isOfflineReplay={isOfflineReplay}
                  chatReplies={chatReplies}
                  chatStreams={chatStreams}
                  selectedUtteranceId={selectedUtteranceId}
                  onMentionSeat={(name) => onMentionSeat?.(name)}
                  onOpenSeat={onOpenSeat}
                  onOpenSeatsDrawer={onOpenSeatsDrawer}
                  onFork={onFork}
                  onExcerpt={onExcerpt}
                />
              </Fragment>
            );
          case 'verdict':
            return (
              <Fragment key={item.id}>
                <VerdictCard
                  item={item}
                  process={processItem}
                  audience={thread.audience}
                  seats={seats}
                  isOfflineReplay={isOfflineReplay}
                  challenges={challenges}
                  challengingId={challengingId}
                  onChallenge={onChallenge}
                  onFork={onFork}
                  onExcerpt={onExcerpt}
                  onOpenSeat={onOpenSeat}
                  onOpenMap={onOpenMap}
                  onOpenLedger={onOpenLedger}
                  onOpenAudit={onOpenAudit}
                  onRerun={onRerun}
                  onExport={onExport}
                  exporting={exporting}
                  orcadLink={orcadLink}
                  syncingOrcad={syncingOrcad}
                  onSyncOrcad={onSyncOrcad}
                />
                <div className="m34-verdict-bar" role="region" aria-label="方案对比与派活操作">
                  <div className="m34-verdict-bar-top">
                    <BotDispatchAction
                      sessionId={item.order.sessionId}
                      verdict={item}
                      audience={thread.audience}
                      seats={seats}
                      idea={snapshot?.idea ?? ''}
                    />
                    <button
                      type="button"
                      className={`btn ghost${compareOpen ? ' active' : ''}`}
                      aria-expanded={compareOpen}
                      onClick={() => setCompareOpen((v) => !v)}
                    >
                      {compareOpen ? '收起多方案并排比一比' : '多方案并排比一比与准头校准'}
                    </button>
                    {onFork && (
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() =>
                          setNodeForkDraft({
                            key: item.id,
                            text: '保留大方向，换一个关键设想再试一版：',
                          })
                        }
                      >
                        ↳ 换个设想试试
                      </button>
                    )}
                  </div>
                  {nodeForkDraft?.key === item.id && onFork && (
                    <div className="m34-fork-box">
                      <input
                        type="text"
                        className="rp-input"
                        aria-label="新设想内容"
                        placeholder="写下想改的前提或设想…"
                        value={nodeForkDraft.text}
                        onChange={(e) => setNodeForkDraft((prev) => (prev ? { ...prev, text: e.target.value } : prev))}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === 'Enter' && nodeForkDraft.text.trim()) {
                            e.preventDefault();
                            submitThreadFork();
                          } else if (e.key === 'Escape') {
                            setNodeForkDraft(null);
                          }
                        }}
                      />
                      <div className="row">
                        <button type="button" className="btn primary rp-btn-sm" disabled={!nodeForkDraft.text.trim()} onClick={submitThreadFork}>
                          开平行分支
                        </button>
                        <button type="button" className="btn ghost rp-btn-sm" onClick={() => setNodeForkDraft(null)}>
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                  {compareOpen && (
                    <ComparePanel
                      sessionId={item.order.sessionId}
                      snapshot={snapshot}
                      thread={thread}
                      seats={seats}
                      onFork={onFork}
                    />
                  )}
                </div>
              </Fragment>
            );
          default:
            return null;
        }
      })}

      {/* M3.2 发起人私密心智锦囊：仅服务端按身份下发给发起人，内联不弹窗不抢焦点 */}
      {coachNotes.length > 0 &&
        coachNotes.map((note) => (
          <CoachCard
            key={note.id}
            note={note}
            onDismiss={() => onDismissCoach?.()}
          />
        ))}

      {/* 开辩前（如开放引导期）用户发起了 @专家 点名互动时，直接展示群聊互动气泡 */}
      {!hasProcess && (chatReplies.length > 0 || Object.keys(chatStreams).length > 0) && (
        <OrcaGroupStream
          process={null}
          seats={seats}
          isOfflineReplay={isOfflineReplay}
          chatReplies={chatReplies}
          chatStreams={chatStreams}
          selectedUtteranceId={selectedUtteranceId}
          onMentionSeat={(name) => onMentionSeat?.(name)}
          onOpenSeat={onOpenSeat}
          onOpenSeatsDrawer={onOpenSeatsDrawer}
          onFork={onFork}
          onExcerpt={onExcerpt}
        />
      )}

      {/* 开放式分诊 / 追问流式生成预览卡（实时渲染 guide.delta） */}
      {(waitingFirstGuide || (isOpenInquiry && guideStreamText.length > 0 && !hasProcess)) && (
        <StreamingGuideCard
          rawDelta={guideStreamText}
          modelLabel={defaultModelLabel ?? 'claude-opus-5-5'}
        />
      )}

      {/* 开跑前极简口语胶囊栏（班子 + 目标客户探风开关，零复杂表单） */}
      {showPreRunCapsules && (
        <div className="msg bot prerun-bar" key="prerun:capsules">
          {onSaveSeats && (
            <div className="capsule-row" aria-label="顾问班子快捷切换">
              <span className="capsule-title">顾问班子</span>
              <button
                type="button"
                className={`capsule-btn${currentPreset === 'standard' ? ' on' : ''}`}
                disabled={savingSeats}
                onClick={() => applyQuickPreset('standard')}
              >
                标准 9 人顾问团
              </button>
              {SEAT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`capsule-btn${currentPreset === preset.id ? ' on' : ''}`}
                  disabled={savingSeats}
                  title={preset.desc}
                  onClick={() => applyQuickPreset(preset)}
                >
                  {preset.shortLabel}
                </button>
              ))}
              {onOpenSeatsDrawer && (
                <>
                  <button
                    type="button"
                    className="capsule-btn ghost-accent"
                    onClick={() => onOpenSeatsDrawer(true)}
                  >
                    + 把队友经验变成顾问
                  </button>
                  <button
                    type="button"
                    className="rp-link-btn"
                    onClick={() => onOpenSeatsDrawer(false)}
                  >
                    微调关注点 / 自定义顾问
                  </button>
                </>
              )}
            </div>
          )}

          {onConfigureAudience && (
            <AudienceChip draft={audienceDraft} busy={savingAudience} onUpdate={onConfigureAudience} />
          )}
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
