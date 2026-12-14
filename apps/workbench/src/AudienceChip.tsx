import { useEffect, useState } from 'react';
import type { AudienceDraft, AudienceMode, AudienceSegment, PersonaSample } from '@arkhe/shared-contracts';

export interface AudienceChipProps {
  draft: AudienceDraft | null;
  busy: boolean;
  onUpdate(body: {
    mode: AudienceMode;
    draft?: Partial<AudienceDraft>;
    importedSamples?: Array<Partial<PersonaSample>>;
  }): Promise<boolean>;
}

/**
 * M1.8 零学习成本目标人群调研开关胶囊：
 * - 默认折叠为单行口语开关，不摊开多格表单；
 * - 开启草稿后只展示一句话画像摘要，详细人群比例与自有样本粘贴收在“改改人群（可选）”折叠区。
 */
export function AudienceChip({ draft, busy, onUpdate }: AudienceChipProps) {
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
        <span className="aud-capsule-label">顺便模拟 60 位目标客户探探口风（可选）</span>
        <button
          type="button"
          className="capsule-btn"
          disabled={busy}
          onClick={() => void onUpdate({ mode: 'draft' })}
        >
          {busy ? '生成画像中…' : '开启客户探风'}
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
              顺便模拟 60 位目标客户探口风 <span className="ok">✓ 已开启</span>
            </div>
            <div className="meta">{segSummary || '开跑前会先模拟 60 位客户反馈（模拟参考，非真实市场实证）'}</div>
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
              改改人群
            </button>
            <button
              type="button"
              className="btn ghost rp-btn-sm"
              disabled={busy}
              onClick={() => void onUpdate({ mode: 'off' })}
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    );
  }

  // mode === 'draft'：默认只显示清晰的一句话画像摘要 + 确认按钮，细项编辑折叠在「改改人群（可选）」
  const summaryLine =
    draft?.summary ||
    segments.map((s) => `${s.label}（约 ${Math.round(s.share * 100)}%）`).join('、') ||
    '已根据你的描述自动匹配 60 位潜在目标客户';

  return (
    <div className="card aud-chip aud-chip-draft">
      <div className="aud-chip-head">
        <div>
          <div className="aud-chip-title">
            目标客户画像已备好 <span className="rp-est-tag">估算</span>
          </div>
          <div className="meta">{summaryLine}</div>
        </div>
        <button
          type="button"
          className="rp-link-btn"
          aria-expanded={showEditor}
          onClick={() => setShowEditor((v) => !v)}
        >
          {showEditor ? '收起调整' : '改改人群（可选）'}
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
                  aria-label={`人群分段 ${idx + 1} 名称`}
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
                    aria-label={`人群分段 ${idx + 1} 占比`}
                    value={Math.round(seg.share * 100)}
                    onChange={(e) => handleSegmentSharePct(idx, e.target.value)}
                  />
                  <span className="meta">%</span>
                </div>
                {seg.estimated && <span className="rp-est-tag">估算</span>}
              </div>
            ))}
          </div>

          <div className="aud-import-toggle">
            <button type="button" className="rp-link-btn" onClick={() => setShowImport((v) => !v)}>
              {showImport ? '收起自有客户反馈' : '+ 粘贴手头真实客户反馈（可选）'}
            </button>
          </div>
          {showImport && (
            <textarea
              className="aud-import-area"
              rows={3}
              placeholder="每行一条真实客户反馈原话（会自动隐去人名和金额）"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
          )}
        </>
      )}

      <div className="row aud-chip-actions">
        <button type="button" className="btn primary" disabled={busy} onClick={confirmSimulate}>
          {busy ? '保存中…' : '确认开启人群模拟'}
        </button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void onUpdate({ mode: 'off' })}>
          暂不开启
        </button>
      </div>
    </div>
  );
}
