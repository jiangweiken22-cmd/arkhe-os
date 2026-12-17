import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ModelChannelBinding, SeatSpec } from '@arkhe/shared-contracts';
import type { SessionSummary } from './api';
import type { ExtendedSessionSnapshot } from './m18Types';
import { distillShortTitle } from './m19Helpers';
import { buildMentionCandidates, deriveNeedsYouItems } from './orcaWorkbench';
import { SearchIcon } from './icons';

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
  group: '快捷动作' | '待你拍板与历史会话' | '群内专家直达';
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
    const list: PaletteItem[] = [
      {
        id: 'act:new-open',
        group: '快捷动作',
        title: '+ 新建开放式专家思考',
        subtitle: '先给初步判断与盲点，随时拉专家团开辩',
        badge: '默认',
        keywords: '新建 开放 思考 new open inquiry',
        run: () => {
          onClose();
          onNewOpenInquiry();
        },
      },
      {
        id: 'act:new-pitch',
        group: '快捷动作',
        title: '+ 新建立项深度评估',
        subtitle: '顺着聊几句，定个最多亏多少，然后全员开聊',
        keywords: '新建 立项 评估 pitch',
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
          group: '快捷动作',
          title: '全网找资料和真实案例',
          subtitle: '/ground · 拉取实时外部证据与正反商业案例',
          badge: '/ground',
          keywords: '全网 检索 补数 案例 ground',
          run: () => {
            onClose();
            onGround();
          },
        },
        {
          id: 'act:canvas',
          group: '快捷动作',
          title: '查看生意九宫格',
          subtitle: '/canvas · 白话 9 格体检，查哪格有漏洞',
          badge: '/canvas',
          keywords: '商业模式 九宫格 画布 体检 canvas bmc',
          run: () => {
            onClose();
            onOpenCanvas();
          },
        },
      );
      if (hasCashflow) {
        list.push({
          id: 'act:ledger',
          group: '快捷动作',
          title: '查看税后现金流账本',
          subtitle: '/ledger · 12 个月三态现金流与假设滑块',
          badge: '/ledger',
          keywords: '现金流 账本 财务 沙盘 ledger',
          run: () => {
            onClose();
            onOpenLedger();
          },
        });
      }
      list.push({
        id: 'act:orcad',
        group: '快捷动作',
        title: '挂进我的待办清单',
        subtitle: '等你拍板的事，记到清单里',
        badge: '/orcad',
        keywords: 'orcad 同步 门禁 底座 sync 待办',
        run: () => {
          onClose();
          onSyncOrcad();
        },
      });
      if (hasVerdict) {
        list.push({
          id: 'act:export',
          group: '快捷动作',
          title: '导出这次讨论（.md）',
          subtitle: '含生意九宫格、思路图和全部依据',
          badge: '/export',
          keywords: '导出 报告 markdown export',
          run: () => {
            onClose();
            onExport();
          },
        });
      }
    }

    const needsYou = deriveNeedsYouItems(sessions, currentSnapshot, acknowledgedNeedsYou);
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
      const short = distillShortTitle(s.premise?.text ? `假设：${s.premise.text}` : s.idea, 26);
      list.push({
        id: `sess:${s.id}`,
        group: '待你拍板与历史会话',
        title: isFork ? `↳ ${short}` : short,
        subtitle: ny ? ny.reason : s.id === currentId ? '当前所在会话' : '切换至此会话',
        badge: ny ? '待拍板' : s.mode === 'open_inquiry' ? '开放' : undefined,
        keywords: `${s.idea} ${s.premise?.text ?? ''} ${ny?.reason ?? ''}`,
        run: () => {
          onClose();
          onOpenSession(s.id);
        },
      });
    }

    const candidates = buildMentionCandidates(seats, bindings);
    for (const c of candidates) {
      list.push({
        id: `seat:${c.id}`,
        group: '群内专家直达',
        title: `@点名：${c.label}`,
        subtitle: c.isAll ? '让所有顾问都说一句' : `在底部输入框预填 @${c.label} 并聚焦`,
        badge: c.badge,
        keywords: `@ ${c.label} ${c.id} ${c.aliases.join(' ')}`,
        run: () => {
          onClose();
          onMentionSeat(c.label);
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

  // 按分组渲染并保留全局索引以便键盘高亮同步
  const groups: Array<{ name: PaletteItem['group']; rows: Array<{ item: PaletteItem; globalIdx: number }> }> = [];
  const groupMap = new Map<PaletteItem['group'], Array<{ item: PaletteItem; globalIdx: number }>>();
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
        aria-label="快速跳转与命令面板"
      >
        <div className="orca-jump-search">
          <SearchIcon width={15} height={15} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="找会话、找工具，或 @ 某位顾问…"
            aria-label="快速跳转搜索"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <kbd className="orca-jump-esc">Esc</kbd>
        </div>
        <div className="orca-jump-body" role="listbox" aria-label="快捷结果列表">
          {groups.length === 0 ? (
            <div className="orca-jump-empty">没有匹配项，试试输入「新建」「九宫格」或专家名</div>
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
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
}
