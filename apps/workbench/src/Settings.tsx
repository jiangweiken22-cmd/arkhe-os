import { EFFORT_LEVELS, SEAT_MODEL_WHITELIST, type EffortLevel, type ModelChannelBinding, type SeatModelId } from '@arkhe/shared-contracts';
import type { SeatModelChoice } from './seatModels';
import { copy } from './shellCopy';
import { CloseIcon } from './icons';

export interface SettingsProps {
  bindings: readonly ModelChannelBinding[];
  onChange(seatId: string, patch: Partial<SeatModelChoice>): void;
  onReset(): void;
  onClose(): void;
}

/** 席位模型设置。改动只对之后新建的会话生效（服务端在创建会话时读取）。 */
export function Settings({ bindings, onChange, onReset, onClose }: SettingsProps) {
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-label={copy.settings.title}>
        <div className="dialog-head">
          <span className="t">{copy.settings.title}</span>
          <button className="icon-btn" aria-label={copy.settings.close} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        {bindings.map((b) => (
          <div className="setting-group" key={b.seatId}>
            <div className="name">{b.seatLabel['zh-CN']}</div>
            <div className="field wide">
              <span>{copy.settings.primary}</span>
              <select
                value={b.primaryModel}
                onChange={(e) => onChange(b.seatId, { primaryModel: e.target.value as SeatModelId })}
              >
                {SEAT_MODEL_WHITELIST.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <span>{copy.settings.fallback}</span>
              <select
                value={b.fallbackModel}
                onChange={(e) => onChange(b.seatId, { fallbackModel: e.target.value as SeatModelId })}
              >
                {SEAT_MODEL_WHITELIST.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <span>{copy.settings.effort}</span>
              <select value={b.effort} onChange={(e) => onChange(b.seatId, { effort: e.target.value as EffortLevel })}>
                {EFFORT_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ))}
        <div className="dialog-foot">
          <div className="row">
            <button className="btn ghost" onClick={onReset}>
              {copy.settings.reset}
            </button>
            <button className="btn primary" onClick={onClose}>
              {copy.settings.close}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
