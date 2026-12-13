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

export function AudienceChip({ draft, busy, onUpdate }: AudienceChipProps) {
  const mode: AudienceMode = draft?.mode ?? 'off';
  const [segments, setSegments] = useState<AudienceSegment[]>(() => draft?.segments ?? []);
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
      <div className="card aud-chip">
        <div className="aud-chip-row">
          <div className="aud-chip-text">
            <div className="aud-chip-title">目标人群模拟（可选）</div>
            <div className="meta">默认关闭，直接推演；开启后开跑前先模拟 60 位目标人群作答</div>
          </div>
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => void onUpdate({ mode: 'draft' })}
          >
            {busy ? '生成中…' : '生成人群画像并开启模拟'}
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'simulate') {
    const segCount = draft?.segments.length ?? segments.length;
    return (
      <div className="card aud-chip aud-chip-on">
        <div className="aud-chip-row">
          <div className="aud-chip-text">
            <div className="aud-chip-title">
              目标人群模拟 <span className="ok">✓ 已开启</span>
            </div>
            <div className="meta">
              已配置 {segCount} 个人群分段（模拟，非实证），将在推演前运行并点亮右侧「人群」页签
            </div>
          </div>
          <div className="row">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void onUpdate({ mode: 'draft' })}>
              调整
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void onUpdate({ mode: 'off' })}>
              关闭
            </button>
          </div>
        </div>
      </div>
    );
  }

  // mode === 'draft'
  return (
    <div className="card aud-chip aud-chip-draft">
      <div className="aud-chip-head">
        <div>
          <div className="aud-chip-title">目标人群画像草稿（由第 1 问派生）</div>
          {draft?.summary && <div className="meta">{draft.summary}</div>}
        </div>
        <span className="rp-est-tag">估算</span>
      </div>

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
          {showImport ? '收起自有样本粘贴' : '+ 粘贴自有脱敏样本摘要（可选）'}
        </button>
      </div>
      {showImport && (
        <textarea
          className="aud-import-area"
          rows={3}
          placeholder="每行一条客户真实反馈摘要（服务端会自动脱敏人名与金额）"
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
        />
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
