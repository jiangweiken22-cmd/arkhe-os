import { Fragment, useState } from 'react';
import { CORE_SEATS, isGuestSeat, type ModelChannelBinding, type SeatId, type SeatSpec } from '@arkhe/shared-contracts';
import type { SessionSummary } from './api';
import type { ExtendedSessionSnapshot, LocalAgentRadarReport, OrcadRuntimeStatus, PrivacyMode } from './m18Types';
import { copy, seatName, type SessionStatus } from './shellCopy';
import { formatTimer } from './format';
import { distillShortTitle } from './m19Helpers';
import { deriveNeedsYouItems, seatAvatarMeta, shortModelName } from './orcaWorkbench';
import { ChevronRightIcon, PlusIcon, SearchIcon } from './icons';

export interface SidebarProps {
  sessions: readonly SessionSummary[];
  currentId: string | null;
  currentSnapshot?: ExtendedSessionSnapshot | null;
  seats?: readonly SeatSpec[];
  bindings?: readonly ModelChannelBinding[];
  orcadStatus?: OrcadRuntimeStatus;
  localRadar?: LocalAgentRadarReport | null;
  privacyMode?: PrivacyMode;
  onTogglePrivacyMode?(mode: PrivacyMode): void;
  grounding?: boolean;
  mentioning?: boolean;
  acknowledgedNeedsYou?: ReadonlySet<string>;
  /** 当前会话运行中的计时；列表里只有当前会话知道开始时间 */
  timerMs: number | null;
  overlay: boolean;
  onOpen(id: string): void;
  onNew(): void;
  onOpenJump?(): void;
  onMentionSeat?(seatDisplayName: string): void;
  onInspectOrcad?(): void;
}

export function statusOf(s: SessionSummary): SessionStatus {
  if (s.state === 'draft' || s.state === 'grilling') return 'grill';
  if (s.state === 'suspended') return 'suspended';
  if (s.state === 'issued') return s.verdict ?? 'grill';
  return 'running';
}

interface SessionNode {
  session: SessionSummary;
  children: SessionSummary[];
}

interface Group {
  label: string;
  items: SessionNode[];
}

/** 按 updatedAt 分成“今天 / 最近 7 天 / 更早”，并把分叉子会话缩进挂在父会话下方。 */
function groupSessions(sessions: readonly SessionSummary[], now: number): Group[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime();
  const week = today - 6 * 86_400_000;

  const byId = new Set(sessions.map((s) => s.id));
  const childrenByParent = new Map<string, SessionSummary[]>();
  const roots: SessionSummary[] = [];
  for (const s of sessions) {
    if (s.parentId && byId.has(s.parentId)) {
      const list = childrenByParent.get(s.parentId) ?? [];
      list.push(s);
      childrenByParent.set(s.parentId, list);
    } else {
      roots.push(s);
    }
  }

  const groups: Group[] = [
    { label: copy.sidebar.today, items: [] },
    { label: copy.sidebar.lastWeek, items: [] },
    { label: copy.sidebar.earlier, items: [] },
  ];
  for (const s of roots) {
    const index = s.updatedAt >= today ? 0 : s.updatedAt >= week ? 1 : 2;
    groups[index].items.push({ session: s, children: childrenByParent.get(s.id) ?? [] });
  }
  return groups.filter((g) => g.items.length > 0);
}

export function Sidebar({
  sessions,
  currentId,
  currentSnapshot = null,
  seats = [],
  bindings = [],
  orcadStatus,
  localRadar = null,
  privacyMode = 'masked',
  onTogglePrivacyMode,
  grounding = false,
  mentioning = false,
  acknowledgedNeedsYou,
  timerMs,
  overlay,
  onOpen,
  onNew,
  onOpenJump,
  onMentionSeat,
  onInspectOrcad,
}: SidebarProps) {
  const [botsCollapsed, setBotsCollapsed] = useState(false);
  const [showAllBots, setShowAllBots] = useState(false);

  const groups = groupSessions(sessions, Date.now());
  const needsYou = deriveNeedsYouItems(sessions, currentSnapshot, acknowledgedNeedsYou);
  const runningSessions = sessions.filter((s) => statusOf(s) === 'running');
  const liveCount =
    runningSessions.length +
    (grounding ? 1 : 0) +
    (mentioning ? 1 : 0) +
    (orcadStatus?.reachable ? orcadStatus.activeWorkersCount : 0);

  const modelBySeat = new Map<string, string>();
  for (const b of bindings) {
    modelBySeat.set(b.seatId, shortModelName(b.primaryModel));
  }

  const botList: Array<{ id: SeatId; label: string; modelTag: string }> = (
    seats.length > 0
      ? seats.map((s) => s.id)
      : (['steward', ...CORE_SEATS] as SeatId[])
  ).map((id) => ({
    id,
    label: seatName(id, seats),
    modelTag: isGuestSeat(id) ? '列席' : (modelBySeat.get(id) ?? 'Opus'),
  }));

  const visibleBots = showAllBots ? botList : botList.slice(0, 5);
  const hiddenBotCount = Math.max(0, botList.length - visibleBots.length);

  const orcadState = orcadStatus?.state ?? 'offline';
  const discoveredCount = localRadar?.agents.length ?? orcadStatus?.agents.length ?? 0;
  const orcadLabel =
    orcadState === 'ready'
      ? `本机 AI 帮手 · 已接入 ${Math.max(1, discoveredCount)} 个`
      : orcadState === 'replay'
        ? '本机 AI 帮手 · 离线回看'
        : '本机 AI 帮手 · 纯本机模式';
  const channelCount = orcadStatus?.channels.length ?? 0;

  return (
    <nav className={`sidebar${overlay ? ' overlay-open' : ''}`} aria-label="会话">
      <div className="sb-head">
        <span className="brand">{copy.brand}</span>
        <div className="sb-head-actions">
          {onOpenJump && (
            <button
              type="button"
              className="sb-jump-btn"
              title="快速跳转与命令面板（⌘K）"
              aria-label="快速跳转与命令面板"
              onClick={onOpenJump}
            >
              <SearchIcon width={12} height={12} />
              <kbd>⌘K</kbd>
            </button>
          )}
          <button
            type="button"
            className="sb-new-btn"
            title={copy.newSessionHint}
            aria-label={copy.newSession}
            onClick={onNew}
          >
            <PlusIcon width={14} height={14} />
            <span>新思考</span>
          </button>
        </div>
      </div>

      <div className="sb-scroll-body">
        {/* 一区：待你拍板 · Needs you */}
        <section className="sb-zone" data-zone="needs-you" aria-label="待你拍板收件箱">
          <div className="sb-zone-head">
            <span className="sb-zone-title">
              待你拍板 <span className="sb-zone-sub">Needs you</span>
            </span>
            {needsYou.length > 0 && <span className="sb-zone-cnt num">{needsYou.length}</span>}
          </div>
          {needsYou.length === 0 ? (
            <div className="sb-inbox-empty">收件箱已清空</div>
          ) : (
            <div className="sb-inbox-list">
              {needsYou.slice(0, 5).map((n) => (
                <button
                  type="button"
                  key={`ny:${n.sessionId}`}
                  className={`sb-inbox-card sev-${n.severity}${n.sessionId === currentId ? ' active' : ''}`}
                  title={`${n.title} · ${n.reason}`}
                  onClick={() => onOpen(n.sessionId)}
                >
                  <div className="sb-inbox-top">
                    <span className={`sb-inbox-dot sev-${n.severity}`} aria-hidden="true" />
                    <span className="sb-inbox-title">{n.title}</span>
                  </div>
                  <span className="sb-inbox-reason">{n.reason}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 二区：后台任务流 · Live（有运行中任务时紧凑呈现） */}
        {liveCount > 0 && (
          <section className="sb-zone" data-zone="live-workers" aria-label="后台任务流">
            <div className="sb-zone-head">
              <span className="sb-zone-title">
                后台任务流 <span className="sb-zone-sub">Live</span>
              </span>
              <span className="sb-zone-cnt live num">{liveCount}</span>
            </div>
            <div className="sb-live-list">
              {runningSessions.map((s) => (
                <button
                  type="button"
                  key={`live:${s.id}`}
                  className="sb-live-card"
                  onClick={() => onOpen(s.id)}
                >
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">{distillShortTitle(s.idea, 14)}</span>
                  {s.id === currentId && timerMs !== null && (
                    <span className="timer num">{formatTimer(timerMs)}</span>
                  )}
                </button>
              ))}
              {grounding && (
                <div className="sb-live-card static">
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">全网检索补数中…</span>
                </div>
              )}
              {mentioning && (
                <div className="sb-live-card static">
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">@专家 群聊回应中…</span>
                </div>
              )}
              {orcadStatus?.reachable && orcadStatus.activeWorkersCount > 0 && (
                <div className="sb-live-card static">
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">{orcadStatus.activeWorkersCount} 个帮手正在干活</span>
                </div>
              )}
            </div>
          </section>
        )}

        {/* 三区：在线专家团 · Bots（点谁在输入框插入 @TA） */}
        <section className="sb-zone" data-zone="orca-bots" aria-label="在线专家团">
          <button
            type="button"
            className="sb-zone-head toggle"
            aria-expanded={!botsCollapsed}
            onClick={() => setBotsCollapsed((v) => !v)}
          >
            <span className="sb-zone-title">
              在线专家团 <span className="sb-zone-sub">Bots</span>
            </span>
            <span className="sb-zone-right">
              <span className="sb-zone-cnt num">{botList.length}</span>
              <span className={`sb-zone-chev${botsCollapsed ? '' : ' open'}`}>
                <ChevronRightIcon width={10} height={10} />
              </span>
            </span>
          </button>
          {!botsCollapsed && (
            <div className="sb-bot-list">
              {visibleBots.map((bot) => {
                const av = seatAvatarMeta(bot.id, seats);
                return (
                  <button
                    type="button"
                    key={bot.id}
                    className="sb-bot-chip"
                    title={`点击在输入框 @${bot.label}`}
                    onClick={() => onMentionSeat?.(bot.label)}
                  >
                    <span className={`sb-bot-dot tone-${av.tone}`} aria-hidden="true" />
                    <span className="sb-bot-name">{bot.label}</span>
                    <span className="sb-bot-model">{bot.modelTag}</span>
                  </button>
                );
              })}
              {hiddenBotCount > 0 && (
                <button
                  type="button"
                  className="sb-bot-more"
                  onClick={() => setShowAllBots(true)}
                >
                  还有 {hiddenBotCount} 位顾问
                </button>
              )}
              {showAllBots && botList.length > 5 && (
                <button
                  type="button"
                  className="sb-bot-more"
                  onClick={() => setShowAllBots(false)}
                >
                  收起部分专家
                </button>
              )}
            </div>
          )}
        </section>

        {/* 四区：多方案试算树（保留 .item / .item.child / .item.on / .dot.${status} 兼容既有 E2E） */}
        <section className="sb-zone sb-zone-history" data-zone="history" aria-label="多方案试算树">
          <div className="sb-zone-head">
            <span className="sb-zone-title">多方案试算树</span>
            {sessions.length > 0 && <span className="sb-zone-cnt num">{sessions.length}</span>}
          </div>
          {groups.length === 0 && <div className="sb-empty">{copy.sidebar.empty}</div>}
          {groups.map((group) => (
            <Fragment key={group.label}>
              <div className="group">{group.label}</div>
              {group.items.map(({ session: s, children }) => {
                const status = statusOf(s);
                const current = s.id === currentId;
                const isOpenMode = s.mode === 'open_inquiry';
                return (
                  <Fragment key={s.id}>
                    <button className={`item${current ? ' on' : ''}`} title={s.idea} onClick={() => onOpen(s.id)}>
                      <span
                        className={`dot ${status}${isOpenMode && status === 'grill' ? ' guide' : ''}`}
                        aria-label={copy.sidebar.status[status]}
                      />
                      <span className="t">{distillShortTitle(s.idea, 18)}</span>
                      {isOpenMode && <span className="sb-mode-tag">开放</span>}
                      {current && status === 'running' && timerMs !== null && (
                        <span className="timer num">{formatTimer(timerMs)}</span>
                      )}
                    </button>
                    {children.map((child) => {
                      const childStatus = statusOf(child);
                      const childCurrent = child.id === currentId;
                      const forkLabel = child.premise?.text
                        ? `假设：${distillShortTitle(child.premise.text, 14)}`
                        : distillShortTitle(child.idea, 16);
                      return (
                        <button
                          className={`item child${childCurrent ? ' on' : ''}`}
                          key={child.id}
                          title={child.premise?.text ?? child.idea}
                          onClick={() => onOpen(child.id)}
                        >
                          <span className="fork-arrow" aria-hidden="true">↳</span>
                          <span className={`dot ${childStatus}`} aria-label={copy.sidebar.status[childStatus]} />
                          <span className="t">{forkLabel}</span>
                          {childCurrent && childStatus === 'running' && timerMs !== null && (
                            <span className="timer num">{formatTimer(timerMs)}</span>
                          )}
                        </button>
                      );
                    })}
                  </Fragment>
                );
              })}
            </Fragment>
          ))}
        </section>
      </div>

      {/* 底部隐私模式开关（Opus §2.3）+ 本机 AI 帮手状态栏 */}
      {onTogglePrivacyMode && (
        <button
          type="button"
          className={`sb-privacy-bar mode-${privacyMode}`}
          onClick={() => onTogglePrivacyMode(privacyMode === 'masked' ? 'offline_confidential' : 'masked')}
          title="点一下切换隐私保护方式"
        >
          {privacyMode === 'offline_confidential'
            ? '纯本机模式（断网，谁也看不到）'
            : '隐私：自动隐去真名真账'}
        </button>
      )}
      <button
        type="button"
        className={`sb-orcad-bar state-${orcadState}`}
        onClick={() => onInspectOrcad?.()}
        title="看看本机接了哪些 AI 帮手"
      >
        <span className={`sb-orcad-dot state-${orcadState}`} aria-hidden="true" />
        <span className="sb-orcad-label">{orcadLabel}</span>
        <span className="sb-orcad-meta num">
          {discoveredCount > 0 ? `${discoveredCount} 个帮手` : channelCount > 0 ? `${channelCount} 个帮手` : '纯本机'}
        </span>
      </button>
    </nav>
  );
}
