import { useState } from 'react';
import type { DecisionDimensionId, DecisionMapBranch, DecisionMapData, HumanOpinion, HumanStance } from './m18Types';
import { ChevronRightIcon, PlusIcon } from './icons';
import { RichText } from './RichText';

export interface DecisionMapTabProps {
  mapData: DecisionMapData;
  humanOpinions: readonly HumanOpinion[];
  onOpenSeat(utteranceId: string): void;
  onAddHumanOpinion(payload: {
    author: string;
    stance: HumanStance;
    note: string;
    dimension?: DecisionDimensionId | 'overall';
  }): Promise<boolean>;
  onRemoveHumanOpinion(id: string): void;
}

const STANCE_LABELS: Record<HumanStance, string> = {
  support: '支持',
  oppose: '反对',
  watch: '先观望',
};

const DIMENSION_OPTIONS: Array<{ value: DecisionDimensionId | 'overall'; label: string }> = [
  { value: 'overall', label: '整体判断（归入需求与客户）' },
  { value: 'demand', label: '需求与客户' },
  { value: 'finance', label: '算账与定价' },
  { value: 'risk', label: '风险与合规' },
  { value: 'execution', label: '团队与执行' },
];

function stanceColor(stance: HumanStance | null, conflict: boolean): string {
  if (conflict) return 'var(--v-watch)';
  if (stance === 'support') return 'var(--v-go)';
  if (stance === 'oppose') return 'var(--v-veto)';
  if (stance === 'watch') return 'var(--v-watch)';
  return 'var(--fg-3)';
}

function shortText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function DecisionMapTab({
  mapData,
  humanOpinions,
  onOpenSeat,
  onAddHumanOpinion,
  onRemoveHumanOpinion,
}: DecisionMapTabProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [author, setAuthor] = useState('');
  const [stance, setStance] = useState<HumanStance>('oppose');
  const [dimension, setDimension] = useState<DecisionDimensionId | 'overall'>('demand');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [focusedBranch, setFocusedBranch] = useState<DecisionDimensionId | null>(null);

  const toggleBranch = (id: DecisionDimensionId) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSubmitOpinion = async () => {
    if (!author.trim() || !note.trim() || saving) return;
    setSaving(true);
    try {
      const ok = await onAddHumanOpinion({
        author: author.trim(),
        stance,
        note: note.trim(),
        dimension,
      });
      if (ok) {
        setAuthor('');
        setNote('');
        setFormOpen(false);
        const targetDim = dimension === 'overall' ? 'demand' : dimension;
        setCollapsed((prev) => ({ ...prev, [targetDim]: false }));
        setFocusedBranch(targetDim);
      }
    } finally {
      setSaving(false);
    }
  };

  const activeBranches = mapData.branches;
  const W = 372;
  const H = 204;
  const rootX = 8;
  const rootY = 74;
  const rootW = 120;
  const rootH = 56;
  const branchX = 186;
  const branchW = 178;
  const branchH = 38;
  const branchYs = [12, 60, 108, 156];

  return (
    <div className="rp-dmap">
      {/* 顶部：三方盲投对照入口 + 分歧焦点汇总 */}
      <div className="dmap-toolbar">
        <button
          type="button"
          className="btn ghost rp-btn-sm"
          aria-expanded={formOpen}
          onClick={() => setFormOpen((v) => !v)}
        >
          <PlusIcon width={13} height={13} />
          <span>记一笔队友/合伙人看法（盲投对照）</span>
        </button>
        {mapData.conflictCount > 0 && (
          <span className="dmap-conflict-pill num">⚡ {mapData.conflictCount} 处三方分歧焦点</span>
        )}
      </div>

      {formOpen && (
        <div className="dmap-human-form">
          <div className="meta">先记下真人团队的直觉判断，系统会自动与 AI 顾问和模拟客户对照找分歧：</div>
          <div className="dmap-form-row">
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              aria-label="队友或合伙人姓名"
              placeholder="姓名（如：合伙人老周）"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
            />
            <select
              className="rp-input dmap-dim-select"
              aria-label="对照维度"
              value={dimension}
              onChange={(e) => setDimension(e.target.value as DecisionDimensionId | 'overall')}
            >
              {DIMENSION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="dmap-stance-group" role="radiogroup" aria-label="立场选择">
            {(['support', 'oppose', 'watch'] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={stance === s}
                className={`capsule-btn${stance === s ? ' on' : ''}`}
                onClick={() => setStance(s)}
              >
                {STANCE_LABELS[s]}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="rp-input"
            maxLength={160}
            aria-label="一句话看法"
            placeholder="一句话写下他最看重或最担心的理由…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && author.trim() && note.trim()) {
                e.preventDefault();
                void handleSubmitOpinion();
              }
            }}
          />
          <div className="row">
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={!author.trim() || !note.trim() || saving}
              onClick={() => void handleSubmitOpinion()}
            >
              {saving ? '保存中…' : '记入对照'}
            </button>
            <button type="button" className="btn ghost rp-btn-sm" onClick={() => setFormOpen(false)}>
              取消
            </button>
          </div>
        </div>
      )}

      {humanOpinions.length > 0 && (
        <div className="dmap-human-chips">
          {humanOpinions.map((op) => (
            <div className="dmap-human-chip" key={op.id}>
              <span className={`stance ${op.stance === 'support' ? 's-support' : op.stance === 'oppose' ? 's-oppose' : 's-conditional'}`}>
                {STANCE_LABELS[op.stance]}
              </span>
              <span className="dmap-human-text">
                <b>{op.author}</b>：{op.note}
              </span>
              <button
                type="button"
                className="dmap-chip-del"
                aria-label={`移除 ${op.author} 的看法`}
                onClick={() => onRemoveHumanOpinion(op.id)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 纯手写交互式 SVG 决策脑图总览 */}
      <div className="rp-chart-box dmap-svg-box">
        <div className="rp-chart-head">
          <span className="h">决策地图总览</span>
          <span className="meta">点击分支聚焦 · 点击节点回溯原话</span>
        </div>
        <svg className="dmap-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="交互式决策脑图">
          {/* 中心连线 */}
          {activeBranches.map((branch, idx) => {
            const y2 = (branchYs[idx] ?? 12) + branchH / 2;
            const x1 = rootX + rootW;
            const y1 = rootY + rootH / 2;
            const midX = (x1 + branchX) / 2;
            const stroke = branch.conflict ? 'var(--v-watch)' : 'var(--line-strong)';
            return (
              <path
                key={`edge:${branch.id}`}
                d={`M${x1},${y1} C${midX},${y1} ${midX},${y2} ${branchX},${y2}`}
                fill="none"
                stroke={stroke}
                strokeWidth={branch.conflict ? 1.8 : 1.2}
                strokeDasharray={branch.conflict ? '4 2' : undefined}
              />
            );
          })}

          {/* 根节点 */}
          <g>
            <rect
              x={rootX}
              y={rootY}
              width={rootW}
              height={rootH}
              rx={8}
              fill="var(--bg-sunken)"
              stroke="var(--line-strong)"
              strokeWidth={1.2}
            />
            <text x={rootX + 10} y={rootY + 22} className="dmap-svg-root-label">
              当前议题
            </text>
            <text x={rootX + 10} y={rootY + 40} className="dmap-svg-root-title">
              {shortText(mapData.rootTitle, 11)}
            </text>
          </g>

          {/* 四大思考维度分支节点 */}
          {activeBranches.map((branch, idx) => {
            const by = branchYs[idx] ?? 12;
            const isSelected = focusedBranch === branch.id;
            const dotColor = stanceColor(branch.aiStance, branch.conflict);
            const totalItems = branch.nodes.length + (branch.audienceNote ? 1 : 0) + branch.humanNotes.length;
            return (
              <g
                key={branch.id}
                className="dmap-svg-branch"
                role="button"
                tabIndex={0}
                aria-label={`${branch.title}，${totalItems} 条观点${branch.conflict ? '，存在三方分歧焦点' : ''}`}
                onClick={() => {
                  setFocusedBranch(branch.id);
                  setCollapsed((prev) => ({ ...prev, [branch.id]: false }));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFocusedBranch(branch.id);
                    setCollapsed((prev) => ({ ...prev, [branch.id]: false }));
                  }
                }}
              >
                <rect
                  x={branchX}
                  y={by}
                  width={branchW}
                  height={branchH}
                  rx={6}
                  fill={isSelected ? 'var(--accent-soft)' : 'var(--bg-raised)'}
                  stroke={branch.conflict ? 'var(--v-watch)' : isSelected ? 'var(--accent)' : 'var(--line-strong)'}
                  strokeWidth={branch.conflict || isSelected ? 1.5 : 1}
                />
                <circle cx={branchX + 12} cy={by + branchH / 2} r={4} fill={dotColor} />
                <text x={branchX + 23} y={by + 16} className="dmap-svg-branch-title">
                  {branch.title}
                </text>
                <text x={branchX + 23} y={by + 30} className="dmap-svg-branch-meta num">
                  {branch.conflict ? '⚡ 分歧焦点' : `${totalItems} 条依据`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 可展开/折叠的结构化分支树 */}
      <div className="dmap-branches">
        {activeBranches.map((branch) => (
          <BranchCard
            key={branch.id}
            branch={branch}
            open={!collapsed[branch.id]}
            focused={focusedBranch === branch.id}
            onToggle={() => toggleBranch(branch.id)}
            onOpenSeat={onOpenSeat}
          />
        ))}
      </div>
    </div>
  );
}

function BranchCard({
  branch,
  open,
  focused,
  onToggle,
  onOpenSeat,
}: {
  branch: DecisionMapBranch;
  open: boolean;
  focused: boolean;
  onToggle(): void;
  onOpenSeat(utteranceId: string): void;
}) {
  const count = branch.nodes.length + (branch.audienceNote ? 1 : 0) + branch.humanNotes.length;
  return (
    <div className={`dmap-branch${branch.conflict ? ' conflict' : ''}${focused ? ' focused' : ''}`}>
      <button type="button" className="dmap-branch-head" aria-expanded={open} onClick={onToggle}>
        <span className={`rp-chev${open ? ' open' : ''}`}>
          <ChevronRightIcon />
        </span>
        <span className="dmap-branch-name">{branch.title}</span>
        {branch.conflict && <span className="dmap-conflict-badge">⚡ 三方分歧焦点</span>}
        <span className="meta num">{count}</span>
      </button>

      {open && (
        <div className="dmap-branch-body">
          {branch.conflict && branch.conflictSummary && (
            <div className="dmap-conflict-note">⚡ {branch.conflictSummary}</div>
          )}

          {branch.nodes.length === 0 && !branch.audienceNote && branch.humanNotes.length === 0 && (
            <div className="meta">该维度暂无顾问发言</div>
          )}

          {branch.nodes.map((node) => {
            const stanceCls = node.veto
              ? 's-veto'
              : node.stance === 'support'
                ? 's-support'
                : node.stance === 'oppose'
                  ? 's-oppose'
                  : 's-conditional';
            const stanceTxt = node.veto
              ? '一票叫停'
              : node.stance === 'support'
                ? '支持'
                : node.stance === 'oppose'
                  ? '反对'
                  : '有条件';

            return node.utteranceId ? (
              <button
                key={node.id}
                type="button"
                className="dmap-node-btn"
                onClick={() => onOpenSeat(node.utteranceId!)}
              >
                <div className="dmap-node-top">
                  <b>{node.seatLabel}</b>
                  <span className={`stance ${stanceCls}`}>{stanceTxt}</span>
                </div>
                <div className="dmap-node-claim">
                  <RichText text={node.claim} />
                </div>
                {node.flipCondition && (
                  <div className="dmap-node-flip">改口条件：{shortText(node.flipCondition, 46)}</div>
                )}
              </button>
            ) : (
              <div key={node.id} className="dmap-node-btn static">
                <div className="dmap-node-top">
                  <b>{node.seatLabel}</b>
                  <span className={`stance ${stanceCls}`}>{stanceTxt}</span>
                </div>
                <div className="dmap-node-claim">
                  <RichText text={node.claim} />
                </div>
              </div>
            );
          })}

          {branch.audienceNote && (
            <div className="dmap-party-row audience">
              <span className="dmap-party-tag">模拟客户</span>
              <span>{branch.audienceNote.summary}</span>
            </div>
          )}

          {branch.humanNotes.map((h) => (
            <div className="dmap-party-row human" key={h.id}>
              <span className="dmap-party-tag">团队真人 · {h.author}</span>
              <span className={`stance ${h.stance === 'support' ? 's-support' : h.stance === 'oppose' ? 's-oppose' : 's-conditional'}`}>
                {STANCE_LABELS[h.stance]}
              </span>
              <span>{h.note}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
