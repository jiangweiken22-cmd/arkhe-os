import { useContext, useState, type ReactNode } from 'react';
import type { AudiencePanelSummary, ForkPremise, SeatId, SeatSpec, SeatUtterance } from '@arkhe/shared-contracts';
import type { ProcessItem, VerdictItem } from './thread';
import type { ChallengeRecord, OrcadSessionLink } from './m18Types';
import { derive48hAction } from './decisionMap';
import { getCopy, seatName } from './shellCopy';
import { formatMoney, formatMonthDay } from './format';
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
import { useAppPrefs } from './i18n';
import { createServerRedactedShare } from './api';
import { buildRedactedBriefPayload, buildRedactedBriefUrl } from './redactedShare';

export interface VerdictCardProps {
  item: VerdictItem;
  idea?: string;
  process?: ProcessItem | null;
  audience?: AudiencePanelSummary | null;
  seats?: readonly SeatSpec[];
  isOfflineReplay?: boolean;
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
  onRerun(): void;
  onExport(): void;
  exporting: boolean;
  orcadLink?: OrcadSessionLink | null;
  syncingOrcad?: boolean;
  onSyncOrcad?(): void;
  /** Consolidated footer actions (avoids double button bar) */
  dispatchSlot?: ReactNode;
  compareOpen?: boolean;
  onToggleCompare?(): void;
}

function Ref({ ids, n, seats, onOpenSeat }: { ids: string[]; n: number; seats?: readonly SeatSpec[]; onOpenSeat(id: string): void }) {
  const { locale } = useAppPrefs();
  const c = getCopy(locale);
  const first = ids[0];
  if (!first) return null;
  const seatLabels = [...new Set(ids.map((id) => id.split('@')[0] as SeatId))].map((seat) => seatName(seat, seats, locale));
  return (
    <button
      className="ref"
      title={c.verdict.refFrom(seatLabels.join(locale === 'en-US' ? ', ' : '、'))}
      onClick={() => onOpenSeat(first)}
    >
      {n}
    </button>
  );
}

export function VerdictCard({
  item,
  idea = '',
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
  dispatchSlot,
  compareOpen = false,
  onToggleCompare,
}: VerdictCardProps) {
  const { locale, currency, t } = useAppPrefs();
  const c = getCopy(locale);
  const money = (v: number) => formatMoney(v, currency, locale);

  const [expanded, setExpanded] = useState(false);
  const [allFlipsOpen, setAllFlipsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [hideAmounts, setHideAmounts] = useState(true);
  const [shareCopying, setShareCopying] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const blocked = item.verdict === 'blocked';
  const veto = item.veto;
  const rest = item.audit.conclusion.slice(4);
  const shown = expanded ? [...item.reasons, ...rest] : item.reasons;
  const headline =
    blocked && veto
      ? c.verdict.blockedWhy(seatName(veto.seat, seats, locale), veto.reason)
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
  const stewardChannel = item.audit.channels.find((ch) => ch.seat === 'steward') ?? item.audit.channels[0];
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
  const undecidedBannerText = formatUndecidedPremisesBanner(mergedUndecidedPremises, locale);

  const handleCopyShareLink = async () => {
    setShareCopying(true);
    try {
      const serverShare = await createServerRedactedShare(item.order.sessionId, {
        hideAmounts,
        locale,
        currency,
      });
      let finalUrl: string;
      if (serverShare?.shareUrl) {
        finalUrl = serverShare.shareUrl;
      } else if (serverShare?.token) {
        const origin = typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
        finalUrl = `${origin}#share=${encodeURIComponent(serverShare.token)}`;
      } else {
        const payload = buildRedactedBriefPayload({
          idea: idea || headline,
          verdict: item,
          seats,
          hideAmounts,
          locale,
          currency,
        });
        const base = typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
        finalUrl = buildRedactedBriefUrl(payload, base);
      }
      setShareUrl(finalUrl);
      await navigator.clipboard?.writeText(finalUrl).catch(() => {});
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2200);
    } finally {
      setShareCopying(false);
    }
  };

  return (
    <article className={`card verdict${blocked ? ' blocked' : ''}`}>
      {undecidedBannerText && (
        <div
          className="v-gaps-box v-undecided-banner"
          role="note"
          data-undecided-premises="true"
          aria-label={t('未定前提声明', 'Open assumptions notice')}
        >
          {undecidedBannerText}
        </div>
      )}

      <div className="v-head-meta">
        <span>{t('总管汇总', 'Lead summary')}</span>
        {verdictModelLabel && <span className="model-tag">· {verdictModelLabel}</span>}
      </div>
      <div className="v-line">
        <span className={`v-word v-${item.verdict}`}>{c.verdict.names[item.verdict]}</span>
        {headline && (
          <span className="v-why">
            <RichText text={headline} />
          </span>
        )}
      </div>

      {blocked && veto && (
        <div className="veto-box">
          <b>
            {seatName(veto.seat, seats, locale)} {t('一票叫停', 'blocked this')}
          </b>
          ：<RichText text={veto.reason} />
        </div>
      )}

      <section className="v-section" aria-label={t('核心交锋与最大分歧', 'Key debate & biggest split')}>
        <div className="v-section-head">
          <h3 className="h">{t('核心交锋与最大分歧', 'Key debate & biggest split')}</h3>
          <span className="meta">{t('点击角标或观点直达顾问原话', 'Click any badge or point to see full quote')}</span>
        </div>
        <div className="v-clash-grid">
          <div className="v-clash-col pro">
            <div className="v-col-label pro">{t('主张推进的理由', 'Case for moving forward')}</div>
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
                    {expanded ? c.verdict.less : c.verdict.more(rest.length)}
                  </button>
                )}
              </div>
            ) : (
              <p className="meta">
                {t('顾问团未给出明确推进理由，建议先解决右侧顾虑。', 'No strong case to proceed yet — resolve the concerns on the right first.')}
              </p>
            )}
          </div>

          <div className="v-clash-col con">
            <div className="v-col-label con">{t('泼冷水与不同意见', 'Pushback & dissenting views')}</div>
            <div className="dissent v-dissent-box">
              {item.dissents.length === 0 ? (
                <p>{c.verdict.noDissents}</p>
              ) : (
                item.dissents.slice(0, 3).map((d) => {
                  const u = utterancesById.get(d.utteranceId);
                  return (
                    <div className="v-dissent-item" key={d.utteranceId}>
                      <button type="button" className="dissent-btn" onClick={() => onOpenSeat(d.utteranceId)}>
                        <b>{seatName(d.seat, seats, locale)}</b>
                        {u && <span className="model-tag"> · {formatModelBadge(u.model, { isOfflineReplay })}</span>}
                        ：<RichText text={d.claim} />
                      </button>
                      <div className="v-inline-actions">
                        {onExcerpt && (
                          <button
                            type="button"
                            className="excerpt-btn"
                            onClick={() => onExcerpt(seatName(d.seat, seats, locale), d.claim)}
                          >
                            {t('摘录进笔记', 'Clip to notes')}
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
                                text: t(
                                  `假设已化解「${seatName(d.seat, seats, locale)}」的核心顾虑：${d.claim.slice(0, 80)}`,
                                  `Assume "${seatName(d.seat, seats, locale)}" concern is solved: ${d.claim.slice(0, 80)}`,
                                ),
                              })
                            }
                          >
                            {t('假设解决，换版试试', 'Try assuming solved')}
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

      <section className="v-section v-action-48h" aria-label={t('接下来 48 小时最该先验证的一件事', 'One thing to test in the next 48 hours')}>
        <div className="v-section-head">
          <h3 className="h">{t('接下来 48 小时最该先验证的一件事', 'One thing to test in the next 48 hours')}</h3>
          {action48h.sourceUtteranceId && (
            <button type="button" className="rp-link-btn" onClick={() => onOpenSeat(action48h.sourceUtteranceId!)}>
              {t('查看依据原话', 'See source quote')}
            </button>
          )}
        </div>
        <dl className="v-48h-list">
          <div>
            <dt>{t('要验证的核心假设', 'Core assumption to prove')}</dt>
            <dd>
              <RichText text={action48h.hypothesis} />
            </dd>
          </div>
          <div>
            <dt>{t('最低成本怎么测', 'Cheapest way to test')}</dt>
            <dd>
              <RichText text={action48h.minimalTest} />
            </dd>
          </div>
          <div>
            <dt>{t('看到什么结果才算过关', 'What counts as a pass')}</dt>
            <dd>
              <RichText text={action48h.passSignal} />
            </dd>
          </div>
        </dl>
      </section>

      <section className="v-section" aria-label={t('什么情况下结论会反转', 'What would flip this call')}>
        <div className="v-section-head">
          <h3 className="h">{t('什么情况下结论会反转', 'What would flip this call')}</h3>
          <span className="meta num">{t(`${item.flips.length} 条关键条件`, `${item.flips.length} triggers`)}</span>
        </div>
        {topFlips.length === 0 ? (
          <div className="meta">{t('顾问暂未列出具体反转条件。', 'No specific flip conditions listed yet.')}</div>
        ) : (
          <div className="v-flips-list">
            {(allFlipsOpen ? item.flips : topFlips).map((f, i) => (
              <div className="v-flip-item" key={`${f.utteranceId}:${i}`}>
                <button type="button" className="v-flip-row" onClick={() => onOpenSeat(f.utteranceId)}>
                  <b>{seatName(f.seat, seats, locale)}</b>
                  <span>
                    <RichText text={f.condition} />
                  </span>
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
                            text: t(`假设成立：${f.condition}`, `Suppose this holds: ${f.condition}`),
                          })
                        }
                      >
                        {t('假设成立，换版试试', 'Try if true')}
                      </button>
                    )}
                    {onExcerpt && (
                      <button
                        type="button"
                        className="excerpt-btn"
                        onClick={() =>
                          onExcerpt(
                            t(`${seatName(f.seat, seats, locale)}·改主意条件`, `${seatName(f.seat, seats, locale)} · Flip trigger`),
                            f.condition,
                          )
                        }
                      >
                        {t('摘录进笔记', 'Clip to notes')}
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
            <span>
              {allFlipsOpen
                ? t('收起其余条件', 'Show fewer')
                : t(`展开其余 ${extraFlips.length} 条反转条件`, `Show ${extraFlips.length} more triggers`)}
            </span>
            <span className="chev">
              <ChevronRightIcon />
            </span>
          </button>
        )}
      </section>

      {/* Consolidated single footer bar (max 3 visible primary controls + More menu) */}
      <div className="v-foot v-foot-unified">
        <span className="who num">
          {c.verdict.owner(item.owner)} · {t('止损上限', 'Stop-loss')} {money(item.stopLossCny)} ·{' '}
          {c.verdict.review(formatMonthDay(item.reviewDates.t30), formatMonthDay(item.reviewDates.t90))}
        </span>
        <div className="v-foot-actions">
          {dispatchSlot}
          {onToggleCompare && (
            <button
              type="button"
              className={`btn ghost${compareOpen ? ' active' : ''}`}
              aria-expanded={compareOpen}
              onClick={onToggleCompare}
            >
              {compareOpen ? t('收起并排对比', 'Hide compare') : t('并排比一比', 'Compare')}
            </button>
          )}
          <button
            type="button"
            className={`btn ghost${shareOpen ? ' active' : ''}`}
            aria-expanded={shareOpen}
            onClick={() => setShareOpen((v) => !v)}
          >
            {t('生成只读简报链接', 'Share Brief')}
          </button>

          <div className="v-more-menu-wrap">
            <button
              type="button"
              className="btn ghost"
              aria-expanded={moreOpen}
              aria-label={t('更多操作', 'More actions')}
              onClick={() => setMoreOpen((v) => !v)}
            >
              ⋯
            </button>
            {moreOpen && (
              <div className="v-more-popover" role="menu">
                {onOpenMap && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenMap();
                    }}
                  >
                    {t('查看决策脑图', 'Open decision map')}
                  </button>
                )}
                {hasCashflow && onOpenLedger && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenLedger();
                    }}
                  >
                    {t('拨动财务沙盘', 'Open cashflow stress-test')}
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenAudit();
                  }}
                >
                  {c.verdict.fullAudit}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    onRerun();
                  }}
                >
                  {c.verdict.rerun}
                </button>
                {onSyncOrcad && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={syncingOrcad}
                    onClick={() => {
                      setMoreOpen(false);
                      onSyncOrcad();
                    }}
                  >
                    {syncingOrcad
                      ? t('正在记进待办…', 'Saving…')
                      : orcadLink
                        ? t('已挂进待办清单', 'Saved to action list')
                        : t('挂进待办清单', 'Add to action list')}
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={exporting}
                  onClick={() => {
                    setMoreOpen(false);
                    onExport();
                  }}
                >
                  {exporting ? c.verdict.exporting : c.verdict.export}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {shareOpen && (
        <div className="v-share-box" role="region" aria-label={t('生成只读简报链接', 'Share read-only brief')}>
          <div className="v-share-head">
            <b>{t('生成只读简报链接（自动隐去私密提示）', 'Copy Redacted Share Link (Read-Only)')}</b>
            <button type="button" className="rp-link-btn" onClick={() => setShareOpen(false)}>
              {t('收起', 'Close')}
            </button>
          </div>
          <p className="meta">
            {t(
              '对方只能只读浏览结论、关键分歧与 48 小时验证步骤；所有私密心智提示都会被强制排除，绝不外泄。',
              'Recipients get a clean read-only brief of the verdict, key pushback, and 48h test. Private coach notes are strictly excluded.',
            )}
          </p>
          <label className="setting-check">
            <input type="checkbox" checked={hideAmounts} onChange={(e) => setHideAmounts(e.target.checked)} />
            <span>{t('同时隐藏具体金额数字（替换为「已隐去」）', 'Also hide exact money figures')}</span>
          </label>
          <div className="row">
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={shareCopying}
              onClick={() => void handleCopyShareLink()}
            >
              {shareCopying
                ? t('生成中…', 'Creating…')
                : shareCopied
                  ? t('已复制只读简报链接 ✓', 'Copied Redacted Share Link ✓')
                  : t('生成并复制只读链接', 'Copy Redacted Share Link')}
            </button>
          </div>
          {shareUrl && (
            <input
              type="text"
              readOnly
              className="rp-input"
              aria-label={t('只读简报链接', 'Read-only brief link')}
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
        </div>
      )}
    </article>
  );
}
