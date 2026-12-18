import { useState } from 'react';
import type { AudiencePanelSummary } from '@arkhe/shared-contracts';
import { useAppPrefs } from './i18n';

export interface AudienceCalibrationFormProps {
  panel: AudiencePanelSummary;
  onCalibrate(payload: { observedRate: number; predictedUpper: number; n: number }): Promise<{ k: number; n: number } | null>;
}

export function AudienceCalibrationForm({ panel, onCalibrate }: AudienceCalibrationFormProps) {
  const { t } = useAppPrefs();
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
        setDoneMsg(
          t(`已按真实小测试结果校准（累计实测 ${res.n} 次）`, `Calibrated with real test (${res.n} tests logged)`),
        );
        setOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rp-cal-box">
      <button type="button" className="rp-link-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? t('收起真实数据校准', 'Hide calibration') : t('用真实小测试结果校准预测', 'Calibrate with real test data')}
      </button>
      {doneMsg && <div className="meta num">{doneMsg}</div>}
      {open && (
        <div className="rp-cal-form">
          <div className="rp-cal-grid">
            <label>
              <span>{t('实测付费/意向率（%）', 'Observed buy/intent rate (%)')}</span>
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
              <span>{t('实测接触人数', 'People reached')}</span>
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
            {busy ? t('更新中…', 'Updating…') : t('更新校准参考', 'Update calibration')}
          </button>
        </div>
      )}
    </div>
  );
}
