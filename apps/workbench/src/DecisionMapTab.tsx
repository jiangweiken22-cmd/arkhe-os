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
import { useAppPrefs } from './i18n';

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
  onSelectBranch?(sessionId: string): void;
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

const STANCE_LABELS_ZH: Record<HumanStance, string> = {
  support: '支持',
  conditional: '有条件',
  oppose: '反对',
  watch: '先观望',
};

const STANCE_LABELS_EN: Record<HumanStance, string> = {
  support: 'Support',
  conditional: 'Conditional',
  oppose: 'Oppose',
  watch: 'Wait',
};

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
  onSelectBranch,
  onSupplement,
  onExcerpt,
  onAddHumanOpinion,
  onRemoveHumanOpinion,
}: DecisionMapTabProps) {
  const { isEn, t } = useAppPrefs();
  const stanceLabels = isEn ? STANCE_LABELS_EN : STANCE_LABELS_ZH;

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

  const inferredDimension = focusedBranch ?? inferDimensionFromText(note);
  const targetDim = inferredDimension === 'overall' ? 'demand' : inferredDimension;
  const targetTitle = mapData.branches.find((b) => b.id === targetDim)?.title ?? t('需求与客户', 'Demand & customers');

  const handleSubmitOpinion = async () => {
    if (!note.trim() || saving) return;
    setSaving(true);
    try {
      const ok = await onAddHumanOpinion({
        author: author.trim() || t('队友', 'Teammate'),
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
      <div className="dmap-subswitch" role="tablist" aria-label={t('脑图与画布视图切换', 'Map and canvas views')}>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'mindmap'}
          className={`dmap-sub-btn${subView === 'mindmap' ? ' on' : ''}`}
          onClick={() => setSubView('mindmap')}
        >
          {t('交锋脑图', 'Decision map')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'canvas'}
          className={`dmap-sub-btn${subView === 'canvas' ? ' on' : ''}`}
          onClick={() => setSubView('canvas')}
        >
          {t('九宫格体检画布', '9-box grid')}
          <span className="tab-badge num">{bmc.cells.length}</span>
          {bmc.conflicts.length > 0 && (
            <span className="tab-badge warn num" title={t('有两格前后对不上', 'Two boxes conflict')}>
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
          {t('多方案并排比一比', 'Compare options')}
        </button>
      </div>

      {forkDraft && onFork && (
        <div className="m34-fork-box" role="region" aria-label={t('从当前节点开平行分支', 'Branch from this point')}>
          <div className="meta">
            {t(`从「${forkDraft.label}」换个设想试试：`, `Try a different assumption from "${forkDraft.label}":`)}
          </div>
          <input
            type="text"
            className="rp-input"
            maxLength={400}
            aria-label={t('平行分支新设想', 'New branch assumption')}
            placeholder={t('写下想改的前提或设想…', 'Write the assumption you want to change…')}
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
              {t('开平行分支', 'Create branch')}
            </button>
            <button type="button" className="btn ghost rp-btn-sm" onClick={() => setForkDraft(null)}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {subView === 'compare' ? (
        <ComparePanel
          sessionId={resolvedSessionId}
          onFork={onFork}
          onSelectBranch={onSelectBranch}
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
          <div className="dmap-toolbar">
            <button
              type="button"
              className="btn ghost rp-btn-sm"
              aria-expanded={formOpen}
              onClick={() => setFormOpen((v) => !v)}
            >
              <PlusIcon width={13} height={13} />
              <span>{t('记一笔队友/合伙人看法（盲投对照）', 'Log a teammate view')}</span>
            </button>
            <button type="button" className="rp-link-btn" onClick={handleCopyMermaid}>
              {mermaidCopied ? t('已复制 Mermaid', 'Copied Mermaid') : t('复制 Mermaid', 'Copy Mermaid')}
            </button>
            {onFork && (
              <button
                type="button"
                className="rp-link-btn"
                onClick={() =>
                  openNodeFork(
                    t('当前议题', 'Current topic'),
                    t(`围绕「${shortText(mapData.rootTitle, 36)}」换一个做法：`, `Try a different angle on "${shortText(mapData.rootTitle, 36)}": `),
                  )
                }
              >
                {t('↳ 换个设想试试', '↳ Try a new angle')}
              </button>
            )}
            {mapData.conflictCount > 0 && (
              <span className="dmap-conflict-pill num">
                {t(`⚡ ${mapData.conflictCount} 处三方分歧焦点`, `⚡ ${mapData.conflictCount} split points`)}
              </span>
            )}
          </div>

          {formOpen && (
            <div className="dmap-human-form">
              <div className="meta">
                {t(
                  '先记下真人团队的直觉判断，系统会自动与 AI 顾问和模拟客户对照找分歧：',
                  'Log your team gut call first — we compare it against advisors and simulated buyers:',
                )}
              </div>
              <div className="dmap-stance-group" role="radiogroup" aria-label={t('立场选择', 'Stance')}>
                {FORM_STANCES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={stance === s}
                    className={`capsule-btn${stance === s ? ' on' : ''}`}
                    onClick={() => setStance(s)}
                  >
                    {stanceLabels[s]}
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="rp-input"
                maxLength={160}
                aria-label={t('一句话看法', 'One-line reason')}
                placeholder={t('一句话写下他最看重或最担心的理由…', 'One line on what they care about or worry about most…')}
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
                aria-label={t('队友或合伙人姓名', 'Teammate name')}
                placeholder={t('（可选）姓名，不填默认记为“队友”', 'Optional name (defaults to Teammate)')}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
              <div className="meta">
                {t(`维度不用选，系统自动归入「${targetTitle}」`, `Auto-filed under "${targetTitle}"`)}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn primary rp-btn-sm"
                  disabled={!note.trim() || saving}
                  onClick={() => void handleSubmitOpinion()}
                >
                  {saving ? t('保存中…', 'Saving…') : t('记入对照', 'Save')}
                </button>
                <button type="button" className="btn ghost rp-btn-sm" onClick={() => setFormOpen(false)}>
                  {t('取消', 'Cancel')}
                </button>
              </div>
            </div>
          )}

          {humanOpinions.length > 0 && (
            <div className="dmap-human-chips">
              {humanOpinions.map((op) => (
                <div className="dmap-human-chip" key={op.id}>
                  <span className={`stance ${op.stance === 'support' ? 's-support' : op.stance === 'oppose' ? 's-oppose' : 's-conditional'}`}>
                    {stanceLabels[op.stance]}
                  </span>
                  <span className="dmap-human-text">
                    <b>{op.author}</b>：{op.note}
                  </span>
                  <button
                    type="button"
                    className="dmap-chip-del"
                    aria-label={t(`移除 ${op.author} 的看法`, `Remove ${op.author}'s note`)}
                    onClick={() => onRemoveHumanOpinion(op.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rp-chart-box dmap-svg-box">
            <div className="rp-chart-head">
              <span className="h">{t('决策地图总览', 'Decision map overview')}</span>
              <span className="meta">{t('点击分支聚焦 · 点击节点回溯原话', 'Click branch to focus · Click node for quote')}</span>
            </div>
            <svg className="dmap-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('交互式决策脑图', 'Interactive decision map')}>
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
                  {t('当前议题', 'Current topic')}
                </text>
                <text x={rootX + 10} y={rootY + 40} className="dmap-svg-root-title">
                  {shortText(mapData.rootTitle, 11)}
                </text>
              </g>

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
                    aria-label={t(
                      `${branch.title}，${totalItems} 条观点${branch.conflict ? '，存在三方分歧焦点' : ''}`,
                      `${branch.title}, ${totalItems} points${branch.conflict ? ', split opinions' : ''}`,
                    )}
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
                      {branch.conflict ? t('⚡ 分歧焦点', '⚡ Split view') : t(`${totalItems} 条依据`, `${totalItems} points`)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {preRunDimensions && (
            <div className="dmap-prerun-tree" aria-label={t('追问期实时决策知识图', 'Live topic map')}>
              <div className="rp-group-title">{t('实时生长的决策知识图（追问期）', 'Growing map (while clarifying)')}</div>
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
                              onClick={() =>
                                openNodeFork(
                                  dim.label,
                                  t(
                                    `换个设想：如果「${shortText(child.label, 60)}」改变，会怎样？`,
                                    `What if "${shortText(child.label, 60)}" changes?`,
                                  ),
                                )
                              }
                            >
                              {t('↳ 换个设想试试', '↳ Try a new angle')}
                            </button>
                          )}
                          {onExcerpt && (
                            <button
                              type="button"
                              className="excerpt-btn"
                              onClick={() => onExcerpt(dim.label, child.label)}
                            >
                              {t('摘录进笔记', 'Save to notes')}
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
  const { isEn, t } = useAppPrefs();
  const stanceLabels = isEn ? STANCE_LABELS_EN : STANCE_LABELS_ZH;
  const count = branch.nodes.length + (branch.audienceNote ? 1 : 0) + branch.humanNotes.length;

  return (
    <div className={`dmap-branch${branch.conflict ? ' conflict' : ''}${focused ? ' focused' : ''}`}>
      <button type="button" className="dmap-branch-head" aria-expanded={open} onClick={onToggle}>
        <span className={`rp-chev${open ? ' open' : ''}`}>
          <ChevronRightIcon />
        </span>
        <span className="dmap-branch-name">{branch.title}</span>
        {branch.conflict && <span className="dmap-conflict-badge">{t('⚡ 三方分歧焦点', '⚡ Split view')}</span>}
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
                onClick={() =>
                  onNodeFork(
                    branch.title,
                    t(`在「${branch.title}」上换个设想：`, `Try a different assumption on "${branch.title}": `),
                  )
                }
              >
                {t('↳ 换个设想试试', '↳ Try a new angle')}
              </button>
            </div>
          )}

          {branch.nodes.length === 0 && !branch.audienceNote && branch.humanNotes.length === 0 && (
            <div className="meta">{t('该维度暂无顾问发言', 'No advisor notes in this area yet')}</div>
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
              ? t('一票叫停', 'Blocked')
              : node.stance === 'support'
                ? t('支持', 'Support')
                : node.stance === 'oppose'
                  ? t('反对', 'Oppose')
                  : t('有条件', 'Conditional');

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
                    <div className="dmap-node-flip">
                      {t('改口条件：', 'Would change mind if: ')}
                      {shortText(node.flipCondition, 46)}
                    </div>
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
                              ? t(`假设成立：${node.flipCondition}`, `Suppose this holds: ${node.flipCondition}`)
                              : t(
                                  `针对「${node.seatLabel}」提到的「${shortText(node.claim, 48)}」，换个做法：`,
                                  `Different approach to "${shortText(node.claim, 48)}": `,
                                ),
                            node.flipCondition ? 'flip' : 'assumption',
                            node.seat,
                          )
                        }
                      >
                        {t('↳ 换个设想试试', '↳ Try a new angle')}
                      </button>
                    )}
                    {onExcerpt && (
                      <button
                        type="button"
                        className="excerpt-btn"
                        onClick={() => onExcerpt(node.seatLabel, node.claim)}
                      >
                        {t('摘录', 'Clip')}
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
                          t(
                            `针对「${node.seatLabel}」的观点「${shortText(node.claim, 48)}」，换个设想：`,
                            `Different angle on "${shortText(node.claim, 48)}": `,
                          ),
                          'assumption',
                          node.seat,
                        )
                      }
                    >
                      {t('↳ 换个设想试试', '↳ Try a new angle')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {branch.audienceNote && (
            <div className="dmap-party-row audience">
              <span className="dmap-party-tag">{t('模拟客户', 'Simulated buyers')}</span>
              <span>{branch.audienceNote.summary}</span>
              {onFork && onNodeFork && (
                <button
                  type="button"
                  className="excerpt-btn"
                  onClick={() =>
                    onNodeFork(
                      t('模拟客户反馈', 'Buyer feedback'),
                      t(
                        `按买家反馈调整方案：${shortText(branch.audienceNote!.summary, 60)}`,
                        `Adjust plan for buyer feedback: ${shortText(branch.audienceNote!.summary, 60)}`,
                      ),
                    )
                  }
                >
                  {t('↳ 换个设想试试', '↳ Try a new angle')}
                </button>
              )}
            </div>
          )}

          {branch.humanNotes.map((h) => (
            <div className="dmap-party-row human" key={h.id}>
              <span className="dmap-party-tag">{t(`团队真人 · ${h.author}`, `Teammate · ${h.author}`)}</span>
              <span className={`stance ${h.stance === 'support' ? 's-support' : h.stance === 'oppose' ? 's-oppose' : 's-conditional'}`}>
                {stanceLabels[h.stance]}
              </span>
              <span>{h.note}</span>
              {onFork && onNodeFork && (
                <button
                  type="button"
                  className="excerpt-btn"
                  onClick={() =>
                    onNodeFork(
                      t(`队友「${h.author}」`, `Teammate ${h.author}`),
                      t(
                        `按「${h.author}」的看法调整设想：${shortText(h.note, 60)}`,
                        `Adjust plan for ${h.author}'s view: ${shortText(h.note, 60)}`,
                      ),
                    )
                  }
                >
                  {t('↳ 换个设想试试', '↳ Try a new angle')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
