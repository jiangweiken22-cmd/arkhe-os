import { useContext, useState } from 'react';
import type { ExtendedGuideTurn, GroundingBrief, MatchedFramework, ReferenceCase } from './m18Types';
import { deriveSessionKnowledge, isLiveWebSource } from './bmcCanvas';
import { formatSeconds } from './format';
import {
  extractStreamingGuidePreview,
  extractUndecidedPremiseLabel,
  formatModelBadge,
  UndecidedPremisesContext,
  ZERO_PRESSURE_EXIT_LABEL,
} from './m19Helpers';
import { RichText } from './RichText';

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
  /** M3.1 零压力出口独立回调（绝不混入 onQuickReply 普通回答路径） */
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
  const knowledge = (isLatest || turn.turn === 1 || Boolean(turn.groundingBrief || turn.matchedFrameworks?.length || turn.referenceCases?.length))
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
          <span className="guide-speaker">总管</span>
          <button
            type="button"
            className="model-tag"
            title="点击查看本次调用的通道与耗时"
            onClick={() => setMetaOpen((v) => !v)}
          >
            · {modelLabel}
          </button>
          <span className="guide-topic-pill">{turn.topicLabel}</span>
        </div>
        {turn.skipStreak > 0 && (
          <span className="guide-meta-pill">已跳过 {turn.skipStreak} 题</span>
        )}
      </div>

      {metaOpen && (
        <div className="model-meta-popover num">
          <span>模型：{turn.modelUsed}</span>
          <span>通道：{turn.channelUsed}</span>
          <span>模式：{turn.liveModel && !isOfflineReplay ? '实时模型' : '离线回放 / 兜底'}</span>
          {turn.latencyMs !== undefined && <span>耗时：{formatSeconds(turn.latencyMs)}</span>}
        </div>
      )}

      {/* 1. 一句话复述 */}
      {turn.restated && (
        <p className="guide-restated">
          <RichText text={turn.restated} />
        </p>
      )}

      {/* 2. 首轮初步看法（先给价值再提问） */}
      {takeText && (
        <div className="guide-take">
          <div className="guide-sec-head">
            <span className="guide-sec-label">初步看法</span>
            {onExcerpt && (
              <button
                type="button"
                className="excerpt-btn"
                onClick={() => onExcerpt('总管初步看法', takeText)}
              >
                摘录进笔记
              </button>
            )}
          </div>
          <p className="guide-take-body">
            <RichText text={takeText} />
          </p>
        </div>
      )}

      {/* 追问轮承接 / 跳过确认说明（避免紧邻重复渲染与初步看法完全相同的文本） */}
      {showDiagnosis && (
        <p className="guide-diagnosis">
          <RichText text={diagnosisText} />
        </p>
      )}

      {/* 3. 2 条容易忽略的思考盲点 */}
      {turn.blindSpots.length > 0 && turn.turn === 1 && (
        <div className="guide-blindspots">
          <div className="guide-sec-label">你可能没想到的两个盲点</div>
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
                      onClick={() => onExcerpt(`盲点 ${idx + 1}`, spot)}
                    >
                      摘录
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 3.5 全网补数溯源 + 经管学科框架/正反商业案例卡片 */}
      {knowledge && (knowledge.frameworks.length > 0 || knowledge.cases.length > 0 || knowledge.evidence.length > 0) && (
        <div className="guide-knowledge-card" role="region" aria-label="参考过的方法和真实案例">
          <div className="guide-k-head">
            <button
              type="button"
              className="guide-k-toggle"
              aria-expanded={knowledgeOpen}
              onClick={() => setKnowledgeOpen((v) => !v)}
            >
              <span className="guide-sec-label">参考过的方法和真实案例</span>
              <span className={`ground-badge ${knowledge.hasLiveWeb ? 'live' : 'corpus'}`}>
                {knowledge.hasLiveWeb ? '实时全网检索' : '经管基准语料库'}
              </span>
              <span className="meta num">
                {knowledge.frameworks.length} 框架 · {knowledge.cases.length} 案例 · {knowledge.evidence.length} 证据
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
                {grounding ? '正在补数…' : '全网与案例补数'}
              </button>
            )}
          </div>

          {knowledgeOpen && (
            <div className="guide-k-body">
              {knowledge.summary && <p className="guide-k-summary">{knowledge.summary}</p>}

              {knowledge.frameworks.length > 0 && (
                <div className="guide-k-group">
                  <div className="guide-k-sub">匹配经管理论与定量红线</div>
                  <div className="guide-fw-list">
                    {knowledge.frameworks.slice(0, 3).map((fw, idx) => (
                      <div className="guide-fw-item" key={fw.id ?? `${fw.name}:${idx}`}>
                        <div className="guide-fw-top">
                          <b>{fw.name}</b>
                          {fw.domain && <span className="guide-k-tag">{fw.domain}</span>}
                        </div>
                        {fw.summary && <div className="guide-fw-desc">{fw.summary}</div>}
                        {fw.redline && <div className="guide-fw-redline">定量红线：{fw.redline}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {knowledge.cases.length > 0 && (
                <div className="guide-k-group">
                  <div className="guide-k-sub">真实商业正反案例警示</div>
                  <div className="guide-case-list">
                    {knowledge.cases.slice(0, 3).map((rc, idx) => {
                      const isPos = rc.outcome === 'positive';
                      const isNeg = rc.outcome === 'negative';
                      const tagLabel = isPos ? '正例' : isNeg ? '反例' : '对照';
                      return (
                        <div className="guide-case-item" key={rc.id ?? `${rc.title}:${idx}`}>
                          <div className="guide-case-top">
                            <span className={`case-outcome-tag ${isPos ? 'pos' : isNeg ? 'neg' : 'mix'}`}>
                              {tagLabel}
                            </span>
                            <b>{rc.title}</b>
                          </div>
                          <div className="guide-case-lesson">{rc.lesson}</div>
                          {rc.url && (
                            <a
                              className="guide-src-link"
                              href={rc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              查看出处 ↗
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
                  <div className="guide-k-sub">外部补数证据胶囊</div>
                  <div className="guide-ev-list">
                    {knowledge.evidence.slice(0, 4).map((ev, idx) => {
                      const live = isLiveWebSource(ev.sourceType, ev.url);
                      return (
                        <div className="guide-ev-capsule" key={ev.id ?? `${ev.title}:${idx}`}>
                          <span className={`ground-badge ${live ? 'live' : 'corpus'}`}>
                            {live ? '实时全网检索' : '经管基准语料库'}
                          </span>
                          <div className="guide-ev-main">
                            {ev.url ? (
                              <a
                                className="guide-src-link"
                                href={ev.url}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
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
                              onClick={() => onExcerpt(`证据·${ev.title}`, ev.snippet || ev.summary || ev.title)}
                            >
                              摘录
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

      {/* 4. 决策要素进度轻提示（去掉“第 1/5 问”计数） */}
      {!hasProcess && turn.missing.length > 0 && (
        <div className="guide-missing-line">
          <span className="guide-missing-label">还差：</span>
          <span>{turn.missing.join('、')}</span>
        </div>
      )}

      {/* 5. 严格单题追问 + 直挂快捷选项 */}
      {turn.nextQuestion && (
        <div className="guide-question-box">
          <div className="guide-q-title">
            <span className="guide-q-seat">{turn.nextQuestion.seatLabel}追问</span>
            <p className="guide-q-text">
              <RichText text={turn.nextQuestion.question} />
            </p>
          </div>
          {turn.nextQuestion.whyItMatters && (
            <div className="guide-q-why">为什么关键：{turn.nextQuestion.whyItMatters}</div>
          )}
          {isLatest && !hasProcess && (
            <div className="guide-answer-controls">
              {turn.nextQuestion.quickOptions.length > 0 && (
                <div className="guide-options" role="group" aria-label="快捷回答选项">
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
                  {ZERO_PRESSURE_EXIT_LABEL}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. 底部操控栏：随时直接开辩 + 动态选席透明提示 */}
      {isLatest && !hasProcess && (
        <div className="guide-foot">
          <button
            type="button"
            className="btn primary guide-start-btn"
            disabled={busy}
            onClick={onStartDebate}
          >
            直接让专家团开辩
          </button>
          <span className="guide-roles-hint" title={turn.recommendedRoleSummary}>
            {turn.recommendedRoleSummary}
          </span>
        </div>
      )}
    </article>
  );
}

/** 首轮/追问流式输出中的增量渲染卡（解析 guide.delta 里的 restated 与 preliminaryTake） */
export function StreamingGuideCard({
  rawDelta,
  modelLabel,
}: {
  rawDelta: string;
  modelLabel: string;
}) {
  const preview = extractStreamingGuidePreview(rawDelta);
  return (
    <article className="msg bot guide-card streaming" aria-live="polite">
      <div className="guide-head">
        <div className="guide-head-left">
          <span className="spin" />
          <span className="guide-speaker">总管</span>
          <span className="model-tag">· {modelLabel}</span>
          <span className="guide-topic-pill">正在读你说的话…</span>
        </div>
      </div>
      {preview.restated ? (
        <p className="guide-restated">{preview.restated}</p>
      ) : (
        <p className="meta">在看这是什么事、该请哪几位顾问…</p>
      )}
      {preview.preliminaryTake && (
        <div className="guide-take">
          <div className="guide-sec-label">初步看法（生成中）</div>
          <p className="guide-take-body">{preview.preliminaryTake}</p>
        </div>
      )}
    </article>
  );
}
