import { useEffect, useState } from 'react';
import {
  CORE_SEATS,
  isGuestSeat,
  MAX_GUEST_SEATS,
  MAX_PERSONA_TOTAL_LEN,
  MAX_SEAT_FOCUS_LEN,
  personaTextLength,
  type CoreSeat,
  type PersonaCard,
  type SeatSpec,
} from '@arkhe/shared-contracts';
import type { ExtendedPersonaCard } from './m18Types';
import { useAppPrefs } from './i18n';
import { seatName } from './shellCopy';
import { ChevronRightIcon, PlusIcon } from './icons';

export interface GuestDraft {
  id?: string;
  slug?: string;
  name: string;
  focus?: string;
  persona: ExtendedPersonaCard;
}

export interface SeatPreset {
  id: string;
  label: string;
  labelEn: string;
  shortLabel: string;
  shortLabelEn: string;
  desc: string;
  descEn: string;
  coreFocus: Partial<Record<CoreSeat, string>>;
  guests: GuestDraft[];
}

export const SEAT_PRESETS: readonly SeatPreset[] = [
  {
    id: 'pricing',
    label: '新品定价组',
    labelEn: 'Pricing Check',
    shortLabel: '新品定价班子',
    shortLabelEn: 'Pricing Team',
    desc: '盯住定价高低、毛利空间和客户复购',
    descEn: 'Focus on price points, profit margin, and repeat buying',
    coreFocus: {
      ceo: '重点检验新品定价高低、客户愿不愿意掏钱和首月复购',
      cost_analyst: '重点算清定价下调 20% 后的毛利和现金安全垫',
    },
    guests: [
      {
        slug: 'pricing-advisor',
        name: '消费品定价专家',
        persona: {
          mentalModel: '拿客户心里觉得划算的价位和换掉旧方案的麻烦程度来定新价',
          heuristics: '先用小批量阶梯价测真实成交，再用复购校准价格带',
          redLines: '拒绝靠亏本补贴换来的假热闹',
          tone: '简洁直接，用数字和真实成交说话',
          blindSpots: '对纯品牌情绪溢价偏保守',
          simulatedDisclaimer: true,
        },
      },
    ],
  },
  {
    id: 'fundraising',
    label: '融资谈判组',
    labelEn: 'Fundraising Check',
    shortLabel: '融资谈判班子',
    shortLabelEn: 'Funding Team',
    desc: '盯住增长进度、估值合理性与条款底线',
    descEn: 'Focus on growth proof, valuation sense, and contract red lines',
    coreFocus: {
      ceo: '重点检验核心增长故事和 12 个月目标能不能经得住追问',
      legal_ip: '重点核查对赌、退出分配顺序、股份稀释与控制权底线条款',
    },
    guests: [
      {
        slug: 'vc-partner',
        name: '早期机构投资人',
        persona: {
          mentalModel: '从市场天花板、每卖一单赚不赚钱和团队护城河反推回报空间',
          heuristics: '优先看真实留存和净现金回流，剔除一次性补贴造出的增长',
          redLines: '不投没有清晰验证路径或只靠单一渠道的项目',
          tone: '犀利追问关键假设，直指生意最薄弱环节',
          blindSpots: '偏爱高速增长，可能低估稳健赚钱的小生意',
          simulatedDisclaimer: true,
        },
      },
    ],
  },
  {
    id: 'stop-loss',
    label: '砍业务止损组',
    labelEn: 'Cut-Loss Check',
    shortLabel: '砍业务止损班子',
    shortLabelEn: 'Stop-Loss Team',
    desc: '盯住退出成本、继续拖的现金出血与团队收口',
    descEn: 'Focus on exit cost, ongoing cash bleed, and clean team transition',
    coreFocus: {
      cost_analyst: '重点算清立刻关停的违约成本和再拖 6 个月会多亏多少钱',
      hrd: '重点评估团队调整方案、核心成员转岗与合规风险',
    },
    guests: [
      {
        slug: 'turnaround-advisor',
        name: '业务重组顾问',
        persona: {
          mentalModel: '不纠结已经花掉的钱，只比继续投入和现在有序退出哪个更少亏',
          heuristics: '说好亏到多少就停，到点没达标就真停，不找理由',
          redLines: '禁止用赚钱业务持续给看不到拐点的亏损盘子输血',
          tone: '冷静克制，拒绝感情用事和模糊拖延',
          blindSpots: '容易忽略长期口碑和团队士气的间接影响',
          simulatedDisclaimer: true,
        },
      },
    ],
  },
];

function emptyPersona(): ExtendedPersonaCard {
  return {
    mentalModel: '',
    heuristics: '',
    redLines: '',
    tone: '',
    blindSpots: '',
    simulatedDisclaimer: true,
  };
}

export interface SeatsConfigPanelProps {
  seats: readonly SeatSpec[];
  saving: boolean;
  onSave(payload: { coreFocus: Partial<Record<CoreSeat, string>>; guests: GuestDraft[] }): Promise<boolean>;
  /** 统一收口到 PartnerDistillPanel 的合伙人分身与谈判练手入口 */
  onOpenPartnerDistill?(): void;
}

export function SeatsConfigPanel({
  seats,
  saving,
  onSave,
  onOpenPartnerDistill,
}: SeatsConfigPanelProps) {
  const { locale, isEn, t } = useAppPrefs();
  const [coreFocus, setCoreFocus] = useState<Partial<Record<CoreSeat, string>>>({});
  const [guests, setGuests] = useState<GuestDraft[]>([]);
  const [expandedCore, setExpandedCore] = useState<CoreSeat | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guestDetailOpen, setGuestDetailOpen] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const nextFocus: Partial<Record<CoreSeat, string>> = {};
    const nextGuests: GuestDraft[] = [];
    for (const s of seats) {
      if (isGuestSeat(s.id)) {
        nextGuests.push({
          id: s.id,
          slug: s.id.slice('guest:'.length),
          name: s.name,
          focus: s.focus,
          persona: s.persona ? { ...(s.persona as ExtendedPersonaCard) } : emptyPersona(),
        });
      } else if (s.focus) {
        nextFocus[s.id] = s.focus;
      }
    }
    setCoreFocus(nextFocus);
    setGuests(nextGuests);
    setGuestDetailOpen({});
    setDirty(false);
    setError(null);
  }, [seats]);

  const applyStandard = () => {
    setCoreFocus({});
    setGuests([]);
    setDirty(true);
    setError(null);
  };

  const applyPreset = (preset: SeatPreset) => {
    setCoreFocus({ ...preset.coreFocus });
    setGuests(preset.guests.map((g) => ({ ...g, persona: { ...g.persona } })));
    setDirty(true);
    setError(null);
  };

  const addGuest = () => {
    if (guests.length >= MAX_GUEST_SEATS) return;
    setGuests((prev) => [
      ...prev,
      {
        name: isEn ? `Guest Advisor ${prev.length + 1}` : `特邀顾问 ${prev.length + 1}`,
        persona: emptyPersona(),
      },
    ]);
    setShowAdvanced(true);
    setDirty(true);
    setError(null);
  };

  const removeGuest = (index: number) => {
    setGuests((prev) => prev.filter((_, i) => i !== index));
    setGuestDetailOpen({});
    setDirty(true);
    setError(null);
  };

  const updateGuest = (index: number, patch: Partial<GuestDraft>) => {
    setGuests((prev) => prev.map((g, i) => (i === index ? { ...g, ...patch } : g)));
    setDirty(true);
    setError(null);
  };

  const updateGuestPersona = (index: number, patch: Partial<PersonaCard>) => {
    setGuests((prev) => prev.map((g, i) => (i === index ? { ...g, persona: { ...g.persona, ...patch } } : g)));
    setDirty(true);
    setError(null);
  };

  const handleSave = async () => {
    for (const seat of CORE_SEATS) {
      const f = (coreFocus[seat] ?? '').trim();
      if (f.length > MAX_SEAT_FOCUS_LEN) {
        setError(
          isEn
            ? `Focus note for ${seatName(seat, seats, locale)} cannot exceed ${MAX_SEAT_FOCUS_LEN} chars`
            : `${seatName(seat, seats, locale)}的关注重点不能超过 ${MAX_SEAT_FOCUS_LEN} 字`,
        );
        return;
      }
    }
    for (let i = 0; i < guests.length; i++) {
      const g = guests[i];
      if (!g.name.trim()) {
        setError(isEn ? `Please enter a name for guest advisor #${i + 1}` : `第 ${i + 1} 位特邀顾问请填写显示名`);
        return;
      }
      if (personaTextLength(g.persona) > MAX_PERSONA_TOTAL_LEN) {
        setError(
          isEn
            ? `Profile for "${g.name}" cannot exceed ${MAX_PERSONA_TOTAL_LEN} chars`
            : `特邀顾问「${g.name}」人设总字数不能超过 ${MAX_PERSONA_TOTAL_LEN} 字`,
        );
        return;
      }
    }
    setError(null);
    const ok = await onSave({ coreFocus, guests });
    if (ok) setDirty(false);
  };

  const configuredFocusCount = Object.values(coreFocus).filter((v) => v && v.trim()).length;

  return (
    <div className="rp-config">
      <div className="rp-notice">
        <span className="rp-notice-strong">{t('选一套顺手的顾问班子', 'Pick the right advisor team')}</span>
        <span className="rp-notice-sep">·</span>
        <span>
          {isEn ? `Up to ${MAX_GUEST_SEATS} guest advisors` : `最多可再邀 ${MAX_GUEST_SEATS} 位特邀顾问`}
        </span>
      </div>

      <div className="rp-group-title">{t('一键切换班子', 'Quick team presets')}</div>
      <div className="rp-presets">
        <button
          type="button"
          className={`rp-preset-btn${guests.length === 0 && configuredFocusCount === 0 ? ' active' : ''}`}
          onClick={applyStandard}
        >
          <b>{t('标准 9 人顾问团', 'Full 9-Advisor Team')}</b>
          <span>{t('默认均衡视角：方向、成本、财税、合同、技术与团队全覆盖', 'Balanced view covering strategy, cash, tax, contracts, tech, and team')}</span>
        </button>
        {SEAT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="rp-preset-btn"
            onClick={() => applyPreset(preset)}
            title={isEn ? preset.descEn : preset.desc}
          >
            <b>{isEn ? preset.labelEn : preset.label}</b>
            <span>{isEn ? preset.descEn : preset.desc}</span>
          </button>
        ))}
      </div>

      {onOpenPartnerDistill && (
        <div className="rp-distill-section">
          <button
            type="button"
            className="btn ghost rp-distill-toggle"
            onClick={onOpenPartnerDistill}
          >
            <PlusIcon width={13} height={13} />
            <span>{t('去建合伙人分身（聊天记录 / 3 分钟问卷 / 谈判练手）→', 'Build a Partner Twin (chat log / 3-min quiz / practice) →')}</span>
          </button>
        </div>
      )}

      {guests.length > 0 && !showAdvanced && (
        <div className="rp-guest-summary">
          <div className="rp-group-title">
            {isEn ? `Guest advisors (${guests.length}/${MAX_GUEST_SEATS})` : `已邀特邀顾问（${guests.length}/${MAX_GUEST_SEATS}）`}
          </div>
          {guests.map((g, idx) => {
            const isLowFidelity = Boolean(
              g.persona.lowFidelityWarning || (g.persona.fidelityPct !== undefined && g.persona.fidelityPct < 70),
            );
            return (
              <div key={g.id ?? `sum-${idx}`} className="rp-guest-pill-row">
                <span>
                  <b>{g.name}</b>
                  {g.persona.fidelityPct !== undefined && (
                    <span className={`rp-fidelity-tag num${isLowFidelity ? ' low' : ''}`}>
                      {isEn ? `Match ${g.persona.fidelityPct}%` : `像本人 ${g.persona.fidelityPct}%`}
                    </span>
                  )}
                </span>
                <button type="button" className="rp-link-btn" onClick={() => removeGuest(idx)}>
                  {t('移除', 'Remove')}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        className="flip-toggle rp-adv-toggle"
        aria-expanded={showAdvanced}
        onClick={() => setShowAdvanced((v) => !v)}
      >
        <span>
          {t('微调关注点 / 手动加顾问', 'Fine-tune focus / custom advisors')}
          {configuredFocusCount > 0 || guests.length > 0
            ? (isEn ? ` (${configuredFocusCount} focus · ${guests.length} guests)` : `（已设 ${configuredFocusCount} 项重点 · ${guests.length} 位特邀）`)
            : t('（可选）', ' (optional)')}
        </span>
        <span className="chev">
          <ChevronRightIcon />
        </span>
      </button>

      {showAdvanced && (
        <>
          <div className="rp-group-title rp-group-guest">{t('核心顾问本场重点（可选）', 'Core advisor focus (optional)')}</div>
          <div className="rp-core-config">
            {CORE_SEATS.map((id) => {
              const isOpen = expandedCore === id;
              const focusVal = coreFocus[id] ?? '';
              return (
                <div key={id} className="rp-core-item">
                  <button
                    type="button"
                    className="rp-core-head"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedCore(isOpen ? null : id)}
                  >
                    <span className={`rp-chev${isOpen ? ' open' : ''}`}>
                      <ChevronRightIcon />
                    </span>
                    <span className="rp-core-name">{seatName(id, seats, locale)}</span>
                    <span className="meta">{focusVal.trim() ? t('已设重点', 'Custom') : t('默认', 'Default')}</span>
                  </button>
                  {isOpen && (
                    <div className="rp-core-body">
                      <textarea
                        rows={2}
                        maxLength={MAX_SEAT_FOCUS_LEN}
                        placeholder={t('写一句本场最希望这位顾问帮你盯住的问题', 'What should this advisor pay extra attention to?')}
                        value={focusVal}
                        onChange={(e) => {
                          setCoreFocus((prev) => ({ ...prev, [id]: e.target.value }));
                          setDirty(true);
                        }}
                      />
                      <div className="meta num rp-char-count">
                        {focusVal.length} / {MAX_SEAT_FOCUS_LEN}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="rp-guest-head">
            <span className="rp-group-title">
              {isEn ? `Guest advisors (${guests.length}/${MAX_GUEST_SEATS})` : `特邀顾问（${guests.length}/${MAX_GUEST_SEATS}）`}
            </span>
            <button
              type="button"
              className="btn ghost rp-btn-sm"
              onClick={addGuest}
              disabled={guests.length >= MAX_GUEST_SEATS}
            >
              <PlusIcon width={13} height={13} />
              {t('手动加一位', 'Add one')}
            </button>
          </div>

          {guests.length === 0 ? (
            <div className="meta rp-empty-guests">
              {t('当前没有特邀顾问。', 'No guest advisors added yet.')}
            </div>
          ) : (
            <div className="rp-guest-cards">
              {guests.map((g, idx) => {
                const totalLen = personaTextLength(g.persona);
                const over = totalLen > MAX_PERSONA_TOTAL_LEN;
                const detailOpen = Boolean(guestDetailOpen[idx]);
                const displayName = g.name.trim() || (isEn ? `Guest ${idx + 1}` : `特邀顾问 ${idx + 1}`);
                return (
                  <div key={g.id ?? `new-${idx}`} className="rp-guest-card">
                    <div className="rp-guest-top">
                      <b className="rp-guest-name">{displayName}</b>
                      {g.persona.simulatedDisclaimer && (
                        <span className="rp-disclaimer-tag">{t('风格模拟，非本人观点', 'Simulated style')}</span>
                      )}
                      <button type="button" className="rp-link-btn" onClick={() => removeGuest(idx)}>
                        {t('移除', 'Remove')}
                      </button>
                    </div>

                    <button
                      type="button"
                      className="flip-toggle rp-adv-toggle"
                      aria-expanded={detailOpen}
                      onClick={() => setGuestDetailOpen((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    >
                      <span>{detailOpen ? t('收起微调详情', 'Hide details') : t('展开微调详情', 'Edit profile details')}</span>
                      <span className="chev">
                        <ChevronRightIcon />
                      </span>
                    </button>

                    {detailOpen && (
                      <>
                        <div className="rp-guest-top">
                          <input
                            type="text"
                            className="rp-input"
                            maxLength={60}
                            aria-label={t(`特邀顾问 ${idx + 1} 显示名`, `Guest advisor ${idx + 1} name`)}
                            placeholder={t('顾问名称', 'Advisor name')}
                            value={g.name}
                            onChange={(e) => updateGuest(idx, { name: e.target.value })}
                          />
                        </div>

                        <div className="rp-persona-fields">
                          <label>
                            <span>{t('看问题角度', 'How they think')}</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder={t('平时怎么看一个生意或决定', 'How they evaluate an idea')}
                              value={g.persona.mentalModel}
                              onChange={(e) => updateGuestPersona(idx, { mentalModel: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>{t('常用经验', 'Go-to rules of thumb')}</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder={t('平时常用的判断和试水手法', 'How they test assumptions')}
                              value={g.persona.heuristics}
                              onChange={(e) => updateGuestPersona(idx, { heuristics: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>{t('绝不妥协', 'Hard red lines')}</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder={t('碰了就反对的底线', 'Deal-breakers they reject')}
                              value={g.persona.redLines}
                              onChange={(e) => updateGuestPersona(idx, { redLines: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>{t('说话风格', 'Speaking style')}</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder={t('沟通口吻与偏好', 'Tone and style')}
                              value={g.persona.tone}
                              onChange={(e) => updateGuestPersona(idx, { tone: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>{t('容易忽略', 'Blind spots')}</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder={t('可能带有的盲区视角', 'What they tend to overlook')}
                              value={g.persona.blindSpots}
                              onChange={(e) => updateGuestPersona(idx, { blindSpots: e.target.value })}
                            />
                          </label>
                        </div>
                        <div className={`meta num rp-char-count${over ? ' neg' : ''}`}>
                          {totalLen} / {MAX_PERSONA_TOTAL_LEN}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {error && <div className="rp-error">{error}</div>}

      <div className="rp-config-foot">
        <span className="meta">{dirty ? t('有未保存更改', 'Unsaved changes') : t('已与当前会话同步', 'Synced')}</span>
        <button type="button" className="btn primary" disabled={saving || !dirty} onClick={() => void handleSave()}>
          {saving ? t('保存中…', 'Saving...') : t('保存班子配置', 'Save team')}
        </button>
      </div>
    </div>
  );
}
