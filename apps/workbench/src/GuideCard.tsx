import { useContext, useState } from 'react';
import type { ExtendedGuideTurn, GroundingBrief, MatchedFramework, ReferenceCase } from './m18Types';
import { deriveSessionKnowledge, isLiveWebSource } from './bmcCanvas';
import { formatSeconds } from './format';
import {
  extractStreamingGuidePreview,
  extractUndecidedPremiseLabel,
  formatModelBadge,
  getZeroPressureExitLabel,
  UndecidedPremisesContext,
} from './m19Helpers';
import { RichText } from './RichText';
import { useAppPrefs } from './i18n';

export interface GuideCardProps {
  turn: ExtendedGuideTurn;
  idea?: string;
  isLatest: boolean;
  hasProcess: boolean;
  busy: boolean;
  grounding?: boolean;
  localKnowledge?: {
    frameworks?: MatchedFramework[];
    cases?: ReferenceCase[];
    groundingBrief?: GroundingBrief | null;
  } | null;
  isOfflineReplay?: boolean;
  onQuickReply(text: string): void;
  onDeferPremise?(premiseLabel: string, questionText: string): void;
  onStartDebate(): void;
  onGround?(): void;
  onExcerpt?(label: string, text: string): void;
}

export function GuideCard({
  turn,
  idea = '',
  isLatest,
  hasProcess,
  busy,
  grounding = false,
  localKnowledge = null,
  isOfflineReplay,
  onQuickReply,
  onDeferPremise,
  onStartDebate,
  onGround,
  onExcerpt,
}: GuideCardProps) {
  const { locale, t } = useAppPrefs();
  const [metaOpen, setMetaOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const undecidedCtx = useContext(UndecidedPremisesContext);
  const premiseLabel = extractUndecidedPremiseLabel(turn);
  const handleDeferPremise = () => {
    if (!turn.nextQuestion || busy) return;
    const questionText = turn.nextQuestion.question;
    onDeferPremise?.(premiseLabel, questionText);
    undecidedCtx.deferPremise(premiseLabel, questionText);
  };
  const modelLabel = formatModelBadge(turn.modelUsed, {
    isOfflineReplay,
    liveModel: turn.liveModel,
  });
  const takeText = turn.preliminaryTake?.trim() || (turn.turn === 1 ? turn.diagnosis?.trim() || '' : '');
  const diagnosisText = turn.diagnosis?.trim() || '';
  const showDiagnosis = Boolean(diagnosisText) && (turn.turn > 1 || !takeText) && diagnosisText !== takeText;
  const knowledge =
    isLatest || turn.turn === 1 || Boolean(turn.groundingBrief || turn.matchedFrameworks?.length || turn.referenceCases?.length)
      ? deriveSessionKnowledge({
          idea: idea || turn.restated,
          turn,
          localOverride: isLatest ? localKnowledge : null,
        })
      : null;

  return (
    <article className="msg bot guide-card" data-guide-turn={turn.turn} data-kind={turn.kind}>
      <div className="guide-head">
        <div className="guide-head-left">
          <span className="guide-speaker">{t('总管', 'Lead')}</span>
          <button
            type="button"
            className="model-tag"
            title={t('点击查看本次耗时', 'Click to view run timing')}
            onClick={() => setMetaOpen((v) => !v)}
          >
            · {modelLabel}
          </button>
          <span className="guide-topic-pill">{turn.topicLabel}</span>
        </div>
        {turn.skipStreak > 0 && (
          <span className="guide-meta-pill">{t(`已跳过 ${turn.skipStreak} 题`, `Skipped ${turn.skipStreak}`)}</span>
        )}
      </div>

      {metaOpen && (
        <div className="model-meta-popover num" data-audit-detail="true">
          <span>
            {t('模型：', 'Model: ')}
            {turn.modelUsed}
          </span>
          <span>
            {t('通道：', 'Channel: ')}
            {turn.channelUsed}
          </span>
          <span>
            {t('模式：', 'Mode: ')}
            {turn.liveModel && !isOfflineReplay ? t('实时模型', 'Live') : t('离线回看', 'Offline')}
          </span>
          {turn.latencyMs !== undefined && (
            <span>
              {t('耗时：', 'Time: ')}
              {formatSeconds(turn.latencyMs, locale)}
            </span>
          )}
        </div>
      )}

      {turn.restated && (
        <p className="guide-restated">
          <RichText text={turn.restated} />
        </p>
      )}

      {takeText && (
        <div className="guide-take">
          <div className="guide-sec-head">
            <span className="guide-sec-label">{t('初步看法', 'Initial read')}</span>
            {onExcerpt && (
              <button
                type="button"
                className="excerpt-btn"
                onClick={() => onExcerpt(t('总管初步看法', 'Lead initial read'), takeText)}
              >
                {t('摘录进笔记', 'Clip to notes')}
              </button>
            )}
          </div>
          <p className="guide-take-body">
            <RichText text={takeText} />
          </p>
        </div>
      )}

      {showDiagnosis && (
        <p className="guide-diagnosis">
          <RichText text={diagnosisText} />
        </p>
      )}

      {turn.blindSpots.length > 0 && turn.turn === 1 && (
        <div className="guide-blindspots">
          <div className="guide-sec-label">{t('你可能没想到的两个盲点', 'Two blind spots worth watching')}</div>
          <ul>
            {turn.blindSpots.map((spot, idx) => (
              <li key={idx}>
                <div className="guide-spot-row">
                  <span>
                    <RichText text={spot} />
                  </span>
                  {onExcerpt && (
                    <button
                      type="button"
                      className="excerpt-btn"
                      onClick={() => onExcerpt(t(`盲点 ${idx + 1}`, `Blind spot ${idx + 1}`), spot)}
                    >
                      {t('摘录', 'Clip')}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {knowledge && (knowledge.frameworks.length > 0 || knowledge.cases.length > 0 || knowledge.evidence.length > 0) && (
        <div className="guide-knowledge-card" role="region" aria-label={t('参考过的方法和真实案例', 'Reference methods & real cases')}>
          <div className="guide-k-head">
            <button
              type="button"
              className="guide-k-toggle"
              aria-expanded={knowledgeOpen}
              onClick={() => setKnowledgeOpen((v) => !v)}
            >
              <span className="guide-sec-label">{t('参考过的方法和真实案例', 'Reference methods & real cases')}</span>
              <span className={`ground-badge ${knowledge.hasLiveWeb ? 'live' : 'corpus'}`}>
                {knowledge.hasLiveWeb ? t('实时全网检索', 'Live web search') : t('基准案例库', 'Reference cases')}
              </span>
              <span className="meta num">
                {t(
                  `${knowledge.frameworks.length} 方法 · ${knowledge.cases.length} 案例 · ${knowledge.evidence.length} 证据`,
                  `${knowledge.frameworks.length} guides · ${knowledge.cases.length} cases · ${knowledge.evidence.length} sources`,
                )}
              </span>
            </button>
            {isLatest && onGround && (
              <button
                type="button"
                className="btn ghost rp-btn-sm ground-trigger-btn"
                disabled={busy || grounding}
                onClick={() => {
                  setKnowledgeOpen(true);
                  onGround();
                }}
              >
                {grounding && <span className="spin" />}
                {grounding ? t('正在补数…', 'Searching…') : t('全网与案例补数', 'Search live facts')}
              </button>
            )}
          </div>

          {knowledgeOpen && (
            <div className="guide-k-body">
              {knowledge.summary && <p className="guide-k-summary">{knowledge.summary}</p>}

              {knowledge.frameworks.length > 0 && (
                <div className="guide-k-group">
                  <div className="guide-k-sub">{t('参考方法与红线', 'Reference checks & guardrails')}</div>
                  <div className="guide-fw-list">
                    {knowledge.frameworks.slice(0, 3).map((fw, idx) => (
                      <div className="guide-fw-item" key={fw.id ?? `${fw.name}:${idx}`}>
                        <div className="guide-fw-top">
                          <b>{fw.name}</b>
                          {fw.domain && <span className="guide-k-tag">{fw.domain}</span>}
                        </div>
                        {fw.summary && <div className="guide-fw-desc">{fw.summary}</div>}
                        {fw.redline && (
                          <div className="guide-fw-redline">
                            {t('红线：', 'Guardrail: ')}
                            {fw.redline}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {knowledge.cases.length > 0 && (
                <div className="guide-k-group">
                  <div className="guide-k-sub">{t('真实正反案例警示', 'Real-world examples')}</div>
                  <div className="guide-case-list">
                    {knowledge.cases.slice(0, 3).map((rc, idx) => {
                      const isPos = rc.outcome === 'positive';
                      const isNeg = rc.outcome === 'negative';
                      const tagLabel = isPos ? t('正例', 'Worked') : isNeg ? t('反例', 'Failed') : t('对照', 'Compare');
                      return (
                        <div className="guide-case-item" key={rc.id ?? `${rc.title}:${idx}`}>
                          <div className="guide-case-top">
                            <span className={`case-outcome-tag ${isPos ? 'pos' : isNeg ? 'neg' : 'mix'}`}>{tagLabel}</span>
                            <b>{rc.title}</b>
                          </div>
                          <div className="guide-case-lesson">{rc.lesson}</div>
                          {rc.url && (
                            <a className="guide-src-link" href={rc.url} target="_blank" rel="noopener noreferrer">
                              {t('查看出处 ↗', 'Source ↗')}
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {knowledge.evidence.length > 0 && (
                <div className="guide-k-group">
                  <div className="guide-k-sub">{t('外部参考资料', 'External references')}</div>
                  <div className="guide-ev-list">
                    {knowledge.evidence.slice(0, 4).map((ev, idx) => {
                      const live = isLiveWebSource(ev.sourceType, ev.url);
                      return (
                        <div className="guide-ev-capsule" key={ev.id ?? `${ev.title}:${idx}`}>
                          <span className={`ground-badge ${live ? 'live' : 'corpus'}`}>
                            {live ? t('实时全网检索', 'Live web') : t('基准案例库', 'Reference')}
                          </span>
                          <div className="guide-ev-main">
                            {ev.url ? (
                              <a className="guide-src-link" href={ev.url} target="_blank" rel="noopener noreferrer">
                                {ev.title} ↗
                              </a>
                            ) : (
                              <b>{ev.title}</b>
                            )}
                            {(ev.snippet || ev.summary) && (
                              <span className="guide-ev-snippet">{ev.snippet || ev.summary}</span>
                            )}
                          </div>
                          {onExcerpt && (
                            <button
                              type="button"
                              className="excerpt-btn"
                              onClick={() => onExcerpt(t(`证据·${ev.title}`, `Source · ${ev.title}`), ev.snippet || ev.summary || ev.title)}
                            >
                              {t('摘录', 'Clip')}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!hasProcess && turn.missing.length > 0 && (
        <div className="guide-missing-line">
          <span className="guide-missing-label">{t('还差：', 'Still open: ')}</span>
          <span>{turn.missing.join(locale === 'en-US' ? ', ' : '、')}</span>
        </div>
      )}

      {turn.nextQuestion && (
        <div className="guide-question-box">
          <div className="guide-q-title">
            <span className="guide-q-seat">
              {turn.nextQuestion.seatLabel}
              {t('追问', ' asks')}
            </span>
            <p className="guide-q-text">
              <RichText text={turn.nextQuestion.question} />
            </p>
          </div>
          {turn.nextQuestion.whyItMatters && (
            <div className="guide-q-why">
              {t('为什么关键：', 'Why it matters: ')}
              {turn.nextQuestion.whyItMatters}
            </div>
          )}
          {isLatest && !hasProcess && (
            <div className="guide-answer-controls">
              {turn.nextQuestion.quickOptions.length > 0 && (
                <div className="guide-options" role="group" aria-label={t('快捷回答选项', 'Quick replies')}>
                  {turn.nextQuestion.quickOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className="guide-opt-btn"
                      disabled={busy}
                      onClick={() => onQuickReply(opt)}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
              <div className="guide-zero-pressure-row">
                <button
                  type="button"
                  className="guide-defer-btn"
                  data-zero-pressure-exit="true"
                  disabled={busy}
                  onClick={handleDeferPremise}
                >
                  {getZeroPressureExitLabel(locale)}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {isLatest && !hasProcess && (
        <div className="guide-foot">
          <button
            type="button"
            className="btn primary guide-start-btn"
            disabled={busy}
            onClick={onStartDebate}
          >
            {t('直接让顾问团开聊', 'Start advisor discussion')}
          </button>
          <span className="guide-roles-hint" title={turn.recommendedRoleSummary}>
            {turn.recommendedRoleSummary}
          </span>
        </div>
      )}
    </article>
  );
}

export function StreamingGuideCard({
  rawDelta,
  modelLabel,
}: {
  rawDelta: string;
  modelLabel: string;
}) {
  const { t } = useAppPrefs();
  const preview = extractStreamingGuidePreview(rawDelta);
  return (
    <article className="msg bot guide-card streaming" aria-live="polite">
      <div className="guide-head">
        <div className="guide-head-left">
          <span className="spin" />
          <span className="guide-speaker">{t('总管', 'Lead')}</span>
          <span className="model-tag">· {modelLabel}</span>
          <span className="guide-topic-pill">{t('正在读你说的话…', 'Reading your message…')}</span>
        </div>
      </div>
      {preview.restated ? (
        <p className="guide-restated">{preview.restated}</p>
      ) : (
        <p className="meta">{t('在看这是什么事、该请哪几位顾问…', 'Figuring out the topic and picking the right advisors…')}</p>
      )}
      {preview.preliminaryTake && (
        <div className="guide-take">
          <div className="guide-sec-label">{t('初步看法（生成中）', 'Initial read (writing…)')}</div>
          <p className="guide-take-body">{preview.preliminaryTake}</p>
        </div>
      )}
    </article>
  );
}
