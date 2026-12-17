import { useEffect, useState } from 'react';
import type { DecisionMap as SharedDecisionMap, ForkPremise, SeatId } from '@arkhe/shared-contracts';
import type { DecisionDimensionId, DecisionMapBranch, DecisionMapData, HumanOpinion, HumanStance } from './m18Types';
import type { BmcNineGridDiagnosis } from './bmcCanvas';
import { buildMermaidMindmap, buildNodeForkPremise, inferDimensionFromText } from './decisionMap';
import { CanvasView } from './CanvasView';
import { ComparePanel } from './ComparePanel';
import { ChevronRightIcon, PlusIcon } from './icons';
import { RichText } from './RichText';
import { readSessionId } from './sessionHash';

export interface DecisionMapTabProps {
  mapData: DecisionMapData;
  serverMap?: SharedDecisionMap | null;
  bmc: BmcNineGridDiagnosis;
  preferredSubView?: 'mindmap' | 'canvas' | 'compare';
  preferredSubViewTick?: number;
  sessionId?: string | null;
  humanOpinions: readonly HumanOpinion[];
  onOpenSeat(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onSupplement?(promptText: string): void;
  onExcerpt?(label: string, text: string): void;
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
  conditional: '有条件',
  oppose: '反对',
  watch: '先观望',
};

/** 记一笔队友看法只放这 3 个立场按钮（与后端 support / conditional / oppose 一一对应）。 */
const FORM_STANCES = ['support', 'conditional', 'oppose'] as const;

function stanceColor(stance: HumanStance | null, conflict: boolean): string {
  if (conflict) return 'var(--v-watch)';
  if (stance === 'support') return 'var(--v-go)';
  if (stance === 'oppose') return 'var(--v-veto)';
  if (stance === 'conditional' || stance === 'watch') return 'var(--v-watch)';
  return 'var(--fg-3)';
}

function shortText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function DecisionMapTab({
  mapData,
  serverMap = null,
  bmc,
  preferredSubView = 'mindmap',
  preferredSubViewTick = 0,
  sessionId,
  humanOpinions,
  onOpenSeat,
  onFork,
  onSupplement,
  onExcerpt,
  onAddHumanOpinion,
  onRemoveHumanOpinion,
}: DecisionMapTabProps) {
  const [subView, setSubView] = useState<'mindmap' | 'canvas' | 'compare'>(preferredSubView);
  useEffect(() => {
    if (preferredSubViewTick > 0) setSubView(preferredSubView);
  }, [preferredSubView, preferredSubViewTick]);
  const [forkDraft, setForkDraft] = useState<{ label: string; text: string; kind: 'assumption' | 'flip'; fromSeat?: SeatId } | null>(null);
  const resolvedSessionId = sessionId ?? readSessionId();

  const openNodeFork = (label: string, defaultText: string, kind: 'assumption' | 'flip' = 'assumption', fromSeat?: SeatId) => {
    setForkDraft({ label, text: defaultText, kind, fromSeat });
  };

  const submitNodeFork = () => {
    if (!forkDraft || !forkDraft.text.trim() || !onFork) return;
    onFork(buildNodeForkPremise({ text: forkDraft.text, kind: forkDraft.kind, fromSeat: forkDraft.fromSeat }));
    setForkDraft(null);
  };
  const [mermaidCopied, setMermaidCopied] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [author, setAuthor] = useState('');
  const [stance, setStance] = useState<HumanStance>('oppose');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [focusedBranch, setFocusedBranch] = useState<DecisionDimensionId | null>(null);

  const toggleBranch = (id: DecisionDimensionId) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  /** 维度不用选：优先用当前选中的脑图分支，否则按这句话里的关键词自动推断。 */
  const inferredDimension = focusedBranch ?? inferDimensionFromText(note);
  const targetDim = inferredDimension === 'overall' ? 'demand' : inferredDimension;
  const targetTitle = mapData.branches.find((b) => b.id === targetDim)?.title ?? '需求与客户';

  const handleSubmitOpinion = async () => {
    if (!note.trim() || saving) return;
    setSaving(true);
    try {
      const ok = await onAddHumanOpinion({
        author: author.trim() || '队友',
        stance,
        note: note.trim(),
        dimension: inferredDimension,
      });
      if (ok) {
        setAuthor('');
        setNote('');
        setFormOpen(false);
        setCollapsed((prev) => ({ ...prev, [targetDim]: false }));
        setFocusedBranch(targetDim);
      }
    } finally {
      setSaving(false);
    }
  };

  const activeBranches = mapData.branches;
  const hasUtteranceNodes = activeBranches.some((b) => b.nodes.length > 0);
  const preRunDimensions = !hasUtteranceNodes && serverMap?.root?.children?.length ? serverMap.root.children : null;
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

  const handleCopyMermaid = () => {
    const code = serverMap?.mermaid || buildMermaidMindmap(mapData);
    void navigator.clipboard?.writeText(code).then(() => {
      setMermaidCopied(true);
      setTimeout(() => setMermaidCopied(false), 1600);
    });
  };

  return (
    <div className="rp-dmap">
      {/* 顶部分段切换：交锋脑图 | 九宫格体检画布 */}
      <div className="dmap-subswitch" role="tablist" aria-label="脑图与画布视图切换">
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'mindmap'}
          className={`dmap-sub-btn${subView === 'mindmap' ? ' on' : ''}`}
          onClick={() => setSubView('mindmap')}
        >
          交锋脑图
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'canvas'}
          className={`dmap-sub-btn${subView === 'canvas' ? ' on' : ''}`}
          onClick={() => setSubView('canvas')}
        >
          九宫格体检画布
          <span className="tab-badge num">{bmc.cells.length}</span>
          {bmc.conflicts.length > 0 && (
            <span className="tab-badge warn num" title="有两格前后对不上">
              ⚡{bmc.conflicts.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'compare'}
          className={`dmap-sub-btn${subView === 'compare' ? ' on' : ''}`}
          onClick={() => setSubView('compare')}
        >
          多方案并排比一比
        </button>
      </div>

      {forkDraft && onFork && (
        <div className="m34-fork-box" role="region" aria-label="从当前节点开平行分支">
          <div className="meta">从「{forkDraft.label}」换个设想试试：</div>
          <input
            type="text"
            className="rp-input"
            maxLength={400}
            aria-label="平行分支新设想"
            placeholder="写下想改的前提或设想…"
            value={forkDraft.text}
            onChange={(e) => setForkDraft((prev) => (prev ? { ...prev, text: e.target.value } : prev))}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && forkDraft.text.trim()) {
                e.preventDefault();
                submitNodeFork();
              } else if (e.key === 'Escape') {
                setForkDraft(null);
              }
            }}
          />
          <div className="row">
            <button type="button" className="btn primary rp-btn-sm" disabled={!forkDraft.text.trim()} onClick={submitNodeFork}>
              开平行分支
            </button>
            <button type="button" className="btn ghost rp-btn-sm" onClick={() => setForkDraft(null)}>
              取消
            </button>
          </div>
        </div>
      )}

      {subView === 'compare' ? (
        <ComparePanel
          sessionId={resolvedSessionId}
          onFork={onFork}
        />
      ) : subView === 'canvas' ? (
        <CanvasView
          bmc={bmc}
          onOpenSeat={onOpenSeat}
          onFork={onFork}
          onSupplement={onSupplement}
          onExcerpt={onExcerpt}
        />
      ) : (
        <>
      {/* 顶部：三方盲投对照入口 + 复制 Mermaid + 分歧焦点汇总 */}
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
        <button type="button" className="rp-link-btn" onClick={handleCopyMermaid}>
          {mermaidCopied ? '已复制 Mermaid' : '复制 Mermaid'}
        </button>
        {onFork && (
          <button
            type="button"
            className="rp-link-btn"
            onClick={() => openNodeFork('当前议题', `围绕「${shortText(mapData.rootTitle, 36)}」换一个做法：`)}
          >
            ↳ 换个设想试试
          </button>
        )}
        {mapData.conflictCount > 0 && (
          <span className="dmap-conflict-pill num">⚡ {mapData.conflictCount} 处三方分歧焦点</span>
        )}
      </div>

      {formOpen && (
        <div className="dmap-human-form">
          <div className="meta">先记下真人团队的直觉判断，系统会自动与 AI 顾问和模拟客户对照找分歧：</div>
          <div className="dmap-stance-group" role="radiogroup" aria-label="立场选择">
            {FORM_STANCES.map((s) => (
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
              if (e.key === 'Enter' && note.trim()) {
                e.preventDefault();
                void handleSubmitOpinion();
              }
            }}
          />
          <input
            type="text"
            className="rp-input"
            maxLength={24}
            aria-label="队友或合伙人姓名"
            placeholder="（可选）姓名，不填默认记为“队友”"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
          />
          <div className="meta">维度不用选，系统自动归入「{targetTitle}」</div>
          <div className="row">
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={!note.trim() || saving}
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

      {/* Co-STORM 追问阶段实时生长的知识图谱分支 */}
      {preRunDimensions && (
        <div className="dmap-prerun-tree" aria-label="追问期实时决策知识图">
          <div className="rp-group-title">实时生长的决策知识图（追问期）</div>
          {preRunDimensions.map((dim) => (
            <div key={dim.id} className={`dmap-branch${dim.alignment === 'split' ? ' conflict' : ''}`}>
              <div className="dmap-branch-head">
                <span className="dmap-branch-name">{dim.label}</span>
                <span className="meta num">{dim.children.length}</span>
              </div>
              <div className="dmap-branch-body">
                {dim.children.map((child) => (
                  <div key={child.id} className="dmap-node-btn static">
                    <div className="dmap-node-claim">{child.label}</div>
                    <div className="dmap-node-actions">
                      {onFork && (
                        <button
                          type="button"
                          className="excerpt-btn"
                          onClick={() => openNodeFork(dim.label, `换个设想：如果「${shortText(child.label, 60)}」改变，会怎样？`)}
                        >
                          ↳ 换个设想试试
                        </button>
                      )}
                      {onExcerpt && (
                        <button
                          type="button"
                          className="excerpt-btn"
                          onClick={() => onExcerpt(dim.label, child.label)}
                        >
                          摘录进笔记
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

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
            onFork={onFork}
            onNodeFork={openNodeFork}
            onExcerpt={onExcerpt}
          />
        ))}
      </div>
        </>
      )}
    </div>
  );
}

function BranchCard({
  branch,
  open,
  focused,
  onToggle,
  onOpenSeat,
  onFork,
  onNodeFork,
  onExcerpt,
}: {
  branch: DecisionMapBranch;
  open: boolean;
  focused: boolean;
  onToggle(): void;
  onOpenSeat(utteranceId: string): void;
  onFork?(premise: ForkPremise): void;
  onNodeFork?(label: string, defaultText: string, kind?: 'assumption' | 'flip', fromSeat?: SeatId): void;
  onExcerpt?(label: string, text: string): void;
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

          {onFork && onNodeFork && (
            <div className="dmap-node-actions">
              <button
                type="button"
                className="excerpt-btn"
                onClick={() => onNodeFork(branch.title, `在「${branch.title}」上换个设想：`)}
              >
                ↳ 换个设想试试
              </button>
            </div>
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
              <div key={node.id} className="dmap-node-wrap">
                <button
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
                {(onFork || onExcerpt) && (
                  <div className="dmap-node-actions">
                    {onFork && onNodeFork && (
                      <button
                        type="button"
                        className="excerpt-btn"
                        onClick={() =>
                          onNodeFork(
                            node.seatLabel,
                            node.flipCondition
                              ? `假设成立：${node.flipCondition}`
                              : `针对「${node.seatLabel}」提到的「${shortText(node.claim, 48)}」，换个做法：`,
                            node.flipCondition ? 'flip' : 'assumption',
                            node.seat,
                          )
                        }
                      >
                        ↳ 换个设想试试
                      </button>
                    )}
                    {onExcerpt && (
                      <button
                        type="button"
                        className="excerpt-btn"
                        onClick={() => onExcerpt(node.seatLabel, node.claim)}
                      >
                        摘录
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div key={node.id} className="dmap-node-btn static">
                <div className="dmap-node-top">
                  <b>{node.seatLabel}</b>
                  <span className={`stance ${stanceCls}`}>{stanceTxt}</span>
                </div>
                <div className="dmap-node-claim">
                  <RichText text={node.claim} />
                </div>
                {onFork && onNodeFork && (
                  <div className="dmap-node-actions">
                    <button
                      type="button"
                      className="excerpt-btn"
                      onClick={() =>
                        onNodeFork(
                          node.seatLabel,
                          `针对「${node.seatLabel}」的观点「${shortText(node.claim, 48)}」，换个设想：`,
                          'assumption',
                          node.seat,
                        )
                      }
                    >
                      ↳ 换个设想试试
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {branch.audienceNote && (
            <div className="dmap-party-row audience">
              <span className="dmap-party-tag">模拟客户</span>
              <span>{branch.audienceNote.summary}</span>
              {onFork && onNodeFork && (
                <button
                  type="button"
                  className="excerpt-btn"
                  onClick={() => onNodeFork('模拟客户反馈', `按买家反馈调整方案：${shortText(branch.audienceNote!.summary, 60)}`)}
                >
                  ↳ 换个设想试试
                </button>
              )}
            </div>
          )}

          {branch.humanNotes.map((h) => (
            <div className="dmap-party-row human" key={h.id}>
              <span className="dmap-party-tag">团队真人 · {h.author}</span>
              <span className={`stance ${h.stance === 'support' ? 's-support' : h.stance === 'oppose' ? 's-oppose' : 's-conditional'}`}>
                {STANCE_LABELS[h.stance]}
              </span>
              <span>{h.note}</span>
              {onFork && onNodeFork && (
                <button
                  type="button"
                  className="excerpt-btn"
                  onClick={() => onNodeFork(`队友「${h.author}」`, `按「${h.author}」的看法调整设想：${shortText(h.note, 60)}`)}
                >
                  ↳ 换个设想试试
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
