import { Fragment } from 'react';
import type { ForkPremise, RoomChatMessage, SeatId, SeatSpec, Stance } from '@arkhe/shared-contracts';
import type { ChatRoomReplyRecord } from './m18Types';
import type { ProcessItem, SeatEntry } from './thread';
import { assembleOrcaGroupStream, seatAvatarMeta } from './orcaWorkbench';
import { formatClockTime, formatSecondsShort } from './format';
import { formatModelBadge } from './m19Helpers';
import { useAppPrefs } from './i18n';
import { seatName } from './shellCopy';
import { RichText } from './RichText';

export interface OrcaGroupStreamProps {
  process: ProcessItem | null;
  seats?: readonly SeatSpec[];
  isOfflineReplay?: boolean;
  chatReplies?: readonly ChatRoomReplyRecord[];
  chatStreams?: Readonly<Partial<Record<SeatId, string>>>;
  roomMessages?: readonly RoomChatMessage[];
  selectedUtteranceId?: string | null;
  onMentionSeat(seatDisplayName: string): void;
  onOpenSeat(utteranceId: string): void;
  onOpenSeatsDrawer?(openDistill?: boolean): void;
  onFork?(premise: ForkPremise): void;
  onExcerpt?(label: string, text: string): void;
}

export function OrcaGroupStream({
  process,
  seats = [],
  isOfflineReplay = false,
  chatReplies = [],
  chatStreams = {},
  roomMessages = [],
  selectedUtteranceId = null,
  onMentionSeat,
  onOpenSeat,
  onOpenSeatsDrawer,
  onFork,
  onExcerpt,
}: OrcaGroupStreamProps) {
  const { locale, isEn, t } = useAppPrefs();
  const model = assembleOrcaGroupStream(process, chatReplies);
  const streamingSeats = Object.entries(chatStreams).filter(([, txt]) => typeof txt === 'string') as Array<[SeatId, string]>;

  // 过滤掉已作为 AI @点名 turn 展示过的消息，确保纯 @真人 与真人同事聊天气泡清晰可见且不重复
  const visibleHumanMessages = roomMessages.filter((rm) => {
    if (rm.mentionedSeats.length === 0) return true;
    return !chatReplies.some((rep) => rep.userMessage.trim() === rm.text.trim());
  });

  const hasContent =
    model.rounds.length > 0
    || model.chatTurns.length > 0
    || streamingSeats.length > 0
    || visibleHumanMessages.length > 0;
  if (!hasContent) return null;

  const groupStanceLabels: Record<Stance, string> = {
    support: t('支持', 'Support'),
    conditional: t('有条件推进', 'Conditional'),
    oppose: t('反对', 'Against'),
  };

  const stanceBadge = (stance: Stance, veto?: boolean) => {
    if (veto) return <span className="stance s-veto">{t('一票叫停', 'Hold flag')}</span>;
    return <span className={`stance s-${stance}`}>{groupStanceLabels[stance]}</span>;
  };

  const modelAndChannelLabel = (modelId: string, channel: string): string => {
    const base = formatModelBadge(modelId, { isOfflineReplay });
    if (isOfflineReplay || !channel || channel === 'cassette' || channel === 'local') return base;
    return `${base}`;
  };

  const presentSeats: SeatId[] =
    model.participantSeats.length > 0
      ? model.participantSeats
      : seats.map((s) => s.id);
  const shownAvatars = presentSeats.slice(0, 7);
  const extraAvatarCount = Math.max(0, presentSeats.length - shownAvatars.length);

  const statusText = !process
    ? t('群聊直连 · 随时 @点名', 'Live room · @mention anytime')
    : process.status === 'done'
      ? (isEn ? `Completed ${process.rounds} rounds` : `已完成 ${process.rounds} 轮交锋`)
      : process.status === 'suspended'
        ? t('通道暂停 · 已保留发言', 'Paused · Replies saved')
        : (isEn
            ? `Round ${process.rounds} · ${process.seatsDone}/${process.seatTotal}`
            : `第 ${process.rounds} 轮交锋中 · ${process.seatsDone}/${process.seatTotal}`);

  return (
    <section className="orca-room-stream" aria-label={t('群聊讨论流', 'Group discussion stream')}>
      <header className="orca-room-header">
        <div className="orca-room-meta">
          <div className="orca-avatar-cluster" aria-hidden="true">
            {shownAvatars.map((seatId) => {
              const av = seatAvatarMeta(seatId, seats, locale);
              return (
                <span
                  key={seatId}
                  className={`orca-avatar sm tone-${av.tone}`}
                  title={seatName(seatId, seats, locale)}
                >
                  {av.initials}
                </span>
              );
            })}
            {extraAvatarCount > 0 && <span className="orca-avatar sm tone-more">+{extraAvatarCount}</span>}
          </div>
          <div className="orca-room-title-wrap">
            <span className="orca-room-title">{t('群聊交锋室', 'Live Discussion Room')}</span>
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
              {t('+ 拉顾问进群', '+ Add advisor')}
            </button>
          )}
          <button
            type="button"
            className="orca-tool-btn accent"
            onClick={() => onMentionSeat(t('全体顾问', 'All Advisors'))}
          >
            {t('@全体追问', '@Ask all')}
          </button>
        </div>
      </header>

      <div className="orca-stream-list">
        {model.rounds.map((section) => (
          <Fragment key={`r:${section.round}`}>
            <div className="orca-round-divider" role="separator">
              <span>
                {section.round === 1
                  ? t('第 1 轮 · 各位顾问先各自给看法', 'Round 1 · Independent first takes')
                  : t('第 2 轮 · 互相挑刺与补充', 'Round 2 · Pushback & counterpoints')}
              </span>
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

        {visibleHumanMessages.length > 0 && (
          <>
            <div className="orca-round-divider" role="separator">
              <span>{t('真人同事实时消息', 'Live teammate messages')}</span>
            </div>
            {visibleHumanMessages.map((msg) => {
              const initial = [...(msg.senderName || '同')][0]?.toUpperCase() || 'T';
              const roleLabel = msg.senderRole === 'host'
                ? t('房主', 'Host')
                : t('同事', 'Teammate');
              return (
                <article
                  key={msg.id}
                  className={`orca-seat-msg orca-human-msg role-${msg.senderRole}`}
                  data-room-message={msg.id}
                >
                  <div className="orca-avatar tone-human" aria-hidden="true">
                    {initial}
                  </div>
                  <div className="orca-msg-main">
                    <div className="orca-msg-head">
                      <b className="orca-msg-name">{msg.senderName}</b>
                      <span className="orca-human-role-pill">{roleLabel}</span>
                      {msg.mentionedHumans.length > 0 && (
                        <span className="orca-human-ping-pill">
                          @{msg.mentionedHumans.map((h) => h.displayName).join(' @')}
                        </span>
                      )}
                      <span className="orca-msg-ms num">{formatClockTime(msg.createdAt)}</span>
                    </div>
                    <div className="orca-msg-body">
                      <p className="orca-msg-claim">
                        <RichText text={msg.text} />
                      </p>
                    </div>
                    <div className="orca-msg-actions">
                      <button
                        type="button"
                        className="orca-act-btn orca-act-mention"
                        onClick={() => onMentionSeat(msg.senderName)}
                      >
                        {t(`@${msg.senderName}`, `@${msg.senderName}`)}
                      </button>
                      {onExcerpt && (
                        <button
                          type="button"
                          className="orca-act-btn"
                          onClick={() => onExcerpt(msg.senderName, msg.text)}
                        >
                          {t('摘入笔记', 'Save to notes')}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </>
        )}

        {(model.chatTurns.length > 0 || streamingSeats.length > 0) && (
          <>
            <div className="orca-round-divider" role="separator">
              <span>{t('群内 @点名 实时追问', 'Direct @mention follow-ups')}</span>
            </div>
            {model.chatTurns.map((turn) => (
              <div className="orca-chat-turn" key={turn.id}>
                <div className="orca-chat-user-row">
                  <div className="orca-chat-user-bubble">
                    <span className="orca-chat-user-tag">{turn.author}</span>
                    <span>{turn.userMessage}</span>
                    <span className="meta num">{formatClockTime(turn.createdAt)}</span>
                  </div>
                </div>
                {turn.replies.map((reply) => {
                  const av = seatAvatarMeta(reply.seatId, seats, locale);
                  const display = isEn
                    ? seatName(reply.seatId, seats, locale)
                    : (reply.seatName || seatName(reply.seatId, seats, locale));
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
                          <span className="orca-model-pill" data-audit-detail="true" title={reply.model}>
                            {modelAndChannelLabel(reply.model, reply.channel)}
                          </span>
                          {stanceBadge(reply.stance)}
                          {reply.blockedSycophancy && (
                            <span className="orca-sycophancy-lock">
                              {t('未见新数字实证 · 维持原判', 'No new proof · Held firm')}
                            </span>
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
                              <span className="orca-flip-label">{t('改主意条件', 'What flips this')}</span>
                              <span>
                                {isEn ? (
                                  <>If "<RichText text={reply.flipCondition} />" holds true, I would reconsider</>
                                ) : (
                                  <>如果满足「<RichText text={reply.flipCondition} />」，我就改主意</>
                                )}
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
                            {t('@追问TA', '@Ask follow-up')}
                          </button>
                          {reply.flipCondition && onFork && (
                            <button
                              type="button"
                              className="orca-act-btn"
                              onClick={() =>
                                onFork({
                                  kind: 'flip',
                                  fromSeat: reply.seatId,
                                  text: isEn ? `Assume: ${reply.flipCondition}` : `假设成立：${reply.flipCondition}`,
                                })
                              }
                            >
                              {t('↳ 换个设想试试', '↳ Test this assumption')}
                            </button>
                          )}
                          {onExcerpt && (
                            <button
                              type="button"
                              className="orca-act-btn"
                              onClick={() => onExcerpt(`${display}`, reply.claim)}
                            >
                              {t('摘入笔记', 'Save to notes')}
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
              const av = seatAvatarMeta(seatId, seats, locale);
              const display = seatName(seatId, seats, locale);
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
                      <span className="orca-streaming-pill">
                        {t('正在回应点名…', 'Replying...')}
                      </span>
                    </div>
                    <div className="orca-msg-body">
                      <p className="orca-msg-claim live">
                        {text ? <RichText text={text} /> : t('正在结合已有事实整理回应…', 'Reviewing facts to reply...')}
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
  const { locale, isEn, t } = useAppPrefs();
  const u = entry.utterance;
  const name = seatName(entry.seat, seats, locale);
  const av = seatAvatarMeta(entry.seat, seats, locale);
  const isSpeaking = entry.status === 'running' || entry.status === 'rewriting';

  const stanceLabel = (s: Stance, veto?: boolean) => {
    if (veto) return <span className="stance s-veto">{t('一票叫停', 'Hold flag')}</span>;
    const map: Record<Stance, string> = {
      support: t('支持', 'Support'),
      conditional: t('有条件推进', 'Conditional'),
      oppose: t('反对', 'Against'),
    };
    return <span className={`stance s-${s}`}>{map[s]}</span>;
  };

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
            <span className="orca-model-pill" data-audit-detail="true" title={u.model}>
              {formatModelBadge(u.model, { isOfflineReplay })}
            </span>
          )}
          {u ? (
            stanceLabel(u.stance, Boolean(u.veto))
          ) : entry.status === 'rewriting' ? (
            <span className="orca-streaming-pill warn">
              {t('被要求拿出真数字，正在补…', 'Asked for harder facts — revising...')}
            </span>
          ) : entry.status === 'waiting' ? (
            <span className="orca-streaming-pill">{t('通道暂停等待恢复', 'Waiting to resume')}</span>
          ) : (
            <span className="orca-streaming-pill">{t('正在整理判断…', 'Thinking...')}</span>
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
                  <span className="orca-flip-label">{t('改主意条件', 'What flips this')}</span>
                  <span>
                    {isEn ? (
                      <>If "<RichText text={u.flipCondition} />" holds true, I would reconsider</>
                    ) : (
                      <>如果满足「<RichText text={u.flipCondition} />」，我就改主意</>
                    )}
                  </span>
                </div>
              )}
            </>
          ) : (
            <p className="orca-msg-claim live">
              {entry.preview ? (
                <RichText text={entry.preview} />
              ) : entry.status === 'rewriting' ? (
                t('被要求拿出真数字，正在补…', 'Asked for harder facts — revising...')
              ) : (
                t('正在整理判断…', 'Thinking...')
              )}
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
              {t('@追问TA', '@Ask follow-up')}
            </button>
            {u.flipCondition && onFork && (
              <button
                type="button"
                className="orca-act-btn"
                onClick={() =>
                  onFork({
                    kind: 'flip',
                    fromSeat: u.seat,
                    text: isEn ? `Assume: ${u.flipCondition}` : `假设成立：${u.flipCondition}`,
                  })
                }
              >
                {t('↳ 换个设想试试', '↳ Test this assumption')}
              </button>
            )}
            <button
              type="button"
              className="orca-act-btn"
              onClick={() => onOpenSeat(u.id)}
            >
              {t('依据与反驳', 'Facts & challenge')}
            </button>
            {onExcerpt && (
              <button
                type="button"
                className="orca-act-btn"
                onClick={() => onExcerpt(name, u.claim)}
              >
                {t('摘入笔记', 'Save to notes')}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
