import { Fragment } from 'react';
import type { SessionSummary } from './api';
import { copy, type SessionStatus } from './shellCopy';
import { formatTimer } from './format';
import { PlusIcon } from './icons';

export interface SidebarProps {
  sessions: readonly SessionSummary[];
  currentId: string | null;
  /** 当前会话运行中的计时；列表里只有当前会话知道开始时间 */
  timerMs: number | null;
  overlay: boolean;
  onOpen(id: string): void;
  onNew(): void;
}

export function statusOf(s: SessionSummary): SessionStatus {
  if (s.state === 'draft' || s.state === 'grilling') return 'grill';
  if (s.state === 'suspended') return 'suspended';
  if (s.state === 'issued') return s.verdict ?? 'grill';
  return 'running';
}

interface Group {
  label: string;
  items: SessionSummary[];
}

/** 按 updatedAt 分成“今天 / 最近 7 天 / 更早”，组内保持服务端顺序（updatedAt 倒序）。 */
function groupSessions(sessions: readonly SessionSummary[], now: number): Group[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime();
  const week = today - 6 * 86_400_000;
  const groups: Group[] = [
    { label: copy.sidebar.today, items: [] },
    { label: copy.sidebar.lastWeek, items: [] },
    { label: copy.sidebar.earlier, items: [] },
  ];
  for (const s of sessions) {
    const index = s.updatedAt >= today ? 0 : s.updatedAt >= week ? 1 : 2;
    groups[index].items.push(s);
  }
  return groups.filter((g) => g.items.length > 0);
}

export function Sidebar({ sessions, currentId, timerMs, overlay, onOpen, onNew }: SidebarProps) {
  const groups = groupSessions(sessions, Date.now());
  return (
    <nav className={`sidebar${overlay ? ' overlay-open' : ''}`} aria-label="会话">
      <div className="sb-head">
        <span className="brand">{copy.brand}</span>
        <button className="icon-btn" title={copy.newSessionHint} aria-label={copy.newSession} onClick={onNew}>
          <PlusIcon />
        </button>
      </div>
      {groups.length === 0 && <div className="sb-empty">{copy.sidebar.empty}</div>}
      {groups.map((group) => (
        <Fragment key={group.label}>
          <div className="group">{group.label}</div>
          {group.items.map((s) => {
            const status = statusOf(s);
            const current = s.id === currentId;
            return (
              <button className={`item${current ? ' on' : ''}`} key={s.id} title={s.idea} onClick={() => onOpen(s.id)}>
                <span className={`dot ${status}`} aria-label={copy.sidebar.status[status]} />
                <span className="t">{s.idea}</span>
                {current && status === 'running' && timerMs !== null && <span className="timer num">{formatTimer(timerMs)}</span>}
              </button>
            );
          })}
        </Fragment>
      ))}
    </nav>
  );
}
