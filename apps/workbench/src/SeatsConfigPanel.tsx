import { useEffect, useState } from 'react';
import {
  CORE_SEATS,
  isGuestSeat,
  MAX_GUEST_SEATS,
  MAX_PERSONA_TOTAL_LEN,
  MAX_SEAT_FOCUS_LEN,
  personaTextLength,
  type CoreSeat,
  type HoldoutQuestion,
  type PersonaCard,
  type SeatSpec,
  type StoredPersona,
} from '@arkhe/shared-contracts';
import type { DistillPersonaResponse, ExtendedPersonaCard } from './m18Types';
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
  shortLabel: string;
  desc: string;
  coreFocus: Partial<Record<CoreSeat, string>>;
  guests: GuestDraft[];
}

export const SEAT_PRESETS: readonly SeatPreset[] = [
  {
    id: 'pricing',
    label: '新品定价组',
    shortLabel: '新品定价班子',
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
    shortLabel: '融资谈判班子',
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
    shortLabel: '砍业务止损班子',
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
  initialDistillOpen?: boolean;
  onSave(payload: { coreFocus: Partial<Record<CoreSeat, string>>; guests: GuestDraft[] }): Promise<boolean>;
  onDistillPersona?(name: string, quotes: string): Promise<DistillPersonaResponse>;
  onVerifyPersona?(personaId: string, answers: Array<{ questionId: string; answer: 0 | 1 }>): Promise<StoredPersona | null>;
}

export function SeatsConfigPanel({
  seats,
  saving,
  initialDistillOpen = false,
  onSave,
  onDistillPersona,
  onVerifyPersona,
}: SeatsConfigPanelProps) {
  const [coreFocus, setCoreFocus] = useState<Partial<Record<CoreSeat, string>>>({});
  const [guests, setGuests] = useState<GuestDraft[]>([]);
  const [expandedCore, setExpandedCore] = useState<CoreSeat | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showDistill, setShowDistill] = useState(initialDistillOpen);
  const [distillName, setDistillName] = useState('');
  const [distillQuotes, setDistillQuotes] = useState('');
  const [distilling, setDistilling] = useState(false);
  const [pendingVerify, setPendingVerify] = useState<{
    personaId: string;
    guestName: string;
    questions: HoldoutQuestion[];
    answers: Record<string, 0 | 1>;
  } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 人设卡的「微调详情」默认折叠：默认只留“贴几句他的原话”一个主输入框 */
  const [guestDetailOpen, setGuestDetailOpen] = useState<Record<number, boolean>>({});
  const [guestQuotes, setGuestQuotes] = useState<Record<number, string>>({});
  const [redistilling, setRedistilling] = useState<number | null>(null);

  useEffect(() => {
    if (initialDistillOpen) setShowDistill(true);
  }, [initialDistillOpen]);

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
    setGuestQuotes({});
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

  const handleDistill = async () => {
    if (!onDistillPersona || !distillQuotes.trim()) {
      setError('请先粘贴一段他平时的判断语录或做事原则');
      return;
    }
    if (guests.length >= MAX_GUEST_SEATS) {
      setError(`最多添加 ${MAX_GUEST_SEATS} 位列席顾问，请先移除一位再生成`);
      return;
    }
    setDistilling(true);
    setError(null);
    try {
      const res = await onDistillPersona(distillName.trim() || '团队实战顾问', distillQuotes.trim());
      const personaWithFidelity: ExtendedPersonaCard = {
        ...res.persona,
        ...(res.id ? { personaId: res.id } : {}),
        ...(res.fidelityPct !== undefined ? { fidelityPct: res.fidelityPct } : {}),
        ...(res.lowFidelityWarning !== undefined ? { lowFidelityWarning: res.lowFidelityWarning } : {}),
        ...(res.disclaimer ? { disclaimer: res.disclaimer } : {}),
      };
      setGuests((prev) => [
        ...prev,
        {
          ...(res.slug ? { slug: res.slug } : {}),
          name: res.name,
          persona: personaWithFidelity,
        },
      ]);
      setDistillName('');
      setDistillQuotes('');
      setDirty(true);
      if (res.id && res.holdoutQuestions && res.holdoutQuestions.length > 0 && onVerifyPersona) {
        const initAnswers: Record<string, 0 | 1> = {};
        for (const q of res.holdoutQuestions) initAnswers[q.id] = q.predicted;
        setPendingVerify({
          personaId: res.id,
          guestName: res.name,
          questions: res.holdoutQuestions,
          answers: initAnswers,
        });
      } else {
        setShowDistill(false);
        setShowAdvanced(true);
      }
    } finally {
      setDistilling(false);
    }
  };

  const handleVerifyHoldout = async () => {
    if (!pendingVerify || !onVerifyPersona || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const payload = pendingVerify.questions.map((q) => ({
        questionId: q.id,
        answer: pendingVerify.answers[q.id] ?? 0,
      }));
      const updated = await onVerifyPersona(pendingVerify.personaId, payload);
      if (updated) {
        setGuests((prev) =>
          prev.map((g) =>
            g.persona.personaId === updated.id || g.name === updated.name
              ? {
                  ...g,
                  persona: {
                    ...g.persona,
                    personaId: updated.id,
                    fidelityPct: updated.fidelityPct,
                    lowFidelityWarning: updated.lowFidelityWarning,
                    disclaimer: updated.disclaimer,
                  },
                }
              : g,
          ),
        );
        setPendingVerify(null);
        setShowDistill(false);
        setShowAdvanced(true);
        setDirty(true);
      }
    } finally {
      setVerifying(false);
    }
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
    setShowAdvanced(true);
    setDirty(true);
    setError(null);
  };

  const removeGuest = (index: number) => {
    setGuests((prev) => prev.filter((_, i) => i !== index));
    // 索引会整体前移，清掉按索引记的草稿避免串到别的卡片
    setGuestDetailOpen({});
    setGuestQuotes({});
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

  /** 人设卡主输入框：贴几句他的原话 → 蒸馏自动补齐其余五层字段（不必逐格填表）。 */
  const handleRedistill = async (index: number) => {
    const g = guests[index];
    const quotes = (guestQuotes[index] ?? '').trim();
    if (!onDistillPersona || !g || !quotes || redistilling !== null) return;
    setRedistilling(index);
    setError(null);
    try {
      const res = await onDistillPersona(g.name.trim() || '团队实战顾问', quotes);
      setGuests((prev) =>
        prev.map((item, i) =>
          i === index
            ? {
                ...item,
                persona: {
                  ...res.persona,
                  ...(res.id ? { personaId: res.id } : {}),
                  ...(res.fidelityPct !== undefined ? { fidelityPct: res.fidelityPct } : {}),
                  ...(res.lowFidelityWarning !== undefined ? { lowFidelityWarning: res.lowFidelityWarning } : {}),
                  ...(res.disclaimer ? { disclaimer: res.disclaimer } : {}),
                },
              }
            : item,
        ),
      );
      setGuestQuotes((prev) => ({ ...prev, [index]: '' }));
      setDirty(true);
    } finally {
      setRedistilling(null);
    }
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

  const configuredFocusCount = Object.values(coreFocus).filter((v) => v && v.trim()).length;

  return (
    <div className="rp-config">
      <div className="rp-notice">
        <span className="rp-notice-strong">选一套顺手的顾问班子</span>
        <span className="rp-notice-sep">·</span>
        <span>核心 9 位固定在场，最多再邀 {MAX_GUEST_SEATS} 位列席</span>
      </div>

      <div className="rp-group-title">一键切换班子</div>
      <div className="rp-presets">
        <button
          type="button"
          className={`rp-preset-btn${guests.length === 0 && configuredFocusCount === 0 ? ' active' : ''}`}
          onClick={applyStandard}
        >
          <b>标准 9 人顾问团</b>
          <span>默认均衡视角：商业、成本、财税、法务、技术与人力全覆盖</span>
        </button>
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

      {/* 三步引导：把团队真人蒸馏成顾问 */}
      {onDistillPersona && (
        <div className="rp-distill-section">
          <button
            type="button"
            className="btn ghost rp-distill-toggle"
            aria-expanded={showDistill}
            onClick={() => setShowDistill((v) => !v)}
          >
            <PlusIcon width={13} height={13} />
            <span>把团队真人蒸馏成顾问</span>
          </button>
          {showDistill && (
            <div className="rp-distill-box">
              <div className="meta">贴几句你队友/合伙人平时的口头禅或判断原则，自动提炼成顾问卡：</div>
              <input
                type="text"
                className="rp-input"
                maxLength={40}
                placeholder="1. 他是谁？（如：销售总监老王 / 合伙人阿明）"
                value={distillName}
                onChange={(e) => setDistillName(e.target.value)}
              />
              <textarea
                className="aud-import-area"
                rows={3}
                placeholder="2. 贴几句他平时拍板或泼冷水的原话、做事底线…"
                value={distillQuotes}
                onChange={(e) => setDistillQuotes(e.target.value)}
              />
              <div className="row">
                <button
                  type="button"
                  className="btn primary rp-btn-sm"
                  disabled={distilling || !distillQuotes.trim()}
                  onClick={() => void handleDistill()}
                >
                  {distilling ? '提炼中…' : '3. 一键生成顾问卡草稿'}
                </button>
                <button type="button" className="btn ghost rp-btn-sm" onClick={() => setShowDistill(false)}>
                  收起
                </button>
              </div>
              {pendingVerify && (
                <div className="rp-verify-box" aria-label="留出题一致率校验">
                  <div className="rp-verify-head">
                    <b>留出题一致率校验 · {pendingVerify.guestName}</b>
                    <span className="meta">按真人平时会怎么拍板选 {pendingVerify.questions.length} 题，低于 70% 自动标低保真提醒</span>
                  </div>
                  {pendingVerify.questions.map((q, qIdx) => (
                    <div key={q.id} className="rp-verify-q">
                      <div className="rp-verify-scenario">
                        {qIdx + 1}. {q.scenario}
                      </div>
                      <div className="rp-verify-opts" role="radiogroup" aria-label={`留出题 ${qIdx + 1}`}>
                        {([0, 1] as const).map((optIdx) => (
                          <label key={optIdx} className="rp-verify-opt">
                            <input
                              type="radio"
                              name={`verify-${q.id}`}
                              checked={(pendingVerify.answers[q.id] ?? 0) === optIdx}
                              onChange={() =>
                                setPendingVerify((prev) =>
                                  prev ? { ...prev, answers: { ...prev.answers, [q.id]: optIdx } } : prev,
                                )
                              }
                            />
                            <span>{q.options[optIdx]}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="row">
                    <button
                      type="button"
                      className="btn primary rp-btn-sm"
                      disabled={verifying}
                      onClick={() => void handleVerifyHoldout()}
                    >
                      {verifying ? '核验中…' : '核验与本人一致率'}
                    </button>
                    <button
                      type="button"
                      className="btn ghost rp-btn-sm"
                      onClick={() => {
                        setPendingVerify(null);
                        setShowDistill(false);
                        setShowAdvanced(true);
                      }}
                    >
                      稍后校验，先入席
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 当前已选列席摘要 */}
      {guests.length > 0 && !showAdvanced && (
        <div className="rp-guest-summary">
          <div className="rp-group-title">已邀列席（{guests.length}/{MAX_GUEST_SEATS}）</div>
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
                      与本人一致率 {g.persona.fidelityPct}%{isLowFidelity ? '（偏低·仅供参考）' : ''}
                    </span>
                  )}
                </span>
                <button type="button" className="rp-link-btn" onClick={() => removeGuest(idx)}>
                  移除
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* 渐进披露：默认折叠复杂的 9 席关注点与自定义表单 */}
      <button
        type="button"
        className="flip-toggle rp-adv-toggle"
        aria-expanded={showAdvanced}
        onClick={() => setShowAdvanced((v) => !v)}
      >
        <span>
          微调关注点 / 自定义顾问
          {configuredFocusCount > 0 || guests.length > 0
            ? `（已设 ${configuredFocusCount} 项重点 · ${guests.length} 位列席）`
            : '（可选）'}
        </span>
        <span className="chev">
          <ChevronRightIcon />
        </span>
      </button>

      {showAdvanced && (
        <>
          <div className="rp-group-title rp-group-guest">核心 9 位（可选本场重点关注）</div>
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
                        placeholder="可选：写一句本场最希望这位顾问帮你盯住的问题（≤ 200 字）"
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
              手动加一位
            </button>
          </div>

          {guests.length === 0 ? (
            <div className="meta rp-empty-guests">当前无列席顾问（仅核心 9 位参会，列席不设一票叫停权）。</div>
          ) : (
            <div className="rp-guest-cards">
              {guests.map((g, idx) => {
                const totalLen = personaTextLength(g.persona);
                const over = totalLen > MAX_PERSONA_TOTAL_LEN;
                const detailOpen = Boolean(guestDetailOpen[idx]);
                const displayName = g.name.trim() || `列席顾问 ${idx + 1}`;
                const quotes = guestQuotes[idx] ?? '';
                const isLowFidelity = Boolean(
                  g.persona.lowFidelityWarning || (g.persona.fidelityPct !== undefined && g.persona.fidelityPct < 70),
                );
                return (
                  <div key={g.id ?? `new-${idx}`} className="rp-guest-card">
                    <div className="rp-guest-top">
                      <b className="rp-guest-name">{displayName}</b>
                      {g.persona.simulatedDisclaimer && <span className="rp-disclaimer-tag">风格模拟，非本人观点</span>}
                      <button type="button" className="rp-link-btn" onClick={() => removeGuest(idx)}>
                        移除
                      </button>
                    </div>

                    {g.persona.fidelityPct !== undefined && (
                      <span className={`rp-fidelity-tag num${isLowFidelity ? ' low' : ''}`}>
                        与本人一致率 {g.persona.fidelityPct}%
                        {isLowFidelity ? '（<70% 仅供参考）' : ''}
                      </span>
                    )}
                    {isLowFidelity && (
                      <div className="rp-fidelity-warn">
                        {g.persona.disclaimer ??
                          `与本人一致率 ${g.persona.fidelityPct}%（<70%），仅供参考，仅限无否决权列席`}
                      </div>
                    )}

                    {/* 默认只留这一个主输入框：贴几句他的原话，其余字段由蒸馏自动生成 */}
                    {onDistillPersona && (
                      <>
                        <textarea
                          className="aud-import-area"
                          rows={2}
                          aria-label={`${displayName} 的原话`}
                          placeholder="贴几句他平时拍板或泼冷水的原话、做事底线…"
                          value={quotes}
                          onChange={(e) => setGuestQuotes((prev) => ({ ...prev, [idx]: e.target.value }))}
                        />
                        <div className="row">
                          <button
                            type="button"
                            className="btn ghost rp-btn-sm"
                            disabled={redistilling !== null || !quotes.trim()}
                            onClick={() => void handleRedistill(idx)}
                          >
                            {redistilling === idx ? '提炼中…' : '按原话更新人设'}
                          </button>
                        </div>
                      </>
                    )}

                    <button
                      type="button"
                      className="flip-toggle rp-adv-toggle"
                      aria-expanded={detailOpen}
                      onClick={() => setGuestDetailOpen((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    >
                      <span>{detailOpen ? '收起微调详情' : '展开微调详情（可选）'}</span>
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
                            aria-label={`列席顾问 ${idx + 1} 显示名`}
                            placeholder="列席显示名（如：消费品定价专家）"
                            value={g.name}
                            onChange={(e) => updateGuest(idx, { name: e.target.value })}
                          />
                        </div>

                        <div className="row">
                          <label className="rp-check-row">
                            <input
                              type="checkbox"
                              checked={Boolean(g.persona.simulatedDisclaimer)}
                              onChange={(e) => updateGuestPersona(idx, { simulatedDisclaimer: e.target.checked })}
                            />
                            <span>外部人物风格模拟</span>
                          </label>
                        </div>

                        <div className="rp-persona-fields">
                          <label>
                            <span>看问题角度</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder="平时怎么看一个生意或决定"
                              value={g.persona.mentalModel}
                              onChange={(e) => updateGuestPersona(idx, { mentalModel: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>常用经验</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder="平时常用的判断和试水手法"
                              value={g.persona.heuristics}
                              onChange={(e) => updateGuestPersona(idx, { heuristics: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>绝不妥协</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder="碰了就反对的底线"
                              value={g.persona.redLines}
                              onChange={(e) => updateGuestPersona(idx, { redLines: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>说话风格</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder="沟通口吻与偏好"
                              value={g.persona.tone}
                              onChange={(e) => updateGuestPersona(idx, { tone: e.target.value })}
                            />
                          </label>
                          <label>
                            <span>容易忽略</span>
                            <input
                              type="text"
                              className="rp-input"
                              placeholder="可能带有的盲区视角"
                              value={g.persona.blindSpots}
                              onChange={(e) => updateGuestPersona(idx, { blindSpots: e.target.value })}
                            />
                          </label>
                        </div>
                        <div className={`meta num rp-char-count${over ? ' neg' : ''}`}>
                          人设总长 {totalLen} / {MAX_PERSONA_TOTAL_LEN}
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
        <span className="meta">{dirty ? '有未保存更改' : '已与当前会话同步'}</span>
        <button type="button" className="btn primary" disabled={saving || !dirty} onClick={() => void handleSave()}>
          {saving ? '保存中…' : '保存班子配置'}
        </button>
      </div>
    </div>
  );
}
