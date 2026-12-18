import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ModelChannelBinding, SeatSpec } from '@arkhe/shared-contracts';
import type { SessionSummary } from './api';
import type { ExtendedSessionSnapshot } from './m18Types';
import { distillShortTitle } from './m19Helpers';
import { buildMentionCandidates, deriveNeedsYouItems } from './orcaWorkbench';
import { SearchIcon } from './icons';
import { useAppPrefs } from './i18n';

export interface JumpPaletteProps {
  open: boolean;
  inSession: boolean;
  hasVerdict: boolean;
  hasCashflow: boolean;
  sessions: readonly SessionSummary[];
  currentId: string | null;
  currentSnapshot?: ExtendedSessionSnapshot | null;
  acknowledgedNeedsYou?: ReadonlySet<string>;
  seats?: readonly SeatSpec[];
  bindings?: readonly ModelChannelBinding[];
  onClose(): void;
  onNewOpenInquiry(): void;
  onNewBusinessPitch(): void;
  onOpenSession(id: string): void;
  onMentionSeat(displayName: string): void;
  onGround(): void;
  onOpenCanvas(): void;
  onOpenLedger(): void;
  onSyncOrcad(): void;
  onExport(): void;
}

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  badge?: string;
  keywords: string;
  run(): void;
}

export function JumpPalette({
  open,
  inSession,
  hasVerdict,
  hasCashflow,
  sessions,
  currentId,
  currentSnapshot = null,
  acknowledgedNeedsYou,
  seats = [],
  bindings = [],
  onClose,
  onNewOpenInquiry,
  onNewBusinessPitch,
  onOpenSession,
  onMentionSeat,
  onGround,
  onOpenCanvas,
  onOpenLedger,
  onSyncOrcad,
  onExport,
}: JumpPaletteProps) {
  const { locale, t } = useAppPrefs();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const grpActions = t('快捷动作', 'Quick actions');
    const grpSessions = t('等你拍板与历史会话', 'Waiting & recent topics');
    const grpAdvisors = t('群内顾问直达', 'Ask an advisor');

    const list: PaletteItem[] = [
      {
        id: 'act:new-open',
        group: grpActions,
        title: t('+ 新建开放式思考', '+ Start an open discussion'),
        subtitle: t('先给初步判断与盲点，随时拉顾问团开聊', 'Get a quick read & blind spots, then bring in advisors anytime'),
        badge: t('默认', 'Default'),
        keywords: '新建 开放 思考 new open inquiry topic',
        run: () => {
          onClose();
          onNewOpenInquiry();
        },
      },
      {
        id: 'act:new-pitch',
        group: grpActions,
        title: t('+ 新建深入评估', '+ Start a deep decision check'),
        subtitle: t('顺着聊几句，定个最多亏多少，然后全员开聊', 'Set a stop-loss cap and run the full advisor group'),
        keywords: '新建 评估 deep decision check',
        run: () => {
          onClose();
          onNewBusinessPitch();
        },
      },
    ];

    if (inSession) {
      list.push(
        {
          id: 'act:ground',
          group: grpActions,
          title: t('全网找资料和真实案例', 'Search public facts & cases'),
          subtitle: t('/ground · 拉取实时外部证据与正反真实案例', '/ground · Pull recent public data and real examples'),
          badge: '/ground',
          keywords: '全网 检索 补数 案例 ground search facts',
          run: () => {
            onClose();
            onGround();
          },
        },
        {
          id: 'act:canvas',
          group: grpActions,
          title: t('查看生意九宫格', 'Open 9-box business grid'),
          subtitle: t('/canvas · 白话 9 格体检，查哪格有漏洞', '/canvas · Plain 9-box check for blind spots'),
          badge: '/canvas',
          keywords: '九宫格 画布 体检 canvas grid',
          run: () => {
            onClose();
            onOpenCanvas();
          },
        },
      );
      if (hasCashflow) {
        list.push({
          id: 'act:ledger',
          group: grpActions,
          title: t('查看现金流账本', 'Open cashflow ledger'),
          subtitle: t('/ledger · 12 个月现金流与假设滑块', '/ledger · 12-month cashflow stress-test'),
          badge: '/ledger',
          keywords: '现金流 账本 算账 沙盘 ledger cashflow',
          run: () => {
            onClose();
            onOpenLedger();
          },
        });
      }
      list.push({
        id: 'act:todo',
        group: grpActions,
        title: t('挂进我的待办清单', 'Add to my action list'),
        subtitle: t('等你拍板的事，记到待办清单里', 'Save this decision into your follow-up list'),
        badge: '/todo',
        keywords: '同步 待办 清单 todo sync action',
        run: () => {
          onClose();
          onSyncOrcad();
        },
      });
      if (hasVerdict) {
        list.push({
          id: 'act:export',
          group: grpActions,
          title: t('导出这次讨论（.md）', 'Export this discussion (.md)'),
          subtitle: t('含生意九宫格、思路图和全部依据', 'Includes 9-box grid, map, and full evidence'),
          badge: '/export',
          keywords: '导出 报告 markdown export',
          run: () => {
            onClose();
            onExport();
          },
        });
      }
    }

    const needsYou = deriveNeedsYouItems(sessions, currentSnapshot, acknowledgedNeedsYou, locale);
    const needsById = new Map(needsYou.map((n) => [n.sessionId, n]));
    const orderedSessions = [
      ...needsYou
        .map((n) => sessions.find((s) => s.id === n.sessionId))
        .filter((s): s is SessionSummary => Boolean(s)),
      ...sessions.filter((s) => !needsById.has(s.id)),
    ];

    for (const s of orderedSessions.slice(0, 12)) {
      const ny = needsById.get(s.id);
      const isFork = Boolean(s.parentId);
      const short = distillShortTitle(
        s.premise?.text ? t(`假设：${s.premise.text}`, `If: ${s.premise.text}`) : s.idea,
        26,
      );
      list.push({
        id: `sess:${s.id}`,
        group: grpSessions,
        title: isFork ? `↳ ${short}` : short,
        subtitle: ny ? ny.reason : s.id === currentId ? t('当前所在会话', 'Current topic') : t('切换至此会话', 'Open topic'),
        badge: ny ? t('待拍板', 'Action') : s.mode === 'open_inquiry' ? t('开放', 'Open') : undefined,
        keywords: `${s.idea} ${s.premise?.text ?? ''} ${ny?.reason ?? ''}`,
        run: () => {
          onClose();
          onOpenSession(s.id);
        },
      });
    }

    const candidates = buildMentionCandidates(seats, bindings, locale);
    for (const cand of candidates) {
      list.push({
        id: `seat:${cand.id}`,
        group: grpAdvisors,
        title: t(`@点名：${cand.label}`, `@Ask: ${cand.label}`),
        subtitle: cand.isAll
          ? t('让所有顾问都说一句', 'Ask every advisor to weigh in')
          : t(`在底部输入框预填 @${cand.label} 并聚焦`, `Insert @${cand.label} into composer`),
        badge: cand.badge,
        keywords: `@ ${cand.label} ${cand.id} ${cand.aliases.join(' ')}`,
        run: () => {
          onClose();
          onMentionSeat(cand.label);
        },
      });
    }

    return list;
  }, [
    inSession,
    hasVerdict,
    hasCashflow,
    sessions,
    currentId,
    currentSnapshot,
    acknowledgedNeedsYou,
    seats,
    bindings,
    locale,
    t,
    onClose,
    onNewOpenInquiry,
    onNewBusinessPitch,
    onOpenSession,
    onMentionSeat,
    onGround,
    onOpenCanvas,
    onOpenLedger,
    onSyncOrcad,
    onExport,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        (it.subtitle?.toLowerCase().includes(q) ?? false) ||
        it.keywords.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const safeIdx = filtered.length > 0 ? ((activeIndex % filtered.length) + filtered.length) % filtered.length : 0;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      filtered[safeIdx]?.run();
    }
  };

  const groups: Array<{ name: string; rows: Array<{ item: PaletteItem; globalIdx: number }> }> = [];
  const groupMap = new Map<string, Array<{ item: PaletteItem; globalIdx: number }>>();
  filtered.forEach((item, globalIdx) => {
    let arr = groupMap.get(item.group);
    if (!arr) {
      arr = [];
      groupMap.set(item.group, arr);
      groups.push({ name: item.group, rows: arr });
    }
    arr.push({ item, globalIdx });
  });

  return (
    <div
      className="orca-jump-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="orca-jump-palette"
        role="dialog"
        aria-modal="true"
        aria-label={t('快速跳转与命令面板', 'Quick jump & commands')}
      >
        <div className="orca-jump-search">
          <SearchIcon width={15} height={15} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder={t('找会话、找工具，或 @ 某位顾问…', 'Jump to a topic, tool, or @advisor…')}
            aria-label={t('快速跳转搜索', 'Quick jump search')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <kbd className="orca-jump-esc">Esc</kbd>
        </div>
        <div className="orca-jump-body" role="listbox" aria-label={t('快捷结果列表', 'Quick results')}>
          {groups.length === 0 ? (
            <div className="orca-jump-empty">
              {t('没有匹配项，试试输入「新建」「九宫格」或顾问名', 'No matches — try "new", "grid", or an advisor name')}
            </div>
          ) : (
            groups.map((g) => (
              <div className="orca-jump-group" key={g.name}>
                <div className="orca-jump-gtitle">{g.name}</div>
                {g.rows.map(({ item, globalIdx }) => {
                  const selected = globalIdx === safeIdx;
                  return (
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      key={item.id}
                      className={`orca-jump-row${selected ? ' on' : ''}`}
                      onMouseEnter={() => setActiveIndex(globalIdx)}
                      onClick={() => item.run()}
                    >
                      <div className="orca-jump-row-main">
                        <span className="orca-jump-row-title">{item.title}</span>
                        {item.subtitle && <span className="orca-jump-row-sub">{item.subtitle}</span>}
                      </div>
                      {item.badge && <span className="orca-jump-badge">{item.badge}</span>}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="orca-jump-foot">
          <span>{t('↑↓ 选择', '↑↓ Move')}</span>
          <span>{t('Enter 执行', 'Enter Run')}</span>
          <span>{t('Esc 关闭', 'Esc Close')}</span>
        </div>
      </div>
    </div>
  );
}
