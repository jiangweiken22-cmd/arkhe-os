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
import { seatName } from './shellCopy';
import { ChevronRightIcon, PlusIcon } from './icons';

export interface GuestDraft {
  id?: string;
  slug?: string;
  name: string;
  focus?: string;
  persona: PersonaCard;
}

export interface SeatPreset {
  id: string;
  label: string;
  desc: string;
  coreFocus: Partial<Record<CoreSeat, string>>;
  guests: GuestDraft[];
}

export const SEAT_PRESETS: readonly SeatPreset[] = [
  {
    id: 'pricing',
    label: '新品定价组',
    desc: '聚焦定价锚点、毛利安全垫与复购弹性',
    coreFocus: {
      ceo: '重点检验新品定价锚点、客户支付意愿与首月复购率',
      cost_analyst: '重点测算定价下探 20% 时的毛利率与现金流安全垫',
    },
    guests: [
      {
        slug: 'pricing-advisor',
        name: '消费品定价专家',
        persona: {
          mentalModel: '以价格锚点、心理价带与替代品切换成本评估新品定价结构',
          heuristics: '先用阶梯价小批量测真实成交，再用复购率校准定价区间',
          redLines: '拒绝用无法回收获客成本的低价补贴换取虚假增量',
          tone: '简洁直接，用数字和对照实验说话',
          blindSpots: '对纯品牌情绪溢价与长期心智资产估值偏保守',
          simulatedDisclaimer: true,
        },
      },
    ],
  },
  {
    id: 'fundraising',
    label: '融资谈判组',
    desc: '聚焦增长里程碑、估值逻辑与条款红线',
    coreFocus: {
      ceo: '重点检验核心增长故事与 12 个月里程碑能否经受机构尽调质询',
      legal_ip: '重点核查对赌条款、优先清算权、反稀释与控制权红线',
    },
    guests: [
      {
        slug: 'vc-partner',
        name: '早期机构投资人',
        persona: {
          mentalModel: '从市场天花板、单位经济模型与团队壁垒反推投资回报倍数',
          heuristics: '优先看真实留存和净现金回流，剥离一次性补贴造成的增长幻觉',
          redLines: '不投没有清晰验证路径或单一渠道高度依赖的项目',
          tone: '犀利追问关键假设，直指商业模式最薄弱环节',
          blindSpots: '倾向于高成长叙事，可能低估稳健现金牛小生意价值',
          simulatedDisclaimer: true,
        },
      },
    ],
  },
  {
    id: 'stop-loss',
    label: '砍业务止损组',
    desc: '聚焦止损退出成本、现金出血与组织收口',
    coreFocus: {
      cost_analyst: '重点核算立即关停的遣散违约成本与继续拖延 6 个月的现金出血',
      hrd: '重点评估团队缩编方案、核心骨干转岗与法务合规风险',
    },
    guests: [
      {
        slug: 'turnaround-advisor',
        name: '业务重组顾问',
        persona: {
          mentalModel: '用沉没成本隔离法比较继续投入与有序退出的净现金差异',
          heuristics: '把止损触发线量化为硬指标，到期未达标无条件执行收口',
          redLines: '禁止用新业务现金流持续输血无拐点的亏损盘子',
          tone: '冷静克制，拒绝感情用事和模糊拖延',
          blindSpots: '容易忽略长期战略协同与品牌声誉的间接影响',
          simulatedDisclaimer: true,
        },
      },
    ],
  },
];

function emptyPersona(): PersonaCard {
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
}

export function SeatsConfigPanel({ seats, saving, onSave }: SeatsConfigPanelProps) {
  const [coreFocus, setCoreFocus] = useState<Partial<Record<CoreSeat, string>>>({});
  const [guests, setGuests] = useState<GuestDraft[]>([]);
  const [expandedCore, setExpandedCore] = useState<CoreSeat | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
          persona: s.persona ? { ...s.persona } : emptyPersona(),
        });
      } else if (s.focus) {
        nextFocus[s.id] = s.focus;
      }
    }
    setCoreFocus(nextFocus);
    setGuests(nextGuests);
    setDirty(false);
    setError(null);
  }, [seats]);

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
        name: `列席顾问 ${prev.length + 1}`,
        persona: emptyPersona(),
      },
    ]);
    setDirty(true);
    setError(null);
  };

  const removeGuest = (index: number) => {
    setGuests((prev) => prev.filter((_, i) => i !== index));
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
        setError(`${seatName(seat)}的关注重点不能超过 ${MAX_SEAT_FOCUS_LEN} 字`);
        return;
      }
    }
    for (let i = 0; i < guests.length; i++) {
      const g = guests[i];
      if (!g.name.trim()) {
        setError(`第 ${i + 1} 位列席顾问请填写显示名`);
        return;
      }
      if (personaTextLength(g.persona) > MAX_PERSONA_TOTAL_LEN) {
        setError(`列席顾问「${g.name}」人设总字数不能超过 ${MAX_PERSONA_TOTAL_LEN} 字`);
        return;
      }
    }
    setError(null);
    const ok = await onSave({ coreFocus, guests });
    if (ok) setDirty(false);
  };

  return (
    <div className="rp-config">
      <div className="rp-notice">
        <span className="rp-notice-strong">开跑前可调班子与列席</span>
        <span className="rp-notice-sep">·</span>
        <span>核心 9 席固定，最多加 {MAX_GUEST_SEATS} 位列席</span>
      </div>

      <div className="rp-group-title">一键预设模板</div>
      <div className="rp-presets">
        {SEAT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="rp-preset-btn"
            onClick={() => applyPreset(preset)}
            title={preset.desc}
          >
            <b>{preset.label}</b>
            <span>{preset.desc}</span>
          </button>
        ))}
      </div>

      <div className="rp-group-title rp-group-guest">核心 9 席（可选本场关注重点）</div>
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
                <span className="rp-core-name">{seatName(id, seats)}</span>
                <span className="meta">{focusVal.trim() ? '已设重点' : '默认'}</span>
              </button>
              {isOpen && (
                <div className="rp-core-body">
                  <textarea
                    rows={2}
                    maxLength={MAX_SEAT_FOCUS_LEN}
                    placeholder="可选：填写本场希望该席位重点核查的问题（≤ 200 字）"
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
        <span className="rp-group-title">列席顾问（{guests.length}/{MAX_GUEST_SEATS}）</span>
        <button
          type="button"
          className="btn ghost rp-btn-sm"
          onClick={addGuest}
          disabled={guests.length >= MAX_GUEST_SEATS}
        >
          <PlusIcon width={13} height={13} />
          加一位列席顾问
        </button>
      </div>

      {guests.length === 0 ? (
        <div className="meta rp-empty-guests">当前无列席顾问（仅核心 9 席参会，列席无一票否决权）。</div>
      ) : (
        <div className="rp-guest-cards">
          {guests.map((g, idx) => {
            const totalLen = personaTextLength(g.persona);
            const over = totalLen > MAX_PERSONA_TOTAL_LEN;
            return (
              <div key={g.id ?? `new-${idx}`} className="rp-guest-card">
                <div className="rp-guest-top">
                  <input
                    type="text"
                    className="rp-input"
                    maxLength={60}
                    aria-label={`列席顾问 ${idx + 1} 显示名`}
                    placeholder="列席显示名（如：消费品定价专家）"
                    value={g.name}
                    onChange={(e) => updateGuest(idx, { name: e.target.value })}
                  />
                  <button type="button" className="rp-link-btn" onClick={() => removeGuest(idx)}>
                    移除
                  </button>
                </div>

                <label className="rp-check-row">
                  <input
                    type="checkbox"
                    checked={Boolean(g.persona.simulatedDisclaimer)}
                    onChange={(e) => updateGuestPersona(idx, { simulatedDisclaimer: e.target.checked })}
                  />
                  <span>外部人物风格模拟</span>
                  {g.persona.simulatedDisclaimer && <span className="rp-disclaimer-tag">风格模拟，非本人观点</span>}
                </label>

                <div className="rp-persona-fields">
                  <label>
                    <span>心智模型</span>
                    <input
                      type="text"
                      className="rp-input"
                      placeholder="看问题的底层框架"
                      value={g.persona.mentalModel}
                      onChange={(e) => updateGuestPersona(idx, { mentalModel: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>决策启发式</span>
                    <input
                      type="text"
                      className="rp-input"
                      placeholder="常用判断与验证手法"
                      value={g.persona.heuristics}
                      onChange={(e) => updateGuestPersona(idx, { heuristics: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>底线</span>
                    <input
                      type="text"
                      className="rp-input"
                      placeholder="绝不妥协的原则"
                      value={g.persona.redLines}
                      onChange={(e) => updateGuestPersona(idx, { redLines: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>表达方式</span>
                    <input
                      type="text"
                      className="rp-input"
                      placeholder="沟通口吻与偏好"
                      value={g.persona.tone}
                      onChange={(e) => updateGuestPersona(idx, { tone: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>盲区</span>
                    <input
                      type="text"
                      className="rp-input"
                      placeholder="容易忽略的视角"
                      value={g.persona.blindSpots}
                      onChange={(e) => updateGuestPersona(idx, { blindSpots: e.target.value })}
                    />
                  </label>
                </div>
                <div className={`meta num rp-char-count${over ? ' neg' : ''}`}>
                  人设总长 {totalLen} / {MAX_PERSONA_TOTAL_LEN}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {error && <div className="rp-error">{error}</div>}

      <div className="rp-config-foot">
        <span className="meta">{dirty ? '有未保存更改' : '已与当前会话同步'}</span>
        <button type="button" className="btn primary" disabled={saving || !dirty} onClick={() => void handleSave()}>
          {saving ? '保存中…' : '保存班子配置'}
        </button>
      </div>
    </div>
  );
}
