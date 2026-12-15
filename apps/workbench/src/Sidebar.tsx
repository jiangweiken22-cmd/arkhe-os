import { Fragment } from 'react';
import type { SessionSummary } from './api';
import { copy, type SessionStatus } from './shellCopy';
import { formatTimer } from './format';
import { distillShortTitle } from './m19Helpers';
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

export function Sidebar({ sessions, currentId, timerMs, overlay, onOpen, onNew }: SidebarProps) {
  const groups = groupSessions(sessions, Date.now());
  return (
    <nav className={`sidebar${overlay ? ' overlay-open' : ''}`} aria-label="会话">
      <div className="sb-head">
        <span className="brand">{copy.brand}</span>
        <button className="sb-new-btn" title={copy.newSessionHint} aria-label={copy.newSession} onClick={onNew}>
          <PlusIcon width={14} height={14} />
          <span>新思考</span>
        </button>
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
                  {current && status === 'running' && timerMs !== null && <span className="timer num">{formatTimer(timerMs)}</span>}
                </button>
                {children.map((child) => {
                  const childStatus = statusOf(child);
                  const childCurrent = child.id === currentId;
                  const forkLabel = child.premise?.text ? `假设：${distillShortTitle(child.premise.text, 14)}` : distillShortTitle(child.idea, 16);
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
    </nav>
  );
}
