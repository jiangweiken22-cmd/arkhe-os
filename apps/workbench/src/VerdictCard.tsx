import { useContext, useState } from 'react';
import type { AudiencePanelSummary, ForkPremise, SeatId, SeatSpec, SeatUtterance } from '@arkhe/shared-contracts';
import type { ProcessItem, VerdictItem } from './thread';
import type { ChallengeRecord, OrcadSessionLink } from './m18Types';
import { derive48hAction } from './decisionMap';
import { copy, seatName } from './shellCopy';
import { formatCny, formatMonthDay } from './format';
import {
  formatModelBadge,
  formatUndecidedPremisesBanner,
  mergeUndecidedPremises,
  UndecidedPremisesContext,
} from './m19Helpers';
import { ChevronRightIcon } from './icons';
import { RichText } from './RichText';
import { plainThinkingHeadline } from './plainCopy';
import { ChallengePanel } from './ChallengePanel';

export interface VerdictCardProps {
  item: VerdictItem;
  process?: ProcessItem | null;
  audience?: AudiencePanelSummary | null;
  seats?: readonly SeatSpec[];
  isOfflineReplay?: boolean;
  /** M3.1 未定前提列表（会与会话上下文和服务端前提缺口去重合并） */
  undecidedPremises?: readonly string[];
  challenges?: Readonly<Record<string, ChallengeRecord[]>>;
  challengingId?: string | null;
  onChallenge?(utterance: SeatUtterance<SeatId>, question: string, newEvidence: string): Promise<ChallengeRecord | null>;
  onFork?(premise: ForkPremise): void;
  onExcerpt?(label: string, text: string): void;
  onOpenSeat(utteranceId: string): void;
  onOpenMap?(): void;
  onOpenLedger?(): void;
  onOpenAudit(): void;
  /** 页脚“换个前提再推一次”：预填输入框，光标放末尾（design.md §4.6） */
  onRerun(): void;
  onExport(): void;
  exporting: boolean;
  orcadLink?: OrcadSessionLink | null;
  syncingOrcad?: boolean;
  onSyncOrcad?(): void;
}

/** 句末的溯源角标：hover 看出自哪些席位，点击在抽屉打开第一条发言。 */
function Ref({ ids, n, seats, onOpenSeat }: { ids: string[]; n: number; seats?: readonly SeatSpec[]; onOpenSeat(id: string): void }) {
  const first = ids[0];
  if (!first) return null;
  const seatLabels = [...new Set(ids.map((id) => id.split('@')[0] as SeatId))].map((seat) => seatName(seat, seats));
  return (
    <button className="ref" title={copy.verdict.refFrom(seatLabels.join('、'))} onClick={() => onOpenSeat(first)}>
      {n}
    </button>
  );
}

/**
 * M1.8 去分心化裁决卡（重点不在评分，而在打开思考空间）：
 * 1. 首屏置顶三大思考模块：核心交锋与最大分歧 / 48小时最小验证行动卡 / 什么情况下结论会反转；
 * 2. 原综合得分、建议投入比例、三态现金数字全部下沉至右侧栏「账本」与「审计」；
 * 3. 不同意见席位旁内嵌「追问这位顾问」反滑跪交锋入口。
 */
export function VerdictCard({
  item,
  process,
  audience,
  seats,
  isOfflineReplay,
  undecidedPremises,
  challenges = {},
  challengingId = null,
  onChallenge,
  onFork,
  onExcerpt,
  onOpenSeat,
  onOpenMap,
  onOpenLedger,
  onOpenAudit,
  onRerun,
  onExport,
  exporting,
  orcadLink = null,
  syncingOrcad = false,
  onSyncOrcad,
}: VerdictCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [allFlipsOpen, setAllFlipsOpen] = useState(false);

  const blocked = item.verdict === 'blocked';
  const veto = item.veto;
  const rest = item.audit.conclusion.slice(4);
  const shown = expanded ? [...item.reasons, ...rest] : item.reasons;
  const headline =
    blocked && veto
      ? copy.verdict.blockedWhy(seatName(veto.seat, seats), veto.reason)
      : plainThinkingHeadline(item.headline);

  const utterancesById = new Map<string, SeatUtterance<SeatId>>();
  if (process) {
    for (const entry of process.entries) {
      if (entry.type === 'seat' && entry.utterance) {
        utterancesById.set(entry.utterance.id, entry.utterance);
      }
    }
  }

  const action48h = derive48hAction(item, audience, seats);
  const topFlips = item.flips.slice(0, 4);
  const extraFlips = item.flips.slice(4);
  const hasCashflow = item.order.cashflow != null;
  const stewardChannel = item.audit.channels.find((c) => c.seat === 'steward') ?? item.audit.channels[0];
  const verdictModelLabel = stewardChannel
    ? formatModelBadge(stewardChannel.model, { isOfflineReplay })
    : null;
  const undecidedCtx = useContext(UndecidedPremisesContext);
  const mergedUndecidedPremises = mergeUndecidedPremises(
    undecidedPremises,
    undecidedCtx.premises,
    item.order.premiseGaps,
    item.audit.premiseGaps,
  );
  const undecidedBannerText = formatUndecidedPremisesBanner(mergedUndecidedPremises);

  return (
    <article className={`card verdict${blocked ? ' blocked' : ''}`}>
      {undecidedBannerText && (
        <div
          className="v-gaps-box v-undecided-banner"
          role="note"
          data-undecided-premises="true"
          aria-label="未定前提声明"
        >
          {undecidedBannerText}
        </div>
      )}

      {/* 顶行：清晰的大白话方向建议 + 真实模型透明标注 */}
      <div className="v-head-meta">
        <span>总管汇总</span>
        {verdictModelLabel && <span className="model-tag">· {verdictModelLabel}</span>}
      </div>
      <div className="v-line">
        <span className={`v-word v-${item.verdict}`}>{copy.verdict.names[item.verdict]}</span>
        {headline && (
          <span className="v-why">
            <RichText text={headline} />
          </span>
        )}
      </div>

      {blocked && veto && (
        <div className="veto-box">
          <b>{seatName(veto.seat, seats)} 一票叫停</b>：<RichText text={veto.reason} />
        </div>
      )}

      {/* 模块 1 · 核心交锋与最大分歧 */}
      <section className="v-section" aria-label="核心交锋与最大分歧">
        <div className="v-section-head">
          <h3 className="h">核心交锋与最大分歧</h3>
          <span className="meta">点击角标或观点直达顾问原话</span>
        </div>
        <div className="v-clash-grid">
          <div className="v-clash-col pro">
            <div className="v-col-label pro">主张推进的理由</div>
            {shown.length > 0 ? (
              <div className="reason">
                {shown.map((sentence, i) => (
                  <p key={i}>
                    <RichText text={sentence.sentence} />
                    <Ref ids={sentence.utteranceIds} n={i + 1} seats={seats} onOpenSeat={onOpenSeat} />
                  </p>
                ))}
                {rest.length > 0 && (
                  <button type="button" className="more" onClick={() => setExpanded((e) => !e)}>
                    {expanded ? copy.verdict.less : copy.verdict.more(rest.length)}
                  </button>
                )}
              </div>
            ) : (
              <p className="meta">顾问团未给出明确推进理由，建议先解决右侧顾虑。</p>
            )}
          </div>

          <div className="v-clash-col con">
            <div className="v-col-label con">泼冷水与不同意见</div>
            <div className="dissent v-dissent-box">
              {item.dissents.length === 0 ? (
                <p>{copy.verdict.noDissents}</p>
              ) : (
                item.dissents.slice(0, 3).map((d) => {
                  const u = utterancesById.get(d.utteranceId);
                  return (
                    <div className="v-dissent-item" key={d.utteranceId}>
                      <button type="button" className="dissent-btn" onClick={() => onOpenSeat(d.utteranceId)}>
                        <b>{seatName(d.seat, seats)}</b>
                        {u && <span className="model-tag"> · {formatModelBadge(u.model, { isOfflineReplay })}</span>}
                        ：<RichText text={d.claim} />
                      </button>
                      <div className="v-inline-actions">
                        {onExcerpt && (
                          <button
                            type="button"
                            className="excerpt-btn"
                            onClick={() => onExcerpt(seatName(d.seat, seats), d.claim)}
                          >
                            摘录进笔记
                          </button>
                        )}
                        {onFork && (
                          <button
                            type="button"
                            className="excerpt-btn"
                            onClick={() =>
                              onFork({
                                kind: 'assumption',
                                fromSeat: d.seat,
                                text: `假设已化解「${seatName(d.seat, seats)}」的核心顾虑：${d.claim.slice(0, 80)}`,
                              })
                            }
                          >
                            假设解决，分叉重推
                          </button>
                        )}
                      </div>
                      {u && onChallenge && (
                        <ChallengePanel
                          utterance={u}
                          seats={seats}
                          history={challenges[u.id] ?? challenges[`seat:${u.seat}`] ?? []}
                          busy={challengingId === u.id}
                          compact
                          onSubmit={onChallenge}
                        />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 模块 2 · 接下来 48 小时最该先验证的一件事 */}
      <section className="v-section v-action-48h" aria-label="接下来 48 小时最该先验证的一件事">
        <div className="v-section-head">
          <h3 className="h">接下来 48 小时最该先验证的一件事</h3>
          {action48h.sourceUtteranceId && (
            <button
              type="button"
              className="rp-link-btn"
              onClick={() => onOpenSeat(action48h.sourceUtteranceId!)}
            >
              查看依据原话
            </button>
          )}
        </div>
        <dl className="v-48h-list">
          <div>
            <dt>要验证的核心假设</dt>
            <dd><RichText text={action48h.hypothesis} /></dd>
          </div>
          <div>
            <dt>最低成本怎么测</dt>
            <dd><RichText text={action48h.minimalTest} /></dd>
          </div>
          <div>
            <dt>看到什么结果才算过关</dt>
            <dd><RichText text={action48h.passSignal} /></dd>
          </div>
        </dl>
      </section>

      {/* 模块 3 · 什么情况下结论会反转（首屏直显 2–4 条关键翻转条件） */}
      <section className="v-section" aria-label="什么情况下结论会反转">
        <div className="v-section-head">
          <h3 className="h">什么情况下结论会反转</h3>
          <span className="meta num">{item.flips.length} 条关键条件</span>
        </div>
        {topFlips.length === 0 ? (
          <div className="meta">顾问暂未列出具体反转条件。</div>
        ) : (
          <div className="v-flips-list">
            {(allFlipsOpen ? item.flips : topFlips).map((f, i) => (
              <div className="v-flip-item" key={`${f.utteranceId}:${i}`}>
                <button
                  type="button"
                  className="v-flip-row"
                  onClick={() => onOpenSeat(f.utteranceId)}
                >
                  <b>{seatName(f.seat, seats)}</b>
                  <span><RichText text={f.condition} /></span>
                </button>
                {(onFork || onExcerpt) && (
                  <div className="v-flip-actions">
                    {onFork && (
                      <button
                        type="button"
                        className="excerpt-btn"
                        onClick={() =>
                          onFork({
                            kind: 'flip',
                            fromSeat: f.seat,
                            text: `假设成立：${f.condition}`,
                          })
                        }
                      >
                        假设成立，分叉重推
                      </button>
                    )}
                    {onExcerpt && (
                      <button
                        type="button"
                        className="excerpt-btn"
                        onClick={() => onExcerpt(`${seatName(f.seat, seats)}·改主意条件`, f.condition)}
                      >
                        摘录进笔记
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {extraFlips.length > 0 && (
          <button
            type="button"
            className="flip-toggle"
            aria-expanded={allFlipsOpen}
            onClick={() => setAllFlipsOpen((o) => !o)}
          >
            <span>{allFlipsOpen ? '收起其余条件' : `展开其余 ${extraFlips.length} 条反转条件`}</span>
            <span className="chev">
              <ChevronRightIcon />
            </span>
          </button>
        )}
      </section>

      {/* 页脚：负责人、止损上限与快捷动作按钮 */}
      <div className="v-foot">
        <span className="who num">
          {copy.verdict.owner(item.owner)} · 止损上限 {formatCny(item.stopLossCny)} ·{' '}
          {copy.verdict.review(formatMonthDay(item.reviewDates.t30), formatMonthDay(item.reviewDates.t90))}
        </span>
        <div className="row">
          {onOpenMap && (
            <button type="button" className="btn ghost" onClick={onOpenMap}>
              查看决策脑图
            </button>
          )}
          {hasCashflow && onOpenLedger && (
            <button type="button" className="btn ghost" onClick={onOpenLedger}>
              拨动财务沙盘
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onOpenAudit}>
            {copy.verdict.fullAudit}
          </button>
          <button type="button" className="btn ghost" onClick={onRerun}>
            {copy.verdict.rerun}
          </button>
          {onSyncOrcad && (
            <button
              type="button"
              className={`btn ghost orca-sync-btn${orcadLink ? ' synced' : ''}`}
              disabled={syncingOrcad}
              onClick={onSyncOrcad}
            >
              {syncingOrcad
                ? '正在记进待办…'
                : orcadLink
                  ? `已挂进待办 · ${orcadLink.gateStatus === 'pending' ? '等你拍板' : orcadLink.gateStatus === 'resolved' ? '已结案' : '已记下'}`
                  : '挂进待办清单'}
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onExport} disabled={exporting}>
            {exporting ? copy.verdict.exporting : copy.verdict.export}
          </button>
        </div>
      </div>
    </article>
  );
}
