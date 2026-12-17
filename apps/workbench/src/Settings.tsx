import {
  EFFORT_LEVELS,
  SEAT_MODEL_WHITELIST,
  type CoachPreference,
  type DiscoveredLocalAgent,
  type EffortLevel,
  type LocalAgentRadarReport,
  type ModelChannelBinding,
  type PrivacyMode,
  type SeatModelId,
} from '@arkhe/shared-contracts';
import type { SeatModelChoice } from './seatModels';
import { copy } from './shellCopy';
import { CloseIcon } from './icons';

export interface SettingsProps {
  bindings: readonly ModelChannelBinding[];
  localRadar?: LocalAgentRadarReport | null;
  privacyMode?: PrivacyMode;
  coachPreference?: CoachPreference;
  onChange(seatId: string, patch: Partial<SeatModelChoice>): void;
  onReset(): void;
  onRefreshRadar?(): void;
  onTogglePrivacyMode?(mode: PrivacyMode): void;
  onToggleCoachPreference?(enabled: boolean): void;
  onClose(): void;
}

const SOURCE_LABELS: Record<DiscoveredLocalAgent['source'], string> = {
  orca_bot: '本机自带帮手',
  claude_agent: '深度思考帮手',
  codex_cli: '写代码帮手',
  dsh_gateway: '本机快通道',
  doubao_minimax: '对话表达帮手',
  ollama_local: '纯本机离线模型',
};

/** 顾问背后模型设置与隐私开关（M3.2 已解除 5 模型白名单限制，自动列出本机全部可用帮手）。 */
export function Settings({
  bindings,
  localRadar = null,
  privacyMode = 'masked',
  coachPreference = { enabled: true, dismissCount: 0 },
  onChange,
  onReset,
  onRefreshRadar,
  onTogglePrivacyMode,
  onToggleCoachPreference,
  onClose,
}: SettingsProps) {
  const discoveredAgents = localRadar?.agents ?? [];
  const allModelIds = [
    ...new Set<string>([
      ...SEAT_MODEL_WHITELIST,
      ...discoveredAgents.map((a) => a.modelId),
      ...bindings.flatMap((b) => [b.primaryModel, b.fallbackModel]),
    ]),
  ];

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

        {/* 隐私保护与纯本机断网绝密模式 */}
        <div className="setting-group">
          <div className="name">隐私与安全</div>
          <div className="field wide">
            <button
              type="button"
              className={`btn ${privacyMode === 'masked' ? 'primary' : 'ghost'}`}
              onClick={() => onTogglePrivacyMode?.('masked')}
            >
              隐私：自动隐去真名真账
            </button>
            <button
              type="button"
              className={`btn ${privacyMode === 'offline_confidential' ? 'primary' : 'ghost'}`}
              onClick={() => onTogglePrivacyMode?.('offline_confidential')}
            >
              纯本机模式（断网，谁也看不到）
            </button>
          </div>
          {onToggleCoachPreference && (
            <label className="setting-check">
              <input
                type="checkbox"
                checked={coachPreference.enabled}
                onChange={(e) => onToggleCoachPreference(e.target.checked)}
              />
              <span>遇到坏消息时给我一句私下的话</span>
            </label>
          )}
        </div>

        {/* 本机全生态帮手雷达 */}
        <div className="setting-group">
          <div className="setting-head-row">
            <div className="name">
              本机已接入帮手（<span className="num">{discoveredAgents.length}</span> 个）
            </div>
            {onRefreshRadar && (
              <button type="button" className="rp-link-btn" onClick={onRefreshRadar}>
                重新扫描本机帮手
              </button>
            )}
          </div>
          {discoveredAgents.length === 0 ? (
            <div className="meta">
              还没有扫到额外本机帮手。点右上角“重新扫描本机帮手”看看这台电脑里装了哪些 AI。
            </div>
          ) : (
            <div className="radar-list">
              {discoveredAgents.slice(0, 8).map((ag) => (
                <div className="radar-row" key={ag.id}>
                  <span className="radar-name">{ag.name}</span>
                  <span className="meta">{SOURCE_LABELS[ag.source]}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <datalist id="arkhe-unlocked-models">
          {allModelIds.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>

        {bindings.map((b) => (
          <div className="setting-group" key={b.seatId}>
            <div className="name">{b.seatLabel['zh-CN']}</div>
            <div className="field wide">
              <span>{copy.settings.primary}</span>
              <input
                list="arkhe-unlocked-models"
                value={b.primaryModel}
                aria-label={`${b.seatLabel['zh-CN']} 主用模型`}
                onChange={(e) => onChange(b.seatId, { primaryModel: e.target.value as SeatModelId })}
              />
              <span>{copy.settings.fallback}</span>
              <input
                list="arkhe-unlocked-models"
                value={b.fallbackModel}
                aria-label={`${b.seatLabel['zh-CN']} 备用模型`}
                onChange={(e) => onChange(b.seatId, { fallbackModel: e.target.value as SeatModelId })}
              />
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
