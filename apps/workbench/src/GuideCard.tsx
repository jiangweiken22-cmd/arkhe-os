import { useState } from 'react';
import type { GuideTurn } from '@arkhe/shared-contracts';
import { formatSeconds } from './format';
import { extractStreamingGuidePreview, formatModelBadge } from './m19Helpers';
import { RichText } from './RichText';

export interface GuideCardProps {
  turn: GuideTurn;
  isLatest: boolean;
  hasProcess: boolean;
  busy: boolean;
  isOfflineReplay?: boolean;
  onQuickReply(text: string): void;
  onStartDebate(): void;
  onExcerpt?(label: string, text: string): void;
}

export function GuideCard({
  turn,
  isLatest,
  hasProcess,
  busy,
  isOfflineReplay,
  onQuickReply,
  onStartDebate,
  onExcerpt,
}: GuideCardProps) {
  const [metaOpen, setMetaOpen] = useState(false);
  const modelLabel = formatModelBadge(turn.modelUsed, {
    isOfflineReplay,
    liveModel: turn.liveModel,
  });
  const takeText = turn.preliminaryTake?.trim() || (turn.turn === 1 ? turn.diagnosis?.trim() || '' : '');
  const diagnosisText = turn.diagnosis?.trim() || '';
  const showDiagnosis = Boolean(diagnosisText) && (turn.turn > 1 || !takeText) && diagnosisText !== takeText;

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
          {isLatest && !hasProcess && turn.nextQuestion.quickOptions.length > 0 && (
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
          <span className="guide-topic-pill">正在拆解与分诊…</span>
        </div>
      </div>
      {preview.restated ? (
        <p className="guide-restated">{preview.restated}</p>
      ) : (
        <p className="meta">正在阅读你的原话、识别议题类型并选配对口专家席位…</p>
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
