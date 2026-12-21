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
import { CURRENCIES, type CurrencyCode } from '@arkhe/i18n-locales';
import type { SeatModelChoice } from './seatModels';
import { getCopy } from './shellCopy';
import { CloseIcon } from './icons';
import { plainSeatName, useAppPrefs } from './i18n';

export interface SettingsProps {
  bindings: readonly ModelChannelBinding[];
  localRadar?: LocalAgentRadarReport | null;
  privacyMode?: PrivacyMode;
  coachPreference?: CoachPreference;
  onChange(seatId: string, patch: Partial<SeatModelChoice>): void;
  onReset(): void;
  onRefreshRadar?(): void;
  onApplyRecommendedBindings?(): void;
  onTogglePrivacyMode?(mode: PrivacyMode): void;
  onToggleCoachPreference?(enabled: boolean): void;
  onClose(): void;
}

const SOURCE_LABELS_ZH: Record<DiscoveredLocalAgent['source'], string> = {
  orca_bot: '本机自带帮手',
  claude_agent: '深度思考帮手',
  codex_cli: '写代码帮手',
  dsh_gateway: '本机快通道',
  doubao_minimax: '对话表达帮手',
  ollama_local: '纯本机离线模型',
};

const SOURCE_LABELS_EN: Record<DiscoveredLocalAgent['source'], string> = {
  orca_bot: 'Built-in helper',
  claude_agent: 'Deep-thinking helper',
  codex_cli: 'Coding helper',
  dsh_gateway: 'Fast local route',
  doubao_minimax: 'Conversation helper',
  ollama_local: 'Offline local model',
};

function effortLabel(level: EffortLevel, isEn: boolean): string {
  const raw = String(level);
  if (raw === 'low' || raw === 'high') return isEn ? 'Quick' : '快聊';
  if (raw === 'medium' || raw === 'xhigh') return isEn ? 'Balanced' : '标准';
  if (raw === 'max') return isEn ? 'Deep' : '深想';
  return isEn ? 'Balanced' : '标准';
}

export function Settings({
  bindings,
  localRadar = null,
  privacyMode = 'masked',
  coachPreference = { enabled: true, dismissCount: 0 },
  onChange,
  onReset,
  onRefreshRadar,
  onApplyRecommendedBindings,
  onTogglePrivacyMode,
  onToggleCoachPreference,
  onClose,
}: SettingsProps) {
  const { locale, isEn, setLocale, edition, setEdition, currency, setCurrency, t } = useAppPrefs();
  const c = getCopy(locale);
  const sourceLabels = isEn ? SOURCE_LABELS_EN : SOURCE_LABELS_ZH;

  const discoveredAgents = localRadar?.agents ?? [];
  const hasRecommended = Boolean(
    localRadar?.recommendedSeatBindings && Object.keys(localRadar.recommendedSeatBindings).length > 0,
  );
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
      <div className="dialog" role="dialog" aria-modal="true" aria-label={c.settings.title}>
        <div className="dialog-head">
          <span className="t">{c.settings.title}</span>
          <button className="icon-btn" aria-label={c.settings.close} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        {/* Language, Edition & Currency */}
        <div className="setting-group">
          <div className="name">{t('语言、模式与币种', 'Language, Mode & Currency')}</div>
          <div className="field">
            <span>{t('界面语言', 'Language')}</span>
            <div className="row">
              <button
                type="button"
                className={`btn ${locale === 'zh-CN' ? 'primary' : 'ghost'}`}
                onClick={() => setLocale('zh-CN')}
              >
                简体中文
              </button>
              <button
                type="button"
                className={`btn ${locale === 'en-US' ? 'primary' : 'ghost'}`}
                onClick={() => setLocale('en-US')}
              >
                English
              </button>
            </div>
          </div>
          <div className="field">
            <span>{t('思考入口', 'Mode')}</span>
            <div className="row">
              <button
                type="button"
                className={`btn ${edition === 'executive' ? 'primary' : 'ghost'}`}
                onClick={() => setEdition('executive')}
              >
                {t('成人决策模式', 'Adult Pro')}
              </button>
              <button
                type="button"
                className={`btn ${edition === 'spark' ? 'primary' : 'ghost'}`}
                onClick={() => setEdition('spark')}
              >
                {t('少年思考模式', 'Youth Spark')}
              </button>
            </div>
          </div>
          <div className="field">
            <span>{t('默认币种', 'Currency')}</span>
            <div className="tt-currency-pills">
              {CURRENCIES.map((cur) => (
                <button
                  key={cur.code}
                  type="button"
                  className={`tt-cur-pill${currency === cur.code ? ' on' : ''}`}
                  onClick={() => setCurrency(cur.code as CurrencyCode)}
                >
                  {cur.symbol} {cur.code}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Privacy & Safety */}
        <div className="setting-group">
          <div className="name">{t('隐私与安全', 'Privacy & safety')}</div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className={`btn ${privacyMode === 'masked' ? 'primary' : 'ghost'}`}
              onClick={() => onTogglePrivacyMode?.('masked')}
            >
              {t('隐私：自动隐去真名真账', 'Auto-mask real names & numbers')}
            </button>
            <button
              type="button"
              className={`btn ${privacyMode === 'offline_confidential' ? 'primary' : 'ghost'}`}
              onClick={() => onTogglePrivacyMode?.('offline_confidential')}
            >
              {t('纯本机模式（断网，谁也看不到）', 'Local-only mode (offline)')}
            </button>
          </div>
          {onToggleCoachPreference && (
            <label className="setting-check">
              <input
                type="checkbox"
                checked={coachPreference.enabled}
                onChange={(e) => onToggleCoachPreference(e.target.checked)}
              />
              <span>{t('遇到坏消息时给我一句私下的话', 'Show a private supportive note when risks look tough')}</span>
            </label>
          )}
        </div>

        {/* Local helpers radar + One-click auto-assign */}
        <div className="setting-group">
          <div className="setting-head-row">
            <div className="name">
              {t('本机已接入帮手', 'Connected local helpers')}（<span className="num">{discoveredAgents.length}</span>）
            </div>
            <div className="row">
              {onApplyRecommendedBindings && (
                <button
                  type="button"
                  className="btn primary rp-btn-sm"
                  disabled={!hasRecommended}
                  title={
                    hasRecommended
                      ? t('按每个帮手的专长自动配给各位顾问', 'Match local helpers to advisors by strength')
                      : t('先点击重新扫描发现本机帮手', 'Scan for local helpers first')
                  }
                  onClick={onApplyRecommendedBindings}
                >
                  {t('一键按专长自动配好帮手', 'Auto-Assign Local Helpers')}
                </button>
              )}
              {onRefreshRadar && (
                <button type="button" className="rp-link-btn" onClick={onRefreshRadar}>
                  {t('重新扫描本机帮手', 'Rescan')}
                </button>
              )}
            </div>
          </div>
          {discoveredAgents.length === 0 ? (
            <div className="meta">
              {t(
                '还没有扫到额外本机帮手。点右上角“重新扫描本机帮手”看看这台电脑里装了哪些 AI。',
                'No extra local helpers detected yet. Click Rescan to check what is installed on this machine.',
              )}
            </div>
          ) : (
            <div className="radar-list">
              {discoveredAgents.slice(0, 8).map((ag) => (
                <div className="radar-row" key={ag.id}>
                  <span className="radar-name">{ag.name}</span>
                  <span className="meta">{sourceLabels[ag.source]}</span>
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

        {bindings.map((b) => {
          const displayName = plainSeatName(b.seatId, undefined, locale, edition);
          return (
            <div className="setting-group" key={b.seatId}>
              <div className="name">{displayName}</div>
              <div className="field wide">
                <span>{c.settings.primary}</span>
                <input
                  list="arkhe-unlocked-models"
                  value={b.primaryModel}
                  aria-label={t(`${displayName} 主用模型`, `${displayName} primary model`)}
                  onChange={(e) => onChange(b.seatId, { primaryModel: e.target.value as SeatModelId })}
                />
                <span>{c.settings.fallback}</span>
                <input
                  list="arkhe-unlocked-models"
                  value={b.fallbackModel}
                  aria-label={t(`${displayName} 备用模型`, `${displayName} fallback model`)}
                  onChange={(e) => onChange(b.seatId, { fallbackModel: e.target.value as SeatModelId })}
                />
              </div>
              <div className="field">
                <span>{c.settings.effort}</span>
                <select
                  value={b.effort}
                  aria-label={t(`${displayName} 思考深度`, `${displayName} depth`)}
                  onChange={(e) => onChange(b.seatId, { effort: e.target.value as EffortLevel })}
                >
                  {EFFORT_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {effortLabel(level, isEn)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          );
        })}
        <div className="dialog-foot">
          <div className="row">
            <button className="btn ghost" onClick={onReset}>
              {c.settings.reset}
            </button>
            <button className="btn primary" onClick={onClose}>
              {c.settings.close}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
