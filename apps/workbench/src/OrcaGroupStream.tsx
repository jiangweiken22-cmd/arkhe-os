import { Fragment } from 'react';
import type { ForkPremise, SeatId, SeatSpec, Stance } from '@arkhe/shared-contracts';
import type { ChatRoomReplyRecord } from './m18Types';
import type { ProcessItem, SeatEntry } from './thread';
import { assembleOrcaGroupStream, seatAvatarMeta } from './orcaWorkbench';
import { formatSecondsShort } from './format';
import { formatModelBadge } from './m19Helpers';
import { seatName } from './shellCopy';
import { RichText } from './RichText';

export interface OrcaGroupStreamProps {
  process: ProcessItem | null;
  seats?: readonly SeatSpec[];
  isOfflineReplay?: boolean;
  chatReplies?: readonly ChatRoomReplyRecord[];
  chatStreams?: Readonly<Partial<Record<SeatId, string>>>;
  selectedUtteranceId?: string | null;
  onMentionSeat(seatDisplayName: string): void;
  onOpenSeat(utteranceId: string): void;
  onOpenSeatsDrawer?(openDistill?: boolean): void;
  onFork?(premise: ForkPremise): void;
  onExcerpt?(label: string, text: string): void;
}

const GROUP_STANCE_LABELS: Record<Stance, string> = {
  support: '支持',
  conditional: '有条件推进',
  oppose: '反对',
};

function stanceBadge(stance: Stance, veto?: boolean) {
  if (veto) return <span className="stance s-veto">一票叫停</span>;
  return <span className={`stance s-${stance}`}>{GROUP_STANCE_LABELS[stance]}</span>;
}

function modelAndChannelLabel(model: string, channel: string, isOfflineReplay?: boolean): string {
  const base = formatModelBadge(model, { isOfflineReplay });
  if (isOfflineReplay || !channel || channel === 'cassette' || channel === 'local') return base;
  return `${base} · ${channel}`;
}

export function OrcaGroupStream({
  process,
  seats = [],
  isOfflineReplay = false,
  chatReplies = [],
  chatStreams = {},
  selectedUtteranceId = null,
  onMentionSeat,
  onOpenSeat,
  onOpenSeatsDrawer,
  onFork,
  onExcerpt,
}: OrcaGroupStreamProps) {
  const model = assembleOrcaGroupStream(process, chatReplies);
  const streamingSeats = Object.entries(chatStreams).filter(([, txt]) => typeof txt === 'string') as Array<[SeatId, string]>;
  const hasContent = model.rounds.length > 0 || model.chatTurns.length > 0 || streamingSeats.length > 0;
  if (!hasContent) return null;

  const presentSeats: SeatId[] =
    model.participantSeats.length > 0
      ? model.participantSeats
      : seats.map((s) => s.id);
  const shownAvatars = presentSeats.slice(0, 7);
  const extraAvatarCount = Math.max(0, presentSeats.length - shownAvatars.length);

  const statusText = !process
    ? '群聊直连 · 随时 @点名'
    : process.status === 'done'
      ? `已完成 ${process.rounds} 轮交锋`
      : process.status === 'suspended'
        ? '通道挂起 · 已保留发言'
        : `第 ${process.rounds} 轮交锋中 · ${process.seatsDone}/${process.seatTotal}`;

  return (
    <section className="orca-room-stream" aria-label="专家群聊交锋流">
      <header className="orca-room-header">
        <div className="orca-room-meta">
          <div className="orca-avatar-cluster" aria-hidden="true">
            {shownAvatars.map((seatId) => {
              const av = seatAvatarMeta(seatId, seats);
              return (
                <span
                  key={seatId}
                  className={`orca-avatar sm tone-${av.tone}`}
                  title={seatName(seatId, seats)}
                >
                  {av.initials}
                </span>
              );
            })}
            {extraAvatarCount > 0 && <span className="orca-avatar sm tone-more">+{extraAvatarCount}</span>}
          </div>
          <div className="orca-room-title-wrap">
            <span className="orca-room-title">专家群聊交锋室</span>
            <span className="orca-room-pill num">{statusText}</span>
          </div>
        </div>
        <div className="orca-room-tools">
          {onOpenSeatsDrawer && (
            <button
              type="button"
              className="orca-tool-btn"
              onClick={() => onOpenSeatsDrawer(true)}
            >
              + 拉专家进群
            </button>
          )}
          <button
            type="button"
            className="orca-tool-btn accent"
            onClick={() => onMentionSeat('全体专家')}
          >
            @全体追问
          </button>
        </div>
      </header>

      <div className="orca-stream-list">
        {model.rounds.map((section) => (
          <Fragment key={`r:${section.round}`}>
            <div className="orca-round-divider" role="separator">
              <span>{section.title}</span>
            </div>
            {section.entries.map((entry) => (
              <SeatMessageCard
                key={entry.id}
                entry={entry}
                seats={seats}
                isOfflineReplay={isOfflineReplay}
                selected={entry.utterance !== null && entry.utterance.id === selectedUtteranceId}
                onMentionSeat={onMentionSeat}
                onOpenSeat={onOpenSeat}
                onFork={onFork}
                onExcerpt={onExcerpt}
              />
            ))}
          </Fragment>
        ))}

        {(model.chatTurns.length > 0 || streamingSeats.length > 0) && (
          <>
            <div className="orca-round-divider" role="separator">
              <span>群内 @点名 实时追问</span>
            </div>
            {model.chatTurns.map((turn) => (
              <div className="orca-chat-turn" key={turn.id}>
                <div className="orca-chat-user-row">
                  <div className="orca-chat-user-bubble">
                    <span className="orca-chat-user-tag">{turn.author}</span>
                    <span>{turn.userMessage}</span>
                  </div>
                </div>
                {turn.replies.map((reply) => {
                  const av = seatAvatarMeta(reply.seatId, seats);
                  const display = reply.seatName || seatName(reply.seatId, seats);
                  return (
                    <article
                      className="orca-seat-msg orca-chat-reply"
                      key={reply.id}
                      data-seat={reply.seatId}
                    >
                      <div className={`orca-avatar tone-${av.tone}`} aria-hidden="true">
                        {av.initials}
                      </div>
                      <div className="orca-msg-main">
                        <div className="orca-msg-head">
                          <b className="orca-msg-name">{display}</b>
                          <span className="orca-model-pill" title={`${reply.model} · ${reply.channel}`}>
                            {modelAndChannelLabel(reply.model, reply.channel, isOfflineReplay)}
                          </span>
                          {stanceBadge(reply.stance)}
                          {reply.blockedSycophancy && (
                            <span className="orca-sycophancy-lock">反滑跪证据锁 · 未见新数字实证维持原判</span>
                          )}
                        </div>
                        <div className="orca-msg-body">
                          <p className="orca-msg-claim">
                            <RichText text={reply.claim} />
                          </p>
                          {reply.evidence.length > 0 && (
                            <ul className="orca-msg-evidence">
                              {reply.evidence.slice(0, 2).map((ev, idx) => (
                                <li key={idx}>
                                  <RichText text={ev} />
                                </li>
                              ))}
                            </ul>
                          )}
                          {reply.flipCondition && (
                            <div className="orca-msg-flip">
                              <span className="orca-flip-label">改主意条件</span>
                              <span>
                                如果满足「<RichText text={reply.flipCondition} />」，我就改主意
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="orca-msg-actions">
                          <button
                            type="button"
                            className="orca-act-btn orca-act-mention"
                            onClick={() => onMentionSeat(display)}
                          >
                            @追问TA
                          </button>
                          {reply.flipCondition && onFork && (
                            <button
                              type="button"
                              className="orca-act-btn"
                              onClick={() =>
                                onFork({
                                  kind: 'flip',
                                  fromSeat: reply.seatId,
                                  text: `假设成立：${reply.flipCondition}`,
                                })
                              }
                            >
                              ↳ 按此假设分叉
                            </button>
                          )}
                          {onExcerpt && (
                            <button
                              type="button"
                              className="orca-act-btn"
                              onClick={() => onExcerpt(`${display}·群聊回应`, reply.claim)}
                            >
                              摘入笔记
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ))}

            {streamingSeats.map(([seatId, text]) => {
              const av = seatAvatarMeta(seatId, seats);
              const display = seatName(seatId, seats);
              return (
                <article
                  className="orca-seat-msg orca-chat-reply is-streaming"
                  key={`stream:${seatId}`}
                  data-seat={seatId}
                >
                  <div className={`orca-avatar tone-${av.tone}`} aria-hidden="true">
                    {av.initials}
                  </div>
                  <div className="orca-msg-main">
                    <div className="orca-msg-head">
                      <b className="orca-msg-name">{display}</b>
                      <span className="orca-streaming-pill">正在群内回应点名…</span>
                    </div>
                    <div className="orca-msg-body">
                      <p className="orca-msg-claim live">
                        {text ? <RichText text={text} /> : '正在结合既有证据与反滑跪规则整理回应…'}
                        <span className="orca-cursor" aria-hidden="true" />
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </>
        )}
      </div>
    </section>
  );
}

interface SeatMessageCardProps {
  entry: SeatEntry;
  seats?: readonly SeatSpec[];
  isOfflineReplay: boolean;
  selected: boolean;
  onMentionSeat(name: string): void;
  onOpenSeat(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onExcerpt?(label: string, text: string): void;
}

function SeatMessageCard({
  entry,
  seats,
  isOfflineReplay,
  selected,
  onMentionSeat,
  onOpenSeat,
  onFork,
  onExcerpt,
}: SeatMessageCardProps) {
  const u = entry.utterance;
  const name = seatName(entry.seat, seats);
  const av = seatAvatarMeta(entry.seat, seats);
  const isSpeaking = entry.status === 'running' || entry.status === 'rewriting';

  return (
    <article
      className={`orca-seat-msg${selected ? ' sel' : ''}${isSpeaking ? ' is-streaming' : ''}${u?.veto ? ' is-veto' : ''}`}
      data-seat={entry.seat}
      data-round={entry.round}
    >
      <div className={`orca-avatar tone-${av.tone}`} aria-hidden="true">
        {av.initials}
      </div>
      <div className="orca-msg-main">
        <div className="orca-msg-head">
          <b className="orca-msg-name">{name}</b>
          {u && (
            <span className="orca-model-pill" title={`${u.model} · ${u.channel}`}>
              {modelAndChannelLabel(u.model, u.channel, isOfflineReplay)}
            </span>
          )}
          {u ? (
            stanceBadge(u.stance, Boolean(u.veto))
          ) : entry.status === 'rewriting' ? (
            <span className="orca-streaming-pill warn">门禁打回补充硬证据中…</span>
          ) : entry.status === 'waiting' ? (
            <span className="orca-streaming-pill">通道挂起等待恢复</span>
          ) : (
            <span className="orca-streaming-pill">正在群内输入判断…</span>
          )}
          {entry.latencyMs !== null && (
            <span className="orca-msg-ms num">{formatSecondsShort(entry.latencyMs)}</span>
          )}
        </div>

        <div className="orca-msg-body">
          {u ? (
            <>
              <p className="orca-msg-claim">
                <RichText text={u.claim} />
              </p>
              {u.evidence.length > 0 && (
                <ul className="orca-msg-evidence">
                  {u.evidence.slice(0, 2).map((ev, idx) => (
                    <li key={idx}>
                      <RichText text={ev} />
                    </li>
                  ))}
                </ul>
              )}
              {u.flipCondition && (
                <div className="orca-msg-flip">
                  <span className="orca-flip-label">改主意条件</span>
                  <span>
                    如果满足「<RichText text={u.flipCondition} />」，我就改主意
                  </span>
                </div>
              )}
            </>
          ) : (
            <p className="orca-msg-claim live">
              {entry.preview ? <RichText text={entry.preview} /> : entry.status === 'rewriting' ? '正在按门禁要求补充可核验数字与证据…' : '正在群内输入判断…'}
              {isSpeaking && <span className="orca-cursor" aria-hidden="true" />}
            </p>
          )}
        </div>

        {u && (
          <div className="orca-msg-actions">
            <button
              type="button"
              className="orca-act-btn orca-act-mention"
              onClick={() => onMentionSeat(name)}
            >
              @追问TA
            </button>
            {u.flipCondition && onFork && (
              <button
                type="button"
                className="orca-act-btn"
                onClick={() =>
                  onFork({
                    kind: 'flip',
                    fromSeat: u.seat,
                    text: `假设成立：${u.flipCondition}`,
                  })
                }
              >
                ↳ 按此假设分叉
              </button>
            )}
            <button
              type="button"
              className="orca-act-btn"
              onClick={() => onOpenSeat(u.id)}
            >
              依据与反驳
            </button>
            {onExcerpt && (
              <button
                type="button"
                className="orca-act-btn"
                onClick={() => onExcerpt(name, u.claim)}
              >
                摘入笔记
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
