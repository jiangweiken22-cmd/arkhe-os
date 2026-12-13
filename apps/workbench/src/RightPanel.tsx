import type { ReactNode } from 'react';
import {
  CORE_SEATS,
  isGuestSeat,
  type AudienceDraft,
  type AudiencePanelSummary,
  type CashflowProjection,
  type ModelChannelBinding,
  type PurchaseIntent,
  type SeatId,
  type SeatSpec,
  type SeatUtterance,
} from '@arkhe/shared-contracts';
import type { NoteEntry, ProcessItem, SeatEntry, Thread, VerdictItem } from './thread';
import { computeCashflowSummary, formatAxisCny } from './cashflow';
import { copy, regimeName, seatName } from './shellCopy';
import { formatCny, formatMonthDay, formatMonthDayOf, formatSeconds } from './format';
import { toServerSeatModels } from './seatModels';
import { ChevronLeftIcon, CloseIcon } from './icons';
import { RichText } from './RichText';

export type RightPanelTab = 'seats' | 'ledger' | 'audience' | 'audit';

export interface SeatDetailView {
  kind: 'seat';
  utterance: SeatUtterance<SeatId>;
  latencyMs: number | null;
  tokens: number | null;
  degradedFrom: string | null;
  /** 这个席位被打回重写的各次原因原文（保留技术原文供审计），按先后顺序 */
  rejects: string[][];
}

export interface RightPanelProps {
  open: boolean;
  overlay: boolean;
  activeTab: RightPanelTab;
  onTabChange(tab: RightPanelTab): void;
  onClose(): void;
  detail: SeatDetailView | null;
  onBackFromDetail(): void;
  onOpenSeat(utteranceId: string): void;
  onExport(): void;
  exporting: boolean;
  seats: readonly SeatSpec[];
  bindings: readonly ModelChannelBinding[];
  thread: Thread | null;
  audienceDraft?: AudienceDraft | null;
  calibrationOverride?: { k: number; n: number } | null;
  /** Commit 3 可选扩展：未开跑班子配置或校准入口 */
  seatsConfigSlot?: ReactNode;
  audienceFooterSlot?: ReactNode;
}

const TAB_LABELS: Record<RightPanelTab, string> = {
  seats: '席位',
  ledger: '账本',
  audience: '人群',
  audit: '审计',
};

const INTENT_LABELS: Record<PurchaseIntent, string> = {
  certain: '肯定买',
  probable: '大概率买',
  maybe: '看情况',
  unlikely: '不太会买',
  never: '不会买',
};

const DEEP_DIVE_GROUP_LABELS = {
  oppose: '最反对',
  hesitant: '犹豫中',
  instant_buy: '秒买',
} as const;

const CREDIBILITY_LABELS = {
  high: '高可信',
  medium: '中可信',
  low: '低可信',
} as const;

export function getAvailableTabs(thread: Thread | null): RightPanelTab[] {
  if (!thread) return [];
  const verdict = thread.items.find((i): i is VerdictItem => i.kind === 'verdict');
  const audience = thread.audience ?? verdict?.order.audience ?? null;
  const tabs: RightPanelTab[] = ['seats'];
  if (verdict?.order.cashflow != null) tabs.push('ledger');
  if (audience != null) tabs.push('audience');
  if (verdict != null) tabs.push('audit');
  return tabs;
}

export function RightPanel({
  open,
  overlay,
  activeTab,
  onTabChange,
  onClose,
  detail,
  onBackFromDetail,
  onOpenSeat,
  onExport,
  exporting,
  seats,
  bindings,
  thread,
  audienceDraft,
  calibrationOverride,
  seatsConfigSlot,
  audienceFooterSlot,
}: RightPanelProps) {
  const verdict = thread?.items.find((i): i is VerdictItem => i.kind === 'verdict') ?? null;
  const process = thread?.items.find((i): i is ProcessItem => i.kind === 'process') ?? null;
  const rawAudience = thread?.audience ?? verdict?.order.audience ?? null;
  const audience =
    rawAudience && calibrationOverride
      ? {
          ...rawAudience,
          willingness: {
            ...rawAudience.willingness,
            k: calibrationOverride.k,
            calibrationN: calibrationOverride.n,
            calibratedLabel: `已用真实数据校准 ${calibrationOverride.n} 次`,
          },
        }
      : rawAudience;
  const cashflow = verdict?.order.cashflow ?? null;
  const tabs = getAvailableTabs(thread);
  const effectiveTab: RightPanelTab = tabs.includes(activeTab) ? activeTab : (tabs[0] ?? 'seats');

  const seatSpec = detail ? seats.find((s) => s.id === detail.utterance.seat) : undefined;
  const detailTitle = detail ? seatName(detail.utterance.seat, seats) : '';

  return (
    <aside
      className={`drawer right-panel${open ? '' : ' closed'}${overlay ? ' is-overlay' : ''}`}
      aria-label="上下文面板"
      aria-hidden={!open}
    >
      <div className="d-grab" />
      {detail ? (
        <div className="d-head rp-detail-head">
          <button
            className="rp-back"
            type="button"
            onClick={onBackFromDetail}
            aria-label="返回页签"
          >
            <ChevronLeftIcon />
            <span>返回</span>
          </button>
          <span className="t">{detailTitle}</span>
          <button className="icon-btn" type="button" aria-label={copy.drawer.close} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
      ) : (
        <div className="rp-tabs" role="tablist" aria-label="右侧面板页签">
          <div className="rp-tab-list">
            {tabs.map((tab) => {
              const selected = tab === effectiveTab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  data-tab={tab}
                  aria-selected={selected}
                  className={`rp-tab${selected ? ' on' : ''}`}
                  onClick={() => onTabChange(tab)}
                >
                  {TAB_LABELS[tab]}
                </button>
              );
            })}
          </div>
          <button className="icon-btn" type="button" aria-label="收起右侧栏（⌘.）" title="收起右侧栏（⌘.）" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
      )}

      <div className="d-body rp-body">
        {detail ? (
          <SeatDetailContent view={detail} seatSpec={seatSpec} />
        ) : effectiveTab === 'seats' ? (
          <SeatsTab
            process={process}
            verdict={verdict}
            seats={seats}
            bindings={bindings}
            onOpenSeat={onOpenSeat}
            configSlot={seatsConfigSlot}
          />
        ) : effectiveTab === 'ledger' && cashflow ? (
          <LedgerTab cashflow={cashflow} />
        ) : effectiveTab === 'audience' && audience ? (
          <AudienceTab panel={audience} draft={audienceDraft ?? null} footerSlot={audienceFooterSlot} />
        ) : effectiveTab === 'audit' && verdict ? (
          <AuditTab item={verdict} process={process} seats={seats} onExport={onExport} exporting={exporting} />
        ) : null}
      </div>
    </aside>
  );
}

function SeatDetailContent({ view, seatSpec }: { view: SeatDetailView; seatSpec?: SeatSpec }) {
  const u = view.utterance;
  return (
    <>
      <div className="row">
        {u.veto ? (
          <span className="stance s-veto">{copy.process.veto}</span>
        ) : (
          <span className={`stance s-${u.stance}`}>{copy.process.stance[u.stance]}</span>
        )}
        <span className="meta">{copy.drawer.round(u.round, u.attempt + 1)}</span>
        {seatSpec?.persona?.simulatedDisclaimer && (
          <span className="rp-disclaimer-tag">风格模拟，非本人观点</span>
        )}
      </div>
      <p className="claimfull">
        <RichText text={u.claim} />
      </p>
      {u.veto && (
        <>
          <h3 className="h">{copy.drawer.vetoReason}</h3>
          <div className="flipbox">
            <RichText text={u.veto.reason} />
          </div>
        </>
      )}
      {u.evidence.length > 0 && (
        <>
          <h3 className="h">{copy.drawer.evidence}</h3>
          <ol>
            {u.evidence.map((e, i) => (
              <li key={i}>
                <RichText text={e} />
              </li>
            ))}
          </ol>
        </>
      )}
      {u.flipCondition && (
        <>
          <h3 className="h">{copy.drawer.flip}</h3>
          <div className="flipbox">
            <RichText text={u.flipCondition} />
          </div>
        </>
      )}
      <dl className="kv">
        <dt>{copy.drawer.confidence}</dt>
        <dd className="num">{Math.round(u.confidence * 100)}%</dd>
        <dt>{copy.drawer.model}</dt>
        <dd>{u.model}</dd>
        <dt>{copy.drawer.channel}</dt>
        <dd>{u.channel}</dd>
        <dt>{copy.drawer.latency}</dt>
        <dd className="num">
          {view.latencyMs !== null ? formatSeconds(view.latencyMs) : '—'}
          {view.tokens !== null ? ` · ${copy.drawer.tokens(view.tokens)}` : ''}
        </dd>
        {view.degradedFrom && (
          <>
            <dt>{copy.drawer.degraded}</dt>
            <dd>{copy.drawer.degradedNote(view.degradedFrom, u.channel)}</dd>
          </>
        )}
        {view.rejects.map((reasons, i) => (
          <Row key={i} label={copy.drawer.note}>
            {copy.drawer.gateNote(i + 1, reasons.join('；'))}
          </Row>
        ))}
        {u.veto && <Row label={copy.drawer.ruleIds}>{u.veto.ruleIds.join('、')}</Row>}
      </dl>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function SeatsTab({
  process,
  verdict,
  seats,
  bindings,
  onOpenSeat,
  configSlot,
}: {
  process: ProcessItem | null;
  verdict: VerdictItem | null;
  seats: readonly SeatSpec[];
  bindings: readonly ModelChannelBinding[];
  onOpenSeat(utteranceId: string): void;
  configSlot?: ReactNode;
}) {
  if (!process && configSlot) {
    return <>{configSlot}</>;
  }

  const latestRow = new Map<SeatId, SeatEntry>();
  const rewriteCounts = new Map<SeatId, number>();
  if (process) {
    for (const entry of process.entries) {
      if (entry.type === 'seat') {
        latestRow.set(entry.seat, entry);
      } else if (entry.code === 'rewrite' && entry.seat) {
        rewriteCounts.set(entry.seat, (rewriteCounts.get(entry.seat) ?? 0) + 1);
      }
    }
  }

  const channelModelBySeat = new Map<SeatId, string>();
  if (verdict) {
    for (const c of verdict.audit.channels) {
      channelModelBySeat.set(c.seat, c.model);
    }
  }
  const serverModels = toServerSeatModels(bindings);

  const specById = new Map<SeatId, SeatSpec>();
  for (const s of seats) specById.set(s.id, s);

  const guestIds: SeatId[] = [];
  for (const s of seats) {
    if (isGuestSeat(s.id) && !guestIds.includes(s.id)) guestIds.push(s.id);
  }
  for (const id of latestRow.keys()) {
    if (isGuestSeat(id) && !guestIds.includes(id)) guestIds.push(id);
  }

  const resolveModel = (id: SeatId): string => {
    const row = latestRow.get(id);
    if (row?.utterance?.model) return row.utterance.model;
    const ch = channelModelBySeat.get(id);
    if (ch) return ch;
    const specModel = specById.get(id)?.model?.primaryModel;
    if (specModel) return specModel;
    if (id in serverModels) return serverModels[id as keyof typeof serverModels]?.primaryModel ?? 'claude-opus-5-5';
    return 'claude-opus-5-5';
  };

  const renderSeatRow = (id: SeatId) => {
    const row = latestRow.get(id);
    const u = row?.utterance ?? null;
    const rewrites = rewriteCounts.get(id) ?? 0;
    const spec = specById.get(id);
    const model = resolveModel(id);
    const speaking = row?.status === 'running' || row?.status === 'rewriting';

    const tag = u ? (
      u.veto ? (
        <span className="stance s-veto">{copy.process.veto}</span>
      ) : (
        <span className={`stance s-${u.stance}`}>{copy.process.stance[u.stance]}</span>
      )
    ) : speaking ? (
      <span className="dots" aria-label={copy.process.speaking}>
        <i />
        <i />
        <i />
      </span>
    ) : row?.status === 'waiting' ? (
      <span className="stance s-none">{copy.process.waiting}</span>
    ) : row?.status === 'absent' ? (
      <span className="stance s-none">缺席</span>
    ) : (
      <span className="stance s-none">—</span>
    );

    const content = (
      <>
        <span className="rp-seat-name">
          <span className="rp-seat-title">{seatName(id, seats)}</span>
          {rewrites > 0 && (
            <span className="rp-rewrite-tag" title={`曾被打回重写 ${rewrites} 次`}>
              重写×{rewrites}
            </span>
          )}
        </span>
        {tag}
        <span className="rp-seat-model" title={model}>
          {model}
        </span>
      </>
    );

    return (
      <div key={id} className="rp-seat-wrap">
        {u ? (
          <button type="button" className="rp-seat-row clickable" onClick={() => onOpenSeat(u.id)}>
            {content}
          </button>
        ) : (
          <div className="rp-seat-row">{content}</div>
        )}
        {spec?.persona?.simulatedDisclaimer && (
          <div className="rp-seat-sub">风格模拟，非本人观点</div>
        )}
        {spec?.focus && <div className="rp-seat-sub">本场关注：{spec.focus}</div>}
      </div>
    );
  };

  return (
    <div className="rp-seats">
      <div className="rp-group-title">核心席位（{CORE_SEATS.length}）</div>
      <div className="rp-seat-list">{CORE_SEATS.map((id) => renderSeatRow(id))}</div>

      {guestIds.length > 0 && (
        <>
          <div className="rp-group-title rp-group-guest">列席（{guestIds.length}）</div>
          <div className="rp-seat-list">{guestIds.map((id) => renderSeatRow(id))}</div>
        </>
      )}

      {configSlot}
    </div>
  );
}

function LedgerTab({ cashflow }: { cashflow: CashflowProjection }) {
  const s = computeCashflowSummary(cashflow);
  const W = 372;
  const H = 196;
  const padL = 46;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (idx: number) => padL + (idx / 11) * plotW;
  const yOf = (val: number) => padT + ((s.yMax - val) / (s.yMax - s.yMin)) * plotH;

  const linePath = (arr: readonly number[]) =>
    arr.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

  const bandPath = [
    ...s.cumOptimistic.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`),
    ...[...s.cumPessimistic]
      .reverse()
      .map((v, ri) => {
        const i = 11 - ri;
        return `L${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`;
      }),
    'Z',
  ].join(' ');

  const zeroY = yOf(0);
  const stopY = s.stopLossCny > 0 ? yOf(-s.stopLossCny) : null;
  const xTicks = [0, 2, 5, 8, 11];
  const yTicks = [s.yMax, 0, s.yMin];
  const primaryBreachMonth = s.baseBreachMonth ?? s.pessimisticBreachMonth;
  const breachVal =
    s.baseBreachMonth !== null
      ? s.cumBase[s.baseBreachMonth - 1]
      : s.pessimisticBreachMonth !== null
        ? s.cumPessimistic[s.pessimisticBreachMonth - 1]
        : null;

  return (
    <div className="rp-ledger">
      <div className="rp-kpis">
        <div className="rp-kpi">
          <div className="n-label">12 月累计（基准）</div>
          <div className="rp-kpi-val num">{formatCny(s.baseTotal)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">最差回撤点</div>
          <div className={`rp-kpi-val num${s.worstDrawdown < 0 ? ' neg' : ''}`}>{formatCny(s.worstDrawdown)}</div>
        </div>
        <div className="rp-kpi">
          <div className="n-label">止损线</div>
          <div className="rp-kpi-val num">{formatCny(s.stopLossCny)}</div>
        </div>
      </div>

      <div className="rp-chart-box">
        <div className="rp-chart-head">
          <span className="h">12 个月累计税后净现金</span>
          {primaryBreachMonth !== null && (
            <span className="rp-breach-badge num">第 {primaryBreachMonth} 个月触及止损</span>
          )}
        </div>
        <svg className="ledger-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="12 个月累计税后净现金曲线图">
          {/* Y 轴参考刻度 */}
          {yTicks.map((val, idx) => (
            <text
              key={idx}
              x={padL - 6}
              y={yOf(val) + 3}
              textAnchor="end"
              className="ledger-axis num"
            >
              {formatAxisCny(val)}
            </text>
          ))}

          {/* 乐观—悲观区间色带 */}
          <path d={bandPath} className="ledger-band" />

          {/* y = 0 基线 */}
          <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} stroke="var(--line)" strokeWidth={1} />

          {/* 止损虚线 */}
          {stopY !== null && (
            <line
              x1={padL}
              x2={W - padR}
              y1={stopY}
              y2={stopY}
              stroke="var(--v-veto)"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
          )}

          {/* 乐观 / 悲观细边界线 */}
          <path d={linePath(s.cumOptimistic)} fill="none" stroke="var(--line-strong)" strokeWidth={1} />
          <path d={linePath(s.cumPessimistic)} fill="none" stroke="var(--line-strong)" strokeWidth={1} />

          {/* 基准累计实线 */}
          <path d={linePath(s.cumBase)} fill="none" stroke="var(--fg-1)" strokeWidth={1.5} />

          {/* 首次触及止损标记点 */}
          {primaryBreachMonth !== null && breachVal !== null && (
            <circle
              cx={xOf(primaryBreachMonth - 1)}
              cy={yOf(breachVal)}
              r={3.5}
              fill="var(--v-veto)"
            />
          )}

          {/* 横轴月份刻度 */}
          {xTicks.map((idx) => (
            <text
              key={idx}
              x={xOf(idx)}
              y={H - 6}
              textAnchor="middle"
              className="ledger-axis num"
            >
              {idx + 1}月
            </text>
          ))}
        </svg>

        <div className="rp-legend">
          <span>
            <i className="lg-band" />
            乐观–悲观区间
          </span>
          <span>
            <i className="lg-base" />
            基准累计
          </span>
          {s.stopLossCny > 0 && (
            <span>
              <i className="lg-stop" />
              止损线（-{formatCny(s.stopLossCny)}）
            </span>
          )}
        </div>
      </div>

      <h3 className="h">季度累计节点（基准 / 悲观）</h3>
      <table className="audit-table">
        <thead>
          <tr>
            <th>月份</th>
            <th>基准累计</th>
            <th>悲观累计</th>
          </tr>
        </thead>
        <tbody>
          {[2, 5, 8, 11].map((idx) => (
            <tr key={idx}>
              <td className="num">第 {idx + 1} 个月</td>
              <td className="num">{formatCny(s.cumBase[idx])}</td>
              <td className="num">{formatCny(s.cumPessimistic[idx])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AudienceTab({
  panel,
  draft,
  footerSlot,
}: {
  panel: AudiencePanelSummary;
  draft: AudienceDraft | null;
  footerSlot?: ReactNode;
}) {
  const lowPct = Math.round(panel.willingness.lower * 100);
  const highPct = Math.round(panel.willingness.upper * 100);
  const calLabel =
    panel.willingness.calibrationN > 0
      ? `已用真实数据校准 ${panel.willingness.calibrationN} 次`
      : panel.willingness.calibratedLabel || '经验初值（未校准）';

  const groups: Array<'oppose' | 'hesitant' | 'instant_buy'> = ['oppose', 'hesitant', 'instant_buy'];

  return (
    <div className="rp-audience">
      <div className="rp-notice">
        <span className="rp-notice-strong">{panel.label || '模拟，非实证'}</span>
        <span className="rp-notice-sep">·</span>
        <span className="num">{calLabel}</span>
      </div>

      <div className="rp-aud-card">
        <div className="rp-aud-row">
          <span className="n-label">折算购买意愿区间</span>
          <span className="rp-aud-range num">
            {lowPct}% – {highPct}%
          </span>
        </div>
        <div className="rp-bar-track" aria-label={`购买意愿区间 ${lowPct}% 到 ${highPct}%`}>
          <div
            className="rp-bar-fill"
            style={{
              left: `${Math.max(0, Math.min(100, lowPct))}%`,
              width: `${Math.max(2, Math.min(100 - lowPct, highPct - lowPct))}%`,
            }}
          />
        </div>
        <div className="meta num">
          样本 {panel.sampleSize} 人 · 目标人群 {panel.inMarketCount} 人 · 折算系数 k={panel.willingness.k.toFixed(2)}
        </div>
      </div>

      {draft && draft.segments.length > 0 && (
        <>
          <h3 className="h">人群分段占比</h3>
          <div className="rp-seg-list">
            {draft.segments.map((seg) => {
              const pct = Math.round(seg.share * 100);
              return (
                <div className="rp-seg-item" key={seg.id}>
                  <div className="rp-aud-row">
                    <span>
                      {seg.label}
                      {seg.estimated && <span className="rp-est-tag">估算</span>}
                    </span>
                    <span className="num meta">{pct}%</span>
                  </div>
                  <div className="rp-bar-track sm">
                    <div className="rp-bar-fill solid" style={{ left: 0, width: `${Math.min(100, pct)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {panel.priceRange && (
        <div className="rp-aud-card">
          <div className="n-label">可接受价格区间（Van Westendorp）</div>
          <div className="rp-price-grid num">
            <div>
              <span className="meta">偏便宜下限</span>
              <b>{formatCny(panel.priceRange.pmc)}</b>
            </div>
            <div>
              <span className="meta">最优价格点</span>
              <b>{formatCny(panel.priceRange.opp)}</b>
            </div>
            <div>
              <span className="meta">偏贵上限</span>
              <b>{formatCny(panel.priceRange.pme)}</b>
            </div>
          </div>
        </div>
      )}

      {panel.warnings.length > 0 && (
        <div className="rp-warnings">
          <div className="h">一致性黄牌提示</div>
          {panel.warnings.map((w, i) => (
            <div className="rp-warning-item" key={`${w.code}:${i}`}>
              {w.message}
            </div>
          ))}
        </div>
      )}

      {(panel.topTrustBlockers.length > 0 || panel.topAlternatives.length > 0) && (
        <dl className="kv">
          {panel.topTrustBlockers.length > 0 && (
            <Row label="主要顾虑">{panel.topTrustBlockers.slice(0, 3).join('、')}</Row>
          )}
          {panel.topAlternatives.length > 0 && (
            <Row label="现有替代">{panel.topAlternatives.slice(0, 3).join('、')}</Row>
          )}
        </dl>
      )}

      {panel.deepDives.length > 0 && (
        <>
          <h3 className="h">受访者深访引语（{panel.deepDives.length} 条）</h3>
          {groups.map((g) => {
            const list = panel.deepDives.filter((d) => d.group === g);
            if (!list.length) return null;
            return (
              <div className="rp-dd-group" key={g}>
                <div className="rp-group-title">{DEEP_DIVE_GROUP_LABELS[g]}</div>
                {list.map((d) => (
                  <div className="flipbox rp-quote" key={d.sampleId}>
                    <div className="meta">
                      {d.profile} · {INTENT_LABELS[d.intent]}
                    </div>
                    <div>“{d.reason}”</div>
                    {d.trustBlocker && <div className="meta">顾虑：{d.trustBlocker}</div>}
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}

      {panel.sources.length > 0 && (
        <>
          <h3 className="h">公开检索来源</h3>
          <ul className="rp-sources">
            {panel.sources.map((src, i) => {
              const safeHref = /^https?:\/\//i.test(src.url) ? src.url : undefined;
              return (
                <li key={i}>
                  <span className="rp-cred-tag">{CREDIBILITY_LABELS[src.credibility]}</span>
                  {safeHref ? (
                    <a href={safeHref} target="_blank" rel="noreferrer">
                      {src.title}
                    </a>
                  ) : (
                    <span>{src.title}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {panel.test48h && (
        <div className="flipbox">
          <div className="meta">48 小时最小验证建议</div>
          <div>{panel.test48h.action}</div>
          <div className="meta">观测指标：{panel.test48h.metric}</div>
        </div>
      )}

      {footerSlot}
    </div>
  );
}

function AuditTab({
  item,
  process,
  seats,
  onExport,
  exporting,
}: {
  item: VerdictItem;
  process: ProcessItem | null;
  seats: readonly SeatSpec[];
  onExport(): void;
  exporting: boolean;
}) {
  const { order, audit } = item;
  const q = order.quant;
  const earliest = order.predictions.length ? Math.min(...order.predictions.map((p) => p.dueAt)) : null;
  const rewriteNotes = (process?.entries.filter((e): e is NoteEntry => e.type === 'note' && e.code === 'rewrite') ?? []);

  return (
    <>
      <div className="rp-audit-actions">
        <span className="meta">
          复盘日：{formatMonthDay(order.reviewDates.t30)}、{formatMonthDay(order.reviewDates.t90)}
        </span>
        <button type="button" className="btn ghost" onClick={onExport} disabled={exporting}>
          {exporting ? copy.verdict.exporting : '导出 Markdown'}
        </button>
      </div>

      <h3 className="h">什么情况下结论会变（{audit.flipThresholds.length} 条）</h3>
      {audit.flipThresholds.map((f, i) => (
        <div className="flipbox" key={`${f.utteranceId}:${i}`}>
          <b>{seatName(f.seat, seats)}</b>：<RichText text={f.condition} />
        </div>
      ))}

      <h3 className="h">门禁拦截与重写统计</h3>
      <p className="audit-path">{audit.path.map((s) => copy.process.phases[s]).join(' → ')}</p>
      <dl className="kv audit-kv">
        <Row label={copy.drawer.labelRounds}>{copy.drawer.rounds(audit.rounds)}</Row>
        <Row label={copy.drawer.labelRewrites}>{copy.drawer.rewrites(audit.rewrites)}</Row>
        <Row label="回音室拦截">{audit.echoBlocks} 次</Row>
        <Row label={copy.drawer.labelVetoes}>{copy.drawer.vetoes(audit.vetoes.length)}</Row>
        {q && (
          <>
            <Row label={copy.drawer.regime}>{regimeName(q.regime)}</Row>
            <Row label={`${copy.drawer.sharpe}（${copy.drawer.sharpePlain}）`}>
              {q.strategicSharpe === null ? '—' : q.strategicSharpe.toFixed(2)}
            </Row>
            <Row label={`${copy.drawer.kelly}（${copy.drawer.kellyPlain}）`}>
              {`${Math.round(q.kelly.fraction * 100)}% · ${copy.drawer.kellyDetail(q.kelly.pLow, q.kelly.pHigh, q.kelly.b)}`}
            </Row>
          </>
        )}
        <Row label={copy.drawer.labelPredictions}>
          {earliest === null ? copy.drawer.predictions(0, '—') : copy.drawer.predictions(order.predictions.length, formatMonthDayOf(earliest))}
        </Row>
      </dl>

      {rewriteNotes.length > 0 && (
        <>
          <h3 className="h">门禁打回原始原因</h3>
          {rewriteNotes.map((n) => (
            <div className="flipbox" key={n.id}>
              <b>{n.seat ? seatName(n.seat, seats) : '席位'}</b>：{(n.reasons ?? []).join('；')}
            </div>
          ))}
        </>
      )}

      <h3 className="h">{copy.drawer.seatTable}</h3>
      <table className="audit-table">
        <thead>
          <tr>
            {copy.drawer.seatTableHead.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {audit.channels.map((c, i) => (
            <tr key={i}>
              <td>{seatName(c.seat, seats)}</td>
              <td>
                {c.model} · {c.channel}
                {c.degradedFrom ? `（${copy.drawer.degradedNote(String(c.degradedFrom), c.channel)}）` : ''}
              </td>
              <td className="num">{formatSeconds(c.latencyMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="h">{copy.drawer.allConclusion}</h3>
      {audit.conclusion.map((c, i) => (
        <div className="flipbox" key={i}>
          <RichText text={c.sentence} />
          <span className="meta block">
            {copy.verdict.refFrom([...new Set(c.utteranceIds.map((id) => seatName(id.split('@')[0] as SeatId, seats)))].join('、'))}
          </span>
        </div>
      ))}

      <h3 className="h">{copy.drawer.allPredictions}</h3>
      {order.predictions.map((p) => (
        <div className="flipbox" key={p.id}>
          <RichText text={p.statement} />
          <span className="meta block num">
            {copy.drawer.predictionMeta(p.seat ? seatName(p.seat, seats) : '—', p.prob, formatMonthDayOf(p.dueAt))}
          </span>
        </div>
      ))}

      <p className="snap">{copy.drawer.snapshot(order.snapshotHash.slice(0, 12))}</p>
    </>
  );
}
