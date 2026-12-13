import { useState } from 'react';
import type { AudiencePanelSummary } from '@arkhe/shared-contracts';

export interface AudienceCalibrationFormProps {
  panel: AudiencePanelSummary;
  onCalibrate(payload: { observedRate: number; predictedUpper: number; n: number }): Promise<{ k: number; n: number } | null>;
}

export function AudienceCalibrationForm({ panel, onCalibrate }: AudienceCalibrationFormProps) {
  const [open, setOpen] = useState(false);
  const [ratePct, setRatePct] = useState('15');
  const [sampleN, setSampleN] = useState('20');
  const [busy, setBusy] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const submit = async () => {
    const rate = Number(ratePct);
    const n = Number(sampleN);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100 || !Number.isFinite(n) || n <= 0) return;
    setBusy(true);
    try {
      const upper = Math.max(0.01, panel.willingness.upper);
      const res = await onCalibrate({
        observedRate: Math.min(upper, rate / 100),
        predictedUpper: upper,
        n: Math.round(n),
      });
      if (res) {
        setDoneMsg(`已更新校准系数 k=${res.k.toFixed(2)}（累计校准 ${res.n} 次）`);
        setOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rp-cal-box">
      <button type="button" className="rp-link-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? '收起真实数据校准' : '填入真实小测试转化数据校准系数'}
      </button>
      {doneMsg && <div className="meta num">{doneMsg}</div>}
      {open && (
        <div className="rp-cal-form">
          <div className="rp-cal-grid">
            <label>
              <span>实测转化率（%）</span>
              <input
                type="number"
                className="rp-input num"
                min={0}
                max={100}
                step={1}
                value={ratePct}
                onChange={(e) => setRatePct(e.target.value)}
              />
            </label>
            <label>
              <span>实测样本数 n</span>
              <input
                type="number"
                className="rp-input num"
                min={1}
                step={1}
                value={sampleN}
                onChange={(e) => setSampleN(e.target.value)}
              />
            </label>
          </div>
          <button type="button" className="btn primary rp-btn-sm" disabled={busy} onClick={() => void submit()}>
            {busy ? '更新中…' : '更新贝叶斯系数'}
          </button>
        </div>
      )}
    </div>
  );
}
