import { useMemo, useState } from 'react';
import type { CashflowProjection, InquiryKind } from '@arkhe/shared-contracts';
import { formatCny } from './format';
import {
  computeAllThinkingTools,
  MOAT_PLAIN_LABELS,
  pickPrimaryToolId,
  simulateNegotiationReply,
  THINKING_TOOLS,
  type FeatureBucket,
  type SingleLedgerState,
  type ThinkingToolId,
} from './thinkingTools';

export interface ThinkingToolsPanelProps {
  idea: string;
  kind?: InquiryKind | null;
  ledger: SingleLedgerState;
  onLedgerChange(updater: (prev: SingleLedgerState) => SingleLedgerState): void;
  baseCashflow?: CashflowProjection | null;
  onOpenBmcCanvas?(): void;
}

const FEATURE_BUCKET_LABELS: Record<FeatureBucket, string> = {
  must_have: '没有会骂人',
  better_more: '越多越好',
  delighter: '有了才惊喜',
  cut_now: '现在先砍掉',
};

/**
 * M3.2 12 个跨工具实时联动小工具（Opus §2.3 & §三 渐进披露）：
 * - 默认只亮 1 个当前最合用的工具，其余 11 个收在「还有 11 个小工具 ›」按钮后
 * - 改一处价格/账期/概率/功能，全部工具与 12 个月现金流同步重算
 * - 学术方法出处一律折叠在「查看背后依据」（data-audit-detail）
 */
export function ThinkingToolsPanel({
  idea,
  kind = null,
  ledger,
  onLedgerChange,
  baseCashflow = null,
  onOpenBmcCanvas,
}: ThinkingToolsPanelProps) {
  const recommendedId = useMemo(
    () => pickPrimaryToolId(idea, kind, Boolean(baseCashflow)),
    [idea, kind, baseCashflow],
  );
  const [selectedId, setSelectedId] = useState<ThinkingToolId | null>(null);
  const [showAllTools, setShowAllTools] = useState(false);
  const [negDraft, setNegDraft] = useState('');

  const activeId = selectedId ?? recommendedId;
  const activeMeta = THINKING_TOOLS.find((t) => t.id === activeId) ?? THINKING_TOOLS[0];
  const computed = useMemo(
    () => computeAllThinkingTools(ledger, baseCashflow),
    [ledger, baseCashflow],
  );

  const patchLedger = (patch: Partial<SingleLedgerState>) => {
    onLedgerChange((prev) => ({ ...prev, ...patch }));
  };

  const handleSendNegotiation = () => {
    const line = negDraft.trim();
    if (!line) return;
    const reply = simulateNegotiationReply(line, ledger);
    onLedgerChange((prev) => ({
      ...prev,
      negotiationHistory: [
        ...prev.negotiationHistory,
        {
          id: `neg-${Date.now()}`,
          userLine: line,
          counterLine: reply.counterLine,
          riskHint: reply.riskHint,
        },
      ],
    }));
    setNegDraft('');
  };

  const handleUndoNegotiation = () => {
    onLedgerChange((prev) => ({
      ...prev,
      negotiationHistory: prev.negotiationHistory.slice(0, -1),
    }));
  };

  const renderToolBody = () => {
    switch (activeId) {
      case 'ev_tree':
        return (
          <div className="tt-body">
            <div className="tt-pill-row">
              <span className={`tt-tag ${computed.evTree.decisionKindLabel === '退不回来的大决定' ? 'warn' : 'ok'}`}>
                {computed.evTree.decisionKindLabel}
              </span>
              <span className="tt-meta num">
                留出安全余量后成算约 {computed.evTree.adjustedProbPct}%
              </span>
            </div>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>你觉得做成的把握</span>
                <b className="num">{ledger.successProbPct}%</b>
              </div>
              <input
                type="range"
                min={10}
                max={90}
                step={5}
                value={ledger.successProbPct}
                onChange={(e) => patchLedger({ successProbPct: Number(e.target.value) })}
              />
            </label>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>单客价格</span>
                <b className="num">{formatCny(ledger.unitPriceCny)}</b>
              </div>
              <input
                type="range"
                min={20}
                max={2000}
                step={10}
                value={ledger.unitPriceCny}
                onChange={(e) => patchLedger({ unitPriceCny: Number(e.target.value) })}
              />
            </label>
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>平均能赚</span>
                <strong className="num">{formatCny(computed.evTree.expectedValueCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>做顺一年赚</span>
                <strong className="num">{formatCny(computed.evTree.upsideAnnualNetCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>做砸最多亏</span>
                <strong className="num">{formatCny(computed.evTree.downsideLossCny)}</strong>
              </div>
            </div>
            <p className="tt-hint">{computed.evTree.verdictHint}</p>
          </div>
        );

      case 'seven_hats': {
        const cur = computed.sevenSteps[ledger.sevenStepIndex] ?? computed.sevenSteps[0];
        return (
          <div className="tt-body">
            <div className="tt-steps-bar">
              {computed.sevenSteps.map((st, idx) => (
                <button
                  key={st.label}
                  type="button"
                  className={`tt-step-chip${idx === ledger.sevenStepIndex ? ' on' : ''}`}
                  onClick={() => patchLedger({ sevenStepIndex: idx })}
                >
                  {idx + 1}. {st.label}
                </button>
              ))}
            </div>
            <div className="tt-focus-card">
              <div className="tt-focus-title">第 {cur.step} 步：{cur.label}</div>
              <p className="tt-meta">{cur.prompt}</p>
              <p className="tt-live-text">{cur.livePoint}</p>
              <div className="tt-row-end">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={ledger.sevenStepIndex <= 0}
                  onClick={() => patchLedger({ sevenStepIndex: Math.max(0, ledger.sevenStepIndex - 1) })}
                >
                  上一步
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={ledger.sevenStepIndex >= computed.sevenSteps.length - 1}
                  onClick={() => patchLedger({ sevenStepIndex: Math.min(computed.sevenSteps.length - 1, ledger.sevenStepIndex + 1) })}
                >
                  下一个角度
                </button>
              </div>
            </div>
          </div>
        );
      }

      case 'ccc_cash':
        return (
          <div className="tt-body">
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>客户多久给你回款</span>
                <b className="num">{ledger.receivableDays} 天</b>
              </div>
              <input
                type="range"
                min={0}
                max={120}
                step={5}
                value={ledger.receivableDays}
                onChange={(e) => patchLedger({ receivableDays: Number(e.target.value) })}
              />
            </label>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>货压在手里的天数</span>
                <b className="num">{ledger.inventoryDays} 天</b>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                value={ledger.inventoryDays}
                onChange={(e) => patchLedger({ inventoryDays: Number(e.target.value) })}
              />
            </label>
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>供应商给你的账期</span>
                <b className="num">{ledger.payableDays} 天</b>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                value={ledger.payableDays}
                onChange={(e) => patchLedger({ payableDays: Number(e.target.value) })}
              />
            </label>
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>需要垫钱周期</span>
                <strong className="num">{computed.cashCycle.cycleDays} 天</strong>
              </div>
              <div className="tt-kpi">
                <span>大约要准备周转金</span>
                <strong className="num">{formatCny(computed.cashCycle.workingCapitalGapCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>现金最低点</span>
                <strong className="num">
                  {computed.cashCycle.worstCashMonth ? `第 ${computed.cashCycle.worstCashMonth} 月` : '—'}
                </strong>
              </div>
            </div>
            <p className="tt-hint">{computed.cashCycle.warning}</p>
          </div>
        );

      case 'slicing_pie':
        return (
          <div className="tt-body">
            <div className="tt-partner-list">
              {ledger.partners.map((pt, idx) => {
                const split = computed.partnerSplit.find((s) => s.id === pt.id);
                return (
                  <div className="tt-partner-row" key={pt.id}>
                    <div className="tt-partner-top">
                      <strong>{pt.name}</strong>
                      <span className="tt-share num">{split?.sharePct ?? 0}%</span>
                    </div>
                    <div className="tt-inline-inputs">
                      <label>
                        <span>出钱（元）</span>
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          value={pt.cashCny}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            onLedgerChange((prev) => ({
                              ...prev,
                              partners: prev.partners.map((p, i) => (i === idx ? { ...p, cashCny: val } : p)),
                            }));
                          }}
                        />
                      </label>
                      <label>
                        <span>每月出力（小时）</span>
                        <input
                          type="number"
                          min={0}
                          max={300}
                          step={10}
                          value={pt.monthlyHours}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            onLedgerChange((prev) => ({
                              ...prev,
                              partners: prev.partners.map((p, i) => (i === idx ? { ...p, monthlyHours: val } : p)),
                            }));
                          }}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="tt-hint">真金白银按 2 倍风险折算，出力按市场时薪折算，谁中途退出也算得清清楚楚。</p>
          </div>
        );

      case 'pre_mortem':
        return (
          <div className="tt-body">
            <div className="tt-quad-grid">
              {computed.preMortemQuadrants.map((q) => (
                <div className={`tt-quad risk-${q.riskLevel}`} key={q.title}>
                  <div className="tt-quad-title">{q.title}</div>
                  <p>{q.reason}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 'kano':
        return (
          <div className="tt-body">
            <div className="tt-feature-list">
              {ledger.features.map((f) => (
                <div className="tt-feature-row" key={f.id}>
                  <div className="tt-feature-main">
                    <span>{f.name}</span>
                    <span className="tt-meta num">{formatCny(f.devCostCny)}</span>
                  </div>
                  <select
                    aria-label={`${f.name} 分类`}
                    value={f.bucket}
                    onChange={(e) => {
                      const bucket = e.target.value as FeatureBucket;
                      onLedgerChange((prev) => ({
                        ...prev,
                        features: prev.features.map((item) => (item.id === f.id ? { ...item, bucket } : item)),
                      }));
                    }}
                  >
                    {(Object.keys(FEATURE_BUCKET_LABELS) as FeatureBucket[]).map((b) => (
                      <option key={b} value={b}>
                        {FEATURE_BUCKET_LABELS[b]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <p className="tt-hint num">
              先砍掉 {computed.kanoSummary.cutCount} 项，能省下 {formatCny(computed.kanoSummary.savedCostCny)}，启动投入降到{' '}
              {formatCny(computed.kanoSummary.effectiveInvestCny)}（已同步到全部算账工具）。
            </p>
          </div>
        );

      case 'seven_powers':
        return (
          <div className="tt-body">
            <div className="tt-check-list">
              {MOAT_PLAIN_LABELS.map((label, idx) => (
                <label className="tt-check-row" key={label}>
                  <input
                    type="checkbox"
                    checked={ledger.moatFlags[idx]}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      onLedgerChange((prev) => {
                        const next = [...prev.moatFlags] as SingleLedgerState['moatFlags'];
                        next[idx] = checked;
                        return { ...prev, moatFlags: next };
                      });
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="tt-hint">
              占了 <b className="num">{computed.moatSummary.checkedCount}/7</b> 条：{computed.moatSummary.verdict}
            </p>
          </div>
        );

      case 'ansoff':
        return (
          <div className="tt-body">
            <div className="tt-check-list">
              <label className="tt-check-row">
                <input
                  type="checkbox"
                  checked={ledger.jumpFlags.newCustomer}
                  onChange={(e) =>
                    patchLedger({ jumpFlags: { ...ledger.jumpFlags, newCustomer: e.target.checked } })
                  }
                />
                <span>换了一批全新的客户（之前没打过交道）</span>
              </label>
              <label className="tt-check-row">
                <input
                  type="checkbox"
                  checked={ledger.jumpFlags.newProduct}
                  onChange={(e) =>
                    patchLedger({ jumpFlags: { ...ledger.jumpFlags, newProduct: e.target.checked } })
                  }
                />
                <span>换了一套全新的产品或服务（之前没做过）</span>
              </label>
              <label className="tt-check-row">
                <input
                  type="checkbox"
                  checked={ledger.jumpFlags.newRegion}
                  onChange={(e) =>
                    patchLedger({ jumpFlags: { ...ledger.jumpFlags, newRegion: e.target.checked } })
                  }
                />
                <span>换了一个全新的地方或渠道（比如跨城或卖到国外）</span>
              </label>
            </div>
            <div className="tt-focus-card">
              <div className="tt-focus-title">{computed.jumpSummary.riskLabel}</div>
              <p className="tt-hint">{computed.jumpSummary.advice}</p>
            </div>
          </div>
        );

      case 'bmc':
        return (
          <div className="tt-body">
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>每单毛利</span>
                <strong className="num">{formatCny(ledger.unitPriceCny - ledger.unitCostCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>月固定开销</span>
                <strong className="num">{formatCny(ledger.monthlyFixedCostCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>停手底线</span>
                <strong className="num">{formatCny(ledger.stopLossCny)}</strong>
              </div>
            </div>
            <p className="tt-hint">九个格子有任何一格说不清楚，就先别急着砸钱。</p>
            {onOpenBmcCanvas && (
              <button type="button" className="btn ghost" onClick={onOpenBmcCanvas}>
                打开完整生意九宫格 →
              </button>
            )}
          </div>
        );

      case 'negotiation':
        return (
          <div className="tt-body">
            <div className="tt-neg-log">
              {ledger.negotiationHistory.length === 0 ? (
                <p className="tt-meta">
                  还没有练习记录。先在下面写一句你准备跟客户、房东或合伙人说的话，练到不心虚为止。
                </p>
              ) : (
                ledger.negotiationHistory.map((turn) => (
                  <div className="tt-neg-turn" key={turn.id}>
                    <div className="tt-neg-you">你说：{turn.userLine}</div>
                    <div className="tt-neg-them">对方分身：{turn.counterLine}</div>
                    <div className="tt-neg-tip">提醒：{turn.riskHint}</div>
                  </div>
                ))
              )}
            </div>
            <div className="tt-neg-input">
              <input
                type="text"
                value={negDraft}
                placeholder="试着先开一句条件，比如：首单先付 50% 定金…"
                onChange={(e) => setNegDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSendNegotiation();
                  }
                }}
              />
              <button type="button" className="btn primary" onClick={handleSendNegotiation}>
                说这句
              </button>
              {ledger.negotiationHistory.length > 0 && (
                <button type="button" className="btn ghost" onClick={handleUndoNegotiation}>
                  退回重说
                </button>
              )}
            </div>
          </div>
        );

      case 'base_zero':
        return (
          <div className="tt-body">
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>守好老本行，一年大概能赚</span>
                <b className="num">{formatCny(ledger.keepCurrentAnnualProfitCny)}</b>
              </div>
              <input
                type="range"
                min={0}
                max={600_000}
                step={10_000}
                value={ledger.keepCurrentAnnualProfitCny}
                onChange={(e) => patchLedger({ keepCurrentAnnualProfitCny: Number(e.target.value) })}
              />
            </label>
            <div className="tt-kpi-grid">
              <div className="tt-kpi">
                <span>做这件新事</span>
                <strong className="num">{formatCny(computed.keepCurrentCompare.doNewAnnualCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>守好老本行</span>
                <strong className="num">{formatCny(computed.keepCurrentCompare.keepOldAnnualCny)}</strong>
              </div>
              <div className="tt-kpi">
                <span>里外里差额</span>
                <strong className="num">{formatCny(computed.keepCurrentCompare.incrementalDiffCny)}</strong>
              </div>
            </div>
            <p className="tt-hint">
              {computed.keepCurrentCompare.worthSwitching
                ? '账面上比守老本行多赚，值得拿小钱试水验证。'
                : '账面上还不如把精力放在老本行里，除非你能把新事的毛利或单量再拉高一档。'}
            </p>
          </div>
        );

      case 'calibration':
        return (
          <div className="tt-body">
            <label className="tt-slider">
              <div className="tt-slider-head">
                <span>自动安全余量（防自己太乐观）</span>
                <b className="num">{ledger.optimismMarginPct}%</b>
              </div>
              <input
                type="range"
                min={0}
                max={35}
                step={5}
                value={ledger.optimismMarginPct}
                onChange={(e) => patchLedger({ optimismMarginPct: Number(e.target.value) })}
              />
            </label>
            <div className="tt-focus-card">
              <div className="tt-focus-title num">
                你估 {computed.calibrationNote.rawProbPct}% → 留余量后按 {computed.calibrationNote.adjustedProbPct}% 算账
              </div>
              <p className="tt-hint">{computed.calibrationNote.plainHint}</p>
            </div>
          </div>
        );
    }
  };

  return (
    <section className="tt-panel" aria-label="思考小工具">
      <div className="tt-card">
        <div className="tt-card-head">
          <div>
            <h3 className="tt-title">{activeMeta.title}</h3>
            <p className="tt-sub">{activeMeta.subtitle}</p>
          </div>
          {activeId === recommendedId && <span className="tt-rec-badge">此刻最合用</span>}
        </div>

        {renderToolBody()}

        <details className="tt-origin" data-audit-detail="true">
          <summary>查看背后依据</summary>
          <p className="tt-origin-note">下面是给较真的人看的原始数据和方法出处</p>
          <p className="tt-origin-method">（{activeMeta.methodOrigin}）</p>
        </details>
      </div>

      <div className="tt-more-wrap">
        <button
          type="button"
          className="tt-more-btn"
          aria-expanded={showAllTools}
          onClick={() => setShowAllTools((v) => !v)}
        >
          {showAllTools ? '收起其余小工具' : '还有 11 个小工具 ›'}
        </button>

        {showAllTools && (
          <div className="tt-grid" role="list" aria-label="全部思考小工具">
            {THINKING_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className={`tt-grid-item${tool.id === activeId ? ' active' : ''}`}
                onClick={() => {
                  setSelectedId(tool.id);
                  setShowAllTools(false);
                }}
              >
                <span className="tt-grid-title">{tool.title}</span>
                <span className="tt-grid-sub">{tool.subtitle}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
