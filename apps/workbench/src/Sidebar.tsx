import { Fragment, useState } from 'react';
import { CORE_SEATS, isGuestSeat, type ModelChannelBinding, type SeatId, type SeatSpec } from '@arkhe/shared-contracts';
import type { SessionSummary } from './api';
import type { ExtendedSessionSnapshot, LocalAgentRadarReport, OrcadRuntimeStatus, PrivacyMode } from './m18Types';
import { getCopy, seatName, type SessionStatus } from './shellCopy';
import { formatTimer } from './format';
import { distillShortTitle } from './m19Helpers';
import { deriveNeedsYouItems, seatAvatarMeta, shortModelName } from './orcaWorkbench';
import { ChevronRightIcon, PlusIcon, SearchIcon } from './icons';
import { useAppPrefs } from './i18n';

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
  timerMs: number | null;
  overlay: boolean;
  /** True when viewer joined via guest invite link (hides host-only controls) */
  isGuest?: boolean;
  onOpen(id: string): void;
  onNew(): void;
  onOpenCompare?(): void;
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

function groupSessions(
  sessions: readonly SessionSummary[],
  now: number,
  labels: { today: string; lastWeek: string; earlier: string },
): Group[] {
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
    { label: labels.today, items: [] },
    { label: labels.lastWeek, items: [] },
    { label: labels.earlier, items: [] },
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
  isGuest = false,
  onOpen,
  onNew,
  onOpenCompare,
  onOpenJump,
  onMentionSeat,
  onInspectOrcad,
}: SidebarProps) {
  const { locale, t } = useAppPrefs();
  const c = getCopy(locale);

  const [botsCollapsed, setBotsCollapsed] = useState(false);
  const [showAllBots, setShowAllBots] = useState(false);

  const groups = groupSessions(sessions, Date.now(), c.sidebar);
  const needsYou = deriveNeedsYouItems(sessions, currentSnapshot, acknowledgedNeedsYou, locale);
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

  const advisorList: Array<{ id: SeatId; label: string; modelTag: string }> = (
    seats.length > 0 ? seats.map((s) => s.id) : ([...new Set<SeatId>(['steward', ...CORE_SEATS])])
  ).map((id) => ({
    id,
    label: seatName(id, seats, locale),
    modelTag: isGuestSeat(id) ? t('列席', 'Guest') : (modelBySeat.get(id) ?? t('标准', 'Std')),
  }));

  const visibleAdvisors = showAllBots ? advisorList : advisorList.slice(0, 5);
  const hiddenAdvisorCount = Math.max(0, advisorList.length - visibleAdvisors.length);

  const orcadState = orcadStatus?.state ?? 'offline';
  const discoveredCount = localRadar?.agents.length ?? orcadStatus?.agents.length ?? 0;
  const orcadLabel =
    orcadState === 'ready'
      ? t(`本机助手 · 已接入 ${Math.max(1, discoveredCount)} 个`, `Local helpers · ${Math.max(1, discoveredCount)} connected`)
      : orcadState === 'replay'
        ? t('本机助手 · 离线回看', 'Local helpers · Offline')
        : t('本机助手 · 纯本机模式', 'Local helpers · Local-only');
  const channelCount = orcadStatus?.channels.length ?? 0;

  return (
    <nav className={`sidebar${overlay ? ' overlay-open' : ''}`} aria-label={t('会话', 'Topics')}>
      <div className="sb-head">
        <span className="brand">{c.brand}</span>
        <div className="sb-head-actions">
          {onOpenJump && (
            <button
              type="button"
              className="sb-jump-btn"
              title={t('快速跳转与命令面板（⌘K）', 'Quick jump (⌘K)')}
              aria-label={t('快速跳转与命令面板', 'Quick jump')}
              onClick={onOpenJump}
            >
              <SearchIcon width={12} height={12} />
              <kbd>⌘K</kbd>
            </button>
          )}
          {!isGuest && (
            <button
              type="button"
              className="sb-new-btn"
              title={c.newSessionHint}
              aria-label={c.newSession}
              onClick={onNew}
            >
              <PlusIcon width={14} height={14} />
              <span>{t('新思考', 'New')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="sb-scroll-body">
        <section className="sb-zone" data-zone="needs-you" aria-label={t('等你拍板', 'Waiting for your call')}>
          <div className="sb-zone-head">
            <span className="sb-zone-title">{t('等你拍板', 'Waiting for you')}</span>
            {needsYou.length > 0 && <span className="sb-zone-cnt num">{needsYou.length}</span>}
          </div>
          {needsYou.length === 0 ? (
            <div className="sb-inbox-empty">{t('目前没有待处理项', 'All caught up')}</div>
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

        {liveCount > 0 && (
          <section className="sb-zone" data-zone="live-workers" aria-label={t('进行中', 'In progress')}>
            <div className="sb-zone-head">
              <span className="sb-zone-title">{t('进行中', 'In progress')}</span>
              <span className="sb-zone-cnt live num">{liveCount}</span>
            </div>
            <div className="sb-live-list">
              {runningSessions.map((s) => (
                <button type="button" key={`live:${s.id}`} className="sb-live-card" onClick={() => onOpen(s.id)}>
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">{distillShortTitle(s.idea, 14)}</span>
                  {s.id === currentId && timerMs !== null && <span className="timer num">{formatTimer(timerMs)}</span>}
                </button>
              ))}
              {grounding && (
                <div className="sb-live-card static">
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">{t('全网检索补数中…', 'Searching public facts…')}</span>
                </div>
              )}
              {mentioning && (
                <div className="sb-live-card static">
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">{t('@顾问 回应中…', 'Advisor replying…')}</span>
                </div>
              )}
              {orcadStatus?.reachable && orcadStatus.activeWorkersCount > 0 && (
                <div className="sb-live-card static">
                  <span className="dot running" aria-hidden="true" />
                  <span className="sb-live-title">
                    {t(`${orcadStatus.activeWorkersCount} 个帮手正在干活`, `${orcadStatus.activeWorkersCount} helper(s) running`)}
                  </span>
                </div>
              )}
            </div>
          </section>
        )}

        <section className="sb-zone" data-zone="orca-bots" aria-label={t('在线顾问团', 'Advisors')}>
          <button
            type="button"
            className="sb-zone-head toggle"
            aria-expanded={!botsCollapsed}
            onClick={() => setBotsCollapsed((v) => !v)}
          >
            <span className="sb-zone-title">{t('在线顾问团', 'Advisors')}</span>
            <span className="sb-zone-right">
              <span className="sb-zone-cnt num">{advisorList.length}</span>
              <span className={`sb-zone-chev${botsCollapsed ? '' : ' open'}`}>
                <ChevronRightIcon width={10} height={10} />
              </span>
            </span>
          </button>
          {!botsCollapsed && (
            <div className="sb-bot-list">
              {visibleAdvisors.map((adv) => {
                const av = seatAvatarMeta(adv.id, seats, locale);
                return (
                  <button
                    type="button"
                    key={adv.id}
                    className="sb-bot-chip"
                    title={t(`点击在输入框 @${adv.label}`, `Click to @${adv.label}`)}
                    onClick={() => onMentionSeat?.(adv.label)}
                  >
                    <span className={`sb-bot-dot tone-${av.tone}`} aria-hidden="true" />
                    <span className="sb-bot-name">{adv.label}</span>
                    <span className="sb-bot-model">{adv.modelTag}</span>
                  </button>
                );
              })}
              {hiddenAdvisorCount > 0 && (
                <button type="button" className="sb-bot-more" onClick={() => setShowAllBots(true)}>
                  {t(`还有 ${hiddenAdvisorCount} 位顾问`, `Show ${hiddenAdvisorCount} more`)}
                </button>
              )}
              {showAllBots && advisorList.length > 5 && (
                <button type="button" className="sb-bot-more" onClick={() => setShowAllBots(false)}>
                  {t('收起部分顾问', 'Show fewer')}
                </button>
              )}
            </div>
          )}
        </section>

        <section className="sb-zone sb-zone-history" data-zone="history" aria-label={t('多方案试算树', 'Options & history')}>
          <div className="sb-zone-head">
            <span className="sb-zone-title">{t('多方案试算树', 'Options & history')}</span>
            <div className="sb-zone-right">
              {onOpenCompare && currentId && (
                <button
                  type="button"
                  className="sb-compare-btn"
                  title={t('随时打开五列并排对比', 'Compare all branches side by side')}
                  onClick={onOpenCompare}
                >
                  {t('并排比一比', 'Compare')}
                </button>
              )}
              {sessions.length > 0 && <span className="sb-zone-cnt num">{sessions.length}</span>}
            </div>
          </div>
          {groups.length === 0 && <div className="sb-empty">{c.sidebar.empty}</div>}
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
                        aria-label={c.sidebar.status[status]}
                      />
                      <span className="t">{distillShortTitle(s.idea, 18)}</span>
                      {isOpenMode && <span className="sb-mode-tag">{t('开放', 'Open')}</span>}
                      {current && status === 'running' && timerMs !== null && (
                        <span className="timer num">{formatTimer(timerMs)}</span>
                      )}
                    </button>
                    {children.map((child) => {
                      const childStatus = statusOf(child);
                      const childCurrent = child.id === currentId;
                      const forkLabel = child.premise?.text
                        ? t(`假设：${distillShortTitle(child.premise.text, 14)}`, `If: ${distillShortTitle(child.premise.text, 16)}`)
                        : distillShortTitle(child.idea, 16);
                      return (
                        <button
                          className={`item child${childCurrent ? ' on' : ''}`}
                          key={child.id}
                          title={child.premise?.text ?? child.idea}
                          onClick={() => onOpen(child.id)}
                        >
                          <span className="fork-arrow" aria-hidden="true">
                            ↳
                          </span>
                          <span className={`dot ${childStatus}`} aria-label={c.sidebar.status[childStatus]} />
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

      {!isGuest && onTogglePrivacyMode && (
        <button
          type="button"
          className={`sb-privacy-bar mode-${privacyMode}`}
          onClick={() => onTogglePrivacyMode(privacyMode === 'masked' ? 'offline_confidential' : 'masked')}
          title={t('点一下切换隐私保护方式', 'Click to switch privacy mode')}
        >
          {privacyMode === 'offline_confidential'
            ? t('纯本机模式（断网，谁也看不到）', 'Local-only mode (offline, completely private)')
            : t('隐私：自动隐去真名真账', 'Privacy: auto-mask names & numbers')}
        </button>
      )}
      {!isGuest && (
        <button
          type="button"
          className={`sb-orcad-bar state-${orcadState}`}
          onClick={() => onInspectOrcad?.()}
          title={t('看看本机接了哪些帮手', 'View connected local helpers')}
        >
          <span className={`sb-orcad-dot state-${orcadState}`} aria-hidden="true" />
          <span className="sb-orcad-label">{orcadLabel}</span>
          <span className="sb-orcad-meta num">
            {discoveredCount > 0
              ? t(`${discoveredCount} 个帮手`, `${discoveredCount} helpers`)
              : channelCount > 0
                ? t(`${channelCount} 个帮手`, `${channelCount} helpers`)
                : t('纯本机', 'Local')}
          </span>
        </button>
      )}
    </nav>
  );
}
