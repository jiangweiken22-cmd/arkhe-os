import { useEffect, useState } from 'react';
import type { ShareBriefView } from '@arkhe/shared-contracts';
import { fetchServerRedactedShare } from './api';
import { decodeRedactedBrief, type RedactedBriefPayload } from './redactedShare';
import { useAppPrefs } from './i18n';

export interface RedactedShareViewProps {
  encodedBrief?: string;
  shareToken?: string;
}

function normalizeServerBrief(raw: ShareBriefView): RedactedBriefPayload {
  const isEn = raw.locale === 'en-US';
  return {
    v: 1,
    locale: isEn ? 'en-US' : 'zh-CN',
    currency: isEn ? 'USD' : 'CNY',
    hideAmounts: Boolean(raw.maskAmounts),
    idea: raw.idea,
    verdict: raw.verdict ?? 'watch',
    verdictLabel: raw.verdictLabel,
    headline: raw.summaryPoints?.[0] ?? '',
    owner: raw.owner || (isEn ? 'TBD' : '待定'),
    stopLossText: raw.stopLossDisplay,
    reviewDatesText: '',
    reasons: Array.isArray(raw.summaryPoints) ? raw.summaryPoints : [],
    dissents: Array.isArray(raw.opponents)
      ? raw.opponents.map((op) => ({
          seat: op.veto ? `${op.seatName} (${isEn ? 'Hold flag' : '一票叫停'})` : op.seatName,
          claim: op.claim,
        }))
      : [],
    flips: [],
    action48h: {
      hypothesis: '',
      minimalTest: raw.firstStep48h ?? '',
      passSignal: '',
    },
    humanOpinions: [],
    createdAt: raw.createdAt,
  };
}

export function RedactedShareView({ encodedBrief, shareToken }: RedactedShareViewProps) {
  const { locale, toggleLocale, t } = useAppPrefs();
  const [payload, setPayload] = useState<RedactedBriefPayload | null>(() =>
    encodedBrief ? decodeRedactedBrief(encodedBrief) : null,
  );
  const [loading, setLoading] = useState(Boolean(shareToken && !encodedBrief));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (encodedBrief) {
      const decoded = decodeRedactedBrief(encodedBrief);
      setPayload(decoded);
      setError(decoded ? null : t('这个简报链接无效或已损坏', 'This share link is invalid or corrupted.'));
      setLoading(false);
      return;
    }
    if (!shareToken) return;
    let alive = true;
    setLoading(true);
    void fetchServerRedactedShare(shareToken)
      .then((res) => {
        if (!alive) return;
        if (res && typeof res === 'object' && 'verdictLabel' in res) {
          if ('summaryPoints' in res || 'stopLossDisplay' in res) {
            setPayload(normalizeServerBrief(res));
          } else {
            setPayload(res as unknown as RedactedBriefPayload);
          }
        } else {
          setError(t('未找到对应的只读简报，可能已过期', 'Read-only brief not found or expired.'));
        }
      })
      .catch(() => {
        if (alive) setError(t('无法加载只读简报，请确认链接有效', 'Could not load this read-only brief.'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [encodedBrief, shareToken, t]);

  return (
    <div className="share-view-page">
      <div className="share-view-card">
        <div className="share-view-head">
          <div className="share-view-badges">
            <span className="brand">{t('源策', 'ArkheOS')}</span>
            <span className="share-ro-badge">
              {t('只读简报 · 已自动排除私密提示', 'Read-only brief · Private notes excluded')}
            </span>
          </div>
          <button type="button" className="lang-pill" onClick={toggleLocale}>
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </button>
        </div>

        {loading ? (
          <div className="meta">{t('正在加载只读简报…', 'Loading read-only brief…')}</div>
        ) : error || !payload ? (
          <div className="m34-error-box" role="alert">
            {error ?? t('链接无效', 'Invalid link')}
          </div>
        ) : (
          <div className="share-view-body">
            <h1 className="share-view-title">{payload.idea}</h1>
            <div className="share-verdict-row">
              <span className={`v-word v-${payload.verdict}`}>
                {locale === 'en-US'
                  ? ({
                      go: 'Go ahead',
                      pilot: 'Run a small test',
                      watch: 'Hold & watch',
                      graveyard: 'Hold off',
                      blocked: 'Red-flag hold',
                    }[payload.verdict] ?? payload.verdictLabel)
                  : payload.verdictLabel}
              </span>
              <span className="share-headline">{payload.headline}</span>
            </div>

            <div className="share-meta-row num">
              <span>
                {t('负责人：', 'Owner: ')}
                {payload.owner}
              </span>
              <span>
                {t('止损上限：', 'Stop-loss: ')}
                {locale === 'en-US' && payload.stopLossText.includes('已脱敏')
                  ? '[Amount hidden]'
                  : payload.stopLossText}
              </span>
              {payload.hideAmounts && (
                <span className="share-hidden-tag">{t('具体金额已隐藏', 'Amounts hidden')}</span>
              )}
            </div>

            {payload.reasons.length > 0 && (
              <section className="share-sec">
                <h3>{t('主张推进的理由', 'Case for moving forward')}</h3>
                <ul>
                  {payload.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </section>
            )}

            {payload.dissents.length > 0 && (
              <section className="share-sec">
                <h3>{t('泼冷水与不同意见', 'Pushback & risks')}</h3>
                <ul>
                  {payload.dissents.map((d, i) => (
                    <li key={i}>
                      <b>{d.seat}</b>：{d.claim}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {payload.action48h && (payload.action48h.hypothesis || payload.action48h.minimalTest || payload.action48h.passSignal) && (
              <section className="share-sec">
                <h3>{t('48 小时最小验证', 'First 48-hour test')}</h3>
                {payload.action48h.hypothesis && (
                  <p>
                    <b>{t('要测的假设：', 'Hypothesis: ')}</b>
                    {payload.action48h.hypothesis}
                  </p>
                )}
                {payload.action48h.minimalTest && (
                  <p>
                    <b>{t('最小测法：', 'Cheapest test: ')}</b>
                    {payload.action48h.minimalTest}
                  </p>
                )}
                {payload.action48h.passSignal && (
                  <p>
                    <b>{t('过关信号：', 'Pass signal: ')}</b>
                    {payload.action48h.passSignal}
                  </p>
                )}
              </section>
            )}

            {payload.flips.length > 0 && (
              <section className="share-sec">
                <h3>{t('什么情况下结论会反转', 'What would change this call')}</h3>
                <ul>
                  {payload.flips.map((f, i) => (
                    <li key={i}>
                      <b>{f.seat}</b>：{f.condition}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
