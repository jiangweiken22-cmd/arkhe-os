import { useEffect, useState } from 'react';
import type { AudienceDraft, AudienceMode, AudienceSegment, PersonaSample } from '@arkhe/shared-contracts';
import { useAppPrefs } from './i18n';

export interface AudienceChipProps {
  draft: AudienceDraft | null;
  busy: boolean;
  onUpdate(body: {
    mode: AudienceMode;
    draft?: Partial<AudienceDraft>;
    importedSamples?: Array<Partial<PersonaSample>>;
  }): Promise<boolean>;
}

export function AudienceChip({ draft, busy, onUpdate }: AudienceChipProps) {
  const { t } = useAppPrefs();
  const mode: AudienceMode = draft?.mode ?? 'off';
  const [segments, setSegments] = useState<AudienceSegment[]>(() => draft?.segments ?? []);
  const [showEditor, setShowEditor] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');

  useEffect(() => {
    setSegments(draft?.segments ?? []);
  }, [draft]);

  const handleSegmentLabel = (idx: number, label: string) => {
    setSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, label } : s)));
  };

  const handleSegmentSharePct = (idx: number, pctStr: string) => {
    const num = Number(pctStr);
    if (!Number.isFinite(num)) return;
    const share = Math.max(0, Math.min(100, num)) / 100;
    setSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, share } : s)));
  };

  const confirmSimulate = () => {
    const rawLines = importText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const importedSamples: Array<Partial<PersonaSample>> | undefined = rawLines.length
      ? rawLines.map((reason) => ({ reason, inMarket: true }))
      : undefined;
    void onUpdate({
      mode: 'simulate',
      draft: { segments },
      ...(importedSamples ? { importedSamples } : {}),
    });
  };

  if (mode === 'off') {
    return (
      <div className="aud-capsule aud-chip">
        <span className="aud-capsule-label">
          {t('顺便模拟 60 位目标客户探探口风（可选）', 'Simulate 60 target buyers for a quick pulse check (optional)')}
        </span>
        <button
          type="button"
          className="capsule-btn"
          disabled={busy}
          onClick={() => void onUpdate({ mode: 'draft' })}
        >
          {busy ? t('生成画像中…', 'Drafting buyers…') : t('开启客户探风', 'Test buyers')}
        </button>
      </div>
    );
  }

  if (mode === 'simulate') {
    const segSummary =
      draft?.summary ||
      segments
        .slice(0, 3)
        .map((s) => `${s.label} ${Math.round(s.share * 100)}%`)
        .join(' · ');
    return (
      <div className="card aud-chip aud-chip-on">
        <div className="aud-chip-row">
          <div className="aud-chip-text">
            <div className="aud-chip-title">
              {t('顺便模拟 60 位目标客户探口风', '60-buyer pulse check')}{' '}
              <span className="ok">{t('✓ 已开启', '✓ On')}</span>
            </div>
            <div className="meta">
              {segSummary ||
                t(
                  '开跑前会先模拟 60 位客户反馈（模拟参考，非真实市场实证）',
                  'Will simulate 60 buyers before advisors speak (simulation, not real sales proof)',
                )}
            </div>
          </div>
          <div className="row">
            <button
              type="button"
              className="btn ghost rp-btn-sm"
              disabled={busy}
              onClick={() => {
                setShowEditor(true);
                void onUpdate({ mode: 'draft' });
              }}
            >
              {t('改改人群', 'Edit groups')}
            </button>
            <button
              type="button"
              className="btn ghost rp-btn-sm"
              disabled={busy}
              onClick={() => void onUpdate({ mode: 'off' })}
            >
              {t('关闭', 'Off')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const summaryLine =
    draft?.summary ||
    segments.map((s) => `${s.label} (${Math.round(s.share * 100)}%)`).join(' / ') ||
    t('已根据你的描述自动匹配 60 位潜在目标客户', 'Matched 60 target buyers from your description');

  return (
    <div className="card aud-chip aud-chip-draft">
      <div className="aud-chip-head">
        <div>
          <div className="aud-chip-title">
            {t('目标客户画像已备好', 'Buyer groups ready')}{' '}
            <span className="rp-est-tag">{t('估算', 'Est.')}</span>
          </div>
          <div className="meta">{summaryLine}</div>
        </div>
        <button
          type="button"
          className="rp-link-btn"
          aria-expanded={showEditor}
          onClick={() => setShowEditor((v) => !v)}
        >
          {showEditor ? t('收起调整', 'Hide editor') : t('改改人群（可选）', 'Edit groups (optional)')}
        </button>
      </div>

      {showEditor && (
        <>
          <div className="aud-seg-editor">
            {segments.map((seg, idx) => (
              <div className="aud-seg-row" key={seg.id}>
                <input
                  type="text"
                  className="rp-input"
                  aria-label={t(`人群分段 ${idx + 1} 名称`, `Group ${idx + 1} name`)}
                  value={seg.label}
                  onChange={(e) => handleSegmentLabel(idx, e.target.value)}
                />
                <div className="aud-pct-wrap">
                  <input
                    type="number"
                    className="rp-input num aud-pct-input"
                    min={0}
                    max={100}
                    step={5}
                    aria-label={t(`人群分段 ${idx + 1} 占比`, `Group ${idx + 1} share`)}
                    value={Math.round(seg.share * 100)}
                    onChange={(e) => handleSegmentSharePct(idx, e.target.value)}
                  />
                  <span className="meta">%</span>
                </div>
                {seg.estimated && <span className="rp-est-tag">{t('估算', 'Est.')}</span>}
              </div>
            ))}
          </div>

          <div className="aud-import-toggle">
            <button type="button" className="rp-link-btn" onClick={() => setShowImport((v) => !v)}>
              {showImport
                ? t('收起自有客户反馈', 'Hide pasted quotes')
                : t('+ 粘贴手头真实客户反馈（可选）', '+ Paste real customer quotes (optional)')}
            </button>
          </div>
          {showImport && (
            <textarea
              className="aud-import-area"
              rows={3}
              placeholder={t(
                '每行一条真实客户反馈原话（会自动隐去人名和金额）',
                'One real customer quote per line (names and amounts are scrubbed automatically)',
              )}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
          )}
        </>
      )}

      <div className="row aud-chip-actions">
        <button type="button" className="btn primary" disabled={busy} onClick={confirmSimulate}>
          {busy ? t('保存中…', 'Saving…') : t('确认开启人群模拟', 'Confirm & enable')}
        </button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void onUpdate({ mode: 'off' })}>
          {t('暂不开启', 'Skip for now')}
        </button>
      </div>
    </div>
  );
}
