import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Compass,
  Cpu,
  Eye,
  Film,
  GitBranch,
  Globe,
  Layers,
  Mic,
  Presentation,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import type {
  EditionMode,
  LocaleCode,
  OrchestrationPattern,
  ScoringRegimeId,
  ThinkingHatColor,
  WhiteboardFunnelNode,
  WorkspaceViewMode,
} from '@arkhe/shared-contracts';
import { ARKHE_LOCALES } from '@arkhe/i18n-locales';
import { EFFORT_LEVELS, SEAT_MODEL_WHITELIST, type ModelChannelBinding } from '@arkhe/shared-contracts';
import {
  DEFAULT_ROLE_QUOTA_BINDINGS,
  validateSeatModelBinding,
  REGIME_WEIGHTS,
  auditFiveHardGates,
  buildCuaGuidance,
  compileDualTrackExecutionPlan,
  compileWhiteboardToTaxPnL,
  enforcePlainSpoken,
  evaluateProblemCharter,
  scoreStrategicIdea,
  validateRsiCandidatePatch,
} from '@arkhe/core-engine';
import { UI_COPY } from './uiCopy';
import { LivePanel } from './LivePanel';

const HAT_META: Array<{ id: ThinkingHatColor; color: string; label: Record<LocaleCode, string>; focus: Record<LocaleCode, string> }> = [
  { id: 'white', color: '#e2e8f0', label: { 'zh-CN': '白帽 · 纯事实底账', 'zh-TW': '白帽 · 純事實底帳', 'en-US': 'White · Pure Facts' }, focus: { 'zh-CN': '仅允许引用联网实测报价、社媒原帖与公司现金余额，严禁主观看法。', 'zh-TW': '僅允許引用聯網實測報價、社群原帖與公司現金餘額，嚴禁主觀看法。', 'en-US': 'Strictly verified quotes, scraped user posts, and cash ledger balances only.' } },
  { id: 'red', color: '#ef4444', label: { 'zh-CN': '红帽 · 直觉与抵触', 'zh-TW': '紅帽 · 直覺與抵觸', 'en-US': 'Red · Gut & Friction' }, focus: { 'zh-CN': '暴露高管与中层走廊私聊里的真实焦虑、部门抢预算私心与直觉排斥。', 'zh-TW': '暴露高管與中層走廊私聊裡的真實焦慮、部門搶預算私心與直覺排斥。', 'en-US': 'Surfaces raw gut feelings, hallway pushback, and departmental turf friction.' } },
  { id: 'black', color: '#64748b', label: { 'zh-CN': '黑帽 · 死穴与熔断', 'zh-TW': '黑帽 · 死穴與熔斷', 'en-US': 'Black · Lethal Risks' }, focus: { 'zh-CN': '法务、CPA 财税、合规与冷血挑刺官集中火力寻找一击必杀的亏损死穴。', 'zh-TW': '法務、會計稅務、法遵與冷血挑刺官集中火力尋找一擊必殺的虧損死穴。', 'en-US': 'Legal, CPA, Compliance, and Contrarian hunt fatal blind spots and cash traps.' } },
  { id: 'yellow', color: '#eab308', label: { 'zh-CN': '黄帽 · 复利与上限', 'zh-TW': '黃帽 · 複利與上限', 'en-US': 'Yellow · Compound Upside' }, focus: { 'zh-CN': '测算战略协同复利、品牌溢价与复用现有私域渠道的顺风放大倍数。', 'zh-TW': '測算戰略協同複利、品牌溢價與複用現有私域渠道的順風放大倍數。', 'en-US': 'Evaluates compound asset reuse, distribution tailwinds, and strategic optionality.' } },
  { id: 'green', color: '#22c55e', label: { 'zh-CN': '绿帽 · 杂交与破局', 'zh-TW': '綠帽 · 雜交與破局', 'en-US': 'Green · Creative Pivot' }, focus: { 'zh-CN': '把半成品点子基因杂交，寻找零代码预售或借船出海的轻资产新切口。', 'zh-TW': '把半成品點子基因雜交，尋找零程式碼預售或借船出海的輕資產新切口。', 'en-US': 'Cross-breeds half-baked ideas into capital-light pre-sale or partner pivots.' } },
  { id: 'purple', color: '#a855f7', label: { 'zh-CN': '紫金帽 · 第一性原理与赔率', 'zh-TW': '紫金帽 · 第一性原理與賠率', 'en-US': 'Purple-Gold · First Principles & Odds' }, focus: { 'zh-CN': '第 7 顶企业家专属帽：剥离行业惯例回到物理成本极限，裁决“小亏博十倍”非对称赔率！', 'zh-TW': '第 7 頂企業家專屬帽：剝離行業慣例回到物理成本極限，裁決「小虧博十倍」非對稱賠率！', 'en-US': '7th Entrepreneur Hat: strips convention to physical cost limits & asymmetric 10x odds!' } },
  { id: 'blue', color: '#3b82f6', label: { 'zh-CN': '蓝帽 · 总管控场收敛', 'zh-TW': '藍帽 · 總管控場收斂', 'en-US': 'Blue · Chief-of-Staff Control' }, focus: { 'zh-CN': '大内总管控制换帽节拍、拦截 60% 同质化马屁回音室并汇总白盒述职单。', 'zh-TW': '大內總管控制換帽節拍、攔截 60% 同質化馬屁回音室並彙總白盒述職單。', 'en-US': 'Chief-of-Staff governs turn cadence, blocks echo chambers, and compiles glass-box telemetry.' } },
];

const ALL_DEFAULT_TITLES = new Set(Object.values(UI_COPY).map((c) => c.defaults.ideaTitle));
const ALL_DEFAULT_Q1 = new Set(Object.values(UI_COPY).map((c) => c.defaults.q1Motivation));
const ALL_DEFAULT_Q2 = new Set(Object.values(UI_COPY).map((c) => c.defaults.q2TaxTech));
const ALL_DEFAULT_OWNERS = new Set(Object.values(UI_COPY).map((c) => c.defaults.dedicatedOwner));
const ALL_DEFAULT_JARGON = new Set(Object.values(UI_COPY).map((c) => c.defaults.rawJargonSample));

const SEAT_BINDINGS_KEY = 'arkhe.seatBindings.v1';

// 读本地保存的席位设置；坏数据或白名单外的模型一律回退到默认值。
function loadSeatBindings(): ModelChannelBinding[] {
  try {
    const saved: ModelChannelBinding[] = JSON.parse(localStorage.getItem(SEAT_BINDINGS_KEY) ?? '[]');
    return DEFAULT_ROLE_QUOTA_BINDINGS.map((d) => {
      const s = saved.find((x) => x?.seatId === d.seatId);
      if (!s) return d;
      const merged = { ...d, primaryModel: s.primaryModel, fallbackModel: s.fallbackModel, effort: s.effort };
      return validateSeatModelBinding(merged).length === 0 ? merged : d;
    });
  } catch {
    return DEFAULT_ROLE_QUOTA_BINDINGS;
  }
}

export function App() {
  const [edition, setEdition] = useState<EditionMode>('executive');
  const [locale, setLocale] = useState<LocaleCode>('zh-CN');
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('studio');
  const [showCua, setShowCua] = useState<boolean>(false);

  const ui = UI_COPY[locale];
  const dict = ARKHE_LOCALES[edition][locale];

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  // Stage 0 Heavyweight Grill Me State
  const [ideaTitle, setIdeaTitle] = useState<string>(UI_COPY['zh-CN'].defaults.ideaTitle);
  const [q1Motivation, setQ1Motivation] = useState<string>(UI_COPY['zh-CN'].defaults.q1Motivation);
  const [q2TaxTech, setQ2TaxTech] = useState<string>(UI_COPY['zh-CN'].defaults.q2TaxTech);
  const [maxLoss, setMaxLoss] = useState<number>(120000);
  const [dedicatedOwner, setDedicatedOwner] = useState<string>(UI_COPY['zh-CN'].defaults.dedicatedOwner);

  // Orchestration, Hats & Dimensional Strike State
  const [pattern, setPattern] = useState<OrchestrationPattern>('directed_chain');
  const [seatBindings, setSeatBindings] = useState<ModelChannelBinding[]>(loadSeatBindings);
  const updateSeat = (seatId: string, patch: Partial<ModelChannelBinding>) => {
    const next = seatBindings.map((b) => (b.seatId === seatId ? { ...b, ...patch } : b));
    setSeatBindings(next);
    localStorage.setItem(SEAT_BINDINGS_KEY, JSON.stringify(next));
  };
  const resetSeats = () => {
    localStorage.removeItem(SEAT_BINDINGS_KEY);
    setSeatBindings(DEFAULT_ROLE_QUOTA_BINDINGS);
  };
  const [activeHat, setActiveHat] = useState<ThinkingHatColor>('purple');
  const [strikeMode, setStrikeMode] = useState<'elevate' | 'crush_peers' | 'giant_stress'>('giant_stress');
  const [activeBranch, setActiveBranch] = useState<'heavy' | 'light_mvp' | 'hybrid'>('light_mvp');

  // Hard-Gate Redline Toggles
  const [missingInvoices, setMissingInvoices] = useState<boolean>(false);
  const [crossBorder, setCrossBorder] = useState<boolean>(false);
  const [minorPrivacyGap, setMinorPrivacyGap] = useState<boolean>(false);
  const [twoWeekFantasy, setTwoWeekFantasy] = useState<boolean>(false);

  // Plain-spoken De-Slop Live Tester
  const [rawJargonSample, setRawJargonSample] = useState<string>(UI_COPY['zh-CN'].defaults.rawJargonSample);

  // Stock-Style Quant Factor State
  const [regime, setRegime] = useState<ScoringRegimeId>('powerlaw');
  const [pmfPain, setPmfPain] = useState<number>(86);
  const [oddsRatio, setOddsRatio] = useState<number>(8.5);
  const [cashSafety, setCashSafety] = useState<number>(74);
  const [moatScore] = useState<number>(79);
  const [orgFit] = useState<number>(76);
  const [maxDrawdownPct, setMaxDrawdownPct] = useState<number>(9);

  // Multiplayer Whiteboard Funnel -> Tax-Adjusted P&L State
  const [funnelRates, setFunnelRates] = useState<Array<{ id: string; conversionPct: number; unitPrice: number; unitVariableCost: number }>>([
    { id: 'f1', conversionPct: 4.5, unitPrice: 99, unitVariableCost: 18 },
    { id: 'f2', conversionPct: 22, unitPrice: 2980, unitVariableCost: 480 },
    { id: 'f3', conversionPct: 35, unitPrice: 6800, unitVariableCost: 950 },
  ]);
  const [capex, setCapex] = useState<number>(95000);
  const [fixedOpex, setFixedOpex] = useState<number>(58000);
  const [taxPct] = useState<number>(11);
  const [lagDays] = useState<number>(30);
  const availableMasterCash = edition === 'spark' ? 5000 : 800000;

  // Negotiation Sparring & RSI State
  const [sparringStep, setSparringStep] = useState<number>(2);
  const [rsiRating, setRsiRating] = useState<number>(5);

  const handleLocaleSwitch = (nextLoc: LocaleCode) => {
    const nextDefaults = UI_COPY[nextLoc].defaults;
    if (ALL_DEFAULT_TITLES.has(ideaTitle)) setIdeaTitle(nextDefaults.ideaTitle);
    if (ALL_DEFAULT_Q1.has(q1Motivation)) setQ1Motivation(nextDefaults.q1Motivation);
    if (ALL_DEFAULT_Q2.has(q2TaxTech)) setQ2TaxTech(nextDefaults.q2TaxTech);
    if (ALL_DEFAULT_OWNERS.has(dedicatedOwner)) setDedicatedOwner(nextDefaults.dedicatedOwner);
    if (ALL_DEFAULT_JARGON.has(rawJargonSample)) setRawJargonSample(nextDefaults.rawJargonSample);
    setLocale(nextLoc);
  };

  const funnelNodes: WhiteboardFunnelNode[] = useMemo(
    () =>
      funnelRates.map((item, idx) => ({
        ...item,
        label: ui.defaults.funnelLabels[idx] || `Stage ${idx + 1}`,
      })),
    [funnelRates, ui.defaults.funnelLabels]
  );

  const charter = useMemo(() => {
    const emptyPrompt = { executive: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' }, spark: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' } };
    return evaluateProblemCharter(
      ideaTitle,
      [
        { id: 'g1', layer: 1, weight: 50, prompt: emptyPrompt, answer: q1Motivation },
        { id: 'g2', layer: 3, weight: 50, prompt: emptyPrompt, answer: q2TaxTech },
      ],
      maxLoss,
      dedicatedOwner,
      locale
    );
  }, [ideaTitle, q1Motivation, q2TaxTech, maxLoss, dedicatedOwner, locale]);

  const hardGates = useMemo(
    () =>
      auditFiveHardGates({
        edition,
        locale,
        hasMissingInputInvoices: missingInvoices,
        crossBorderDataOrTrade: crossBorder,
        involvesMinorsDataWithoutConsent: minorPrivacyGap,
        unrealisticTwoWeekAiBuild: twoWeekFantasy,
      }),
    [edition, locale, missingInvoices, crossBorder, minorPrivacyGap, twoWeekFantasy]
  );

  const anyHardVeto = hardGates.some((g) => g.vetoTriggered);

  const quantVerdict = useMemo(
    () =>
      scoreStrategicIdea(
        {
          pmfPainScore: pmfPain,
          asymmetricOddsRatio: oddsRatio,
          cashPaybackSafety: cashSafety,
          antiCrushMoat: moatScore,
          orgBandwidthFit: orgFit,
          maxCashDrawdownPct: maxDrawdownPct,
          hardProfessionalVeto: anyHardVeto,
        },
        regime,
        locale
      ),
    [pmfPain, oddsRatio, cashSafety, moatScore, orgFit, maxDrawdownPct, anyHardVeto, regime, locale]
  );

  const pnl = useMemo(
    () =>
      compileWhiteboardToTaxPnL(
        funnelNodes,
        edition === 'spark' ? Math.round(capex / 200) : capex,
        edition === 'spark' ? Math.round(fixedOpex / 200) : fixedOpex,
        taxPct,
        lagDays,
        availableMasterCash,
        edition === 'spark' ? 400 : 12000
      ),
    [funnelNodes, capex, fixedOpex, taxPct, lagDays, edition, availableMasterCash]
  );

  const deSlopDemo = useMemo(() => enforcePlainSpoken(rawJargonSample), [rawJargonSample]);
  const wbsPlan = useMemo(
    () => compileDualTrackExecutionPlan(ideaTitle, quantVerdict, edition, locale),
    [ideaTitle, quantVerdict, edition, locale]
  );
  const cuaGuide = useMemo(() => buildCuaGuidance(edition, locale), [edition, locale]);
  const rsiGate = useMemo(
    () =>
      validateRsiCandidatePatch(
        {
          antiSycophancyScore: 94,
          plainSpokenScore: 96,
          baselineAntiSycophancy: 91,
          baselinePlainSpoken: 93,
          historicalBrierImprovement: rsiRating >= 4 ? 0.092 : -0.02,
        },
        locale
      ),
    [rsiRating, locale]
  );

  const applyThoughtBranch = (b: 'heavy' | 'light_mvp' | 'hybrid') => {
    setActiveBranch(b);
    if (b === 'heavy') {
      setCapex(360000);
      setFixedOpex(145000);
      setMaxDrawdownPct(28);
      setCashSafety(48);
      setOddsRatio(4.5);
    } else if (b === 'light_mvp') {
      setCapex(95000);
      setFixedOpex(58000);
      setMaxDrawdownPct(9);
      setCashSafety(74);
      setOddsRatio(8.5);
    } else {
      setCapex(65000);
      setFixedOpex(42000);
      setMaxDrawdownPct(6);
      setCashSafety(84);
      setOddsRatio(11.5);
      setPmfPain(90);
    }
  };

  const verdictLabel =
    quantVerdict.verdict === 'CORE_CONVICTION'
      ? dict.metaphors.verdictCore
      : quantVerdict.verdict === 'CALL_OPTION_MVP'
        ? dict.metaphors.verdictOption
        : quantVerdict.verdict === 'LIMIT_ORDER_WATCH'
          ? dict.metaphors.verdictWatch
          : dict.metaphors.verdictVeto;

  const verdictTagClass =
    quantVerdict.verdict === 'CORE_CONVICTION'
      ? 'tag-ok'
      : quantVerdict.verdict === 'CALL_OPTION_MVP'
        ? 'tag-accent'
        : quantVerdict.verdict === 'LIMIT_ORDER_WATCH'
          ? 'tag-warn'
          : 'tag-danger';

  const activeHatObj = HAT_META.find((h) => h.id === activeHat) || HAT_META[5];
  const benchmarkScores = REGIME_WEIGHTS[regime].benchmark;

  const renderCashSvg = () => {
    const allPts = [
      ...pnl.monthlyNetCashCurve.optimistic,
      ...pnl.monthlyNetCashCurve.baseline,
      ...pnl.monthlyNetCashCurve.pessimistic,
    ];
    const minV = Math.min(0, ...allPts);
    const maxV = Math.max(availableMasterCash * 1.2, ...allPts);
    const span = Math.max(1, maxV - minV);
    const toPath = (arr: number[]) =>
      arr
        .map((v, idx) => {
          const x = 32 + (idx / 11) * 290;
          const y = 132 - ((v - minV) / span) * 108;
          return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    const redlineY = 132 - ((availableMasterCash * 0.2 - minV) / span) * 108;

    return (
      <svg viewBox="0 0 336 156" style={{ width: '100%', height: '156px', display: 'block' }} role="img" aria-label={dict.metaphors.runway}>
        <line x1="32" y1={redlineY} x2="322" y2={redlineY} stroke="#ef4444" strokeDasharray="4 4" strokeWidth="1.2" />
        <text x="36" y={Math.max(14, redlineY - 4)} fill="#ef4444" fontSize="10">
          {ui.cashSvg.redlineLabel}
        </text>
        <path d={toPath(pnl.monthlyNetCashCurve.optimistic)} fill="none" stroke="#10b981" strokeWidth="1.8" />
        <path d={toPath(pnl.monthlyNetCashCurve.baseline)} fill="none" stroke="#3b82f6" strokeWidth="2.5" />
        <path d={toPath(pnl.monthlyNetCashCurve.pessimistic)} fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeDasharray="3 3" />
        <text x="32" y="149" fill="currentColor" opacity="0.65" fontSize="10">
          {ui.cashSvg.axisStartLabel}
        </text>
        <text x="295" y="149" fill="currentColor" opacity="0.65" fontSize="10">
          M12
        </text>
      </svg>
    );
  };

  return (
    <div className="app-shell" data-edition={edition}>
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-badge">{edition === 'spark' ? '✦' : 'Α'}</div>
          <div>
            <div className="brand-title">{dict.brandTitle}</div>
            <div className="brand-sub">{dict.brandSubtitle}</div>
          </div>
        </div>

        <div className="top-controls">
          <div className="seg-group" role="group" aria-label="Workspace View">
            <button type="button" className={`seg-btn ${viewMode === 'studio' ? 'active' : ''}`} onClick={() => setViewMode('studio')}>
              <Compass size={14} /> {dict.views.studio}
            </button>
            <button type="button" className={`seg-btn ${viewMode === 'collab' ? 'active' : ''}`} onClick={() => setViewMode('collab')}>
              <Users size={14} /> {dict.views.collab}
            </button>
            <button type="button" className={`seg-btn ${viewMode === 'roadshow' ? 'active' : ''}`} onClick={() => setViewMode('roadshow')}>
              <Presentation size={14} /> {dict.views.roadshow}
            </button>
          </div>

          <div className="seg-group" role="group" aria-label="Edition Switcher">
            <button type="button" className={`seg-btn ${edition === 'executive' ? 'active' : ''}`} onClick={() => setEdition('executive')}>
              {ui.editionExecBtn}
            </button>
            <button type="button" className={`seg-btn ${edition === 'spark' ? 'active' : ''}`} onClick={() => setEdition('spark')}>
              <Sparkles size={13} /> {ui.editionSparkBtn}
            </button>
          </div>

          <div className="seg-group" role="group" aria-label="Locale Switcher">
            {(['zh-CN', 'zh-TW', 'en-US'] as LocaleCode[]).map((loc) => (
              <button
                key={loc}
                type="button"
                className={`seg-btn ${locale === loc ? 'active' : ''}`}
                aria-label={`Switch locale to ${loc}`}
                onClick={() => handleLocaleSwitch(loc)}
              >
                <Globe size={12} /> {loc === 'zh-CN' ? '简' : loc === 'zh-TW' ? '繁' : 'EN'}
              </button>
            ))}
          </div>

          <button type="button" className="btn-accent" aria-label={dict.cuaHelperName} onClick={() => setShowCua((v) => !v)}>
            <Eye size={14} /> {dict.cuaHelperName}
          </button>
        </div>
      </header>

      <div className="jurisdiction-banner">
        <span>{dict.jurisdictionPackNote}</span>
        <span>
          {ui.blindMaskBanner}: <strong>{charter.anonymousMaskId}</strong> · {ui.cleanRoomBanner}: <strong>100% MIT + Apache-2.0</strong>
        </span>
      </div>

      {viewMode === 'studio' && (
        <main className="studio-grid">
          <div className="col-stack">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <ShieldAlert size={15} /> {dict.sections.grillGate}
                </div>
                <span className={`tag ${charter.unlocked ? 'tag-ok' : 'tag-danger'}`}>
                  {charter.clarityScore}% {charter.unlocked ? ui.unlockedBadge : ui.lockedBadge}
                </span>
              </div>

              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${charter.clarityScore}%`,
                    background: charter.unlocked ? 'var(--ok)' : 'var(--danger)',
                  }}
                />
              </div>

              <label className="field-label">{ui.grill.ideaLabel}</label>
              <input className="text-input" value={ideaTitle} onChange={(e) => setIdeaTitle(e.target.value)} />

              <label className="field-label">{ui.grill.q1Label}</label>
              <textarea className="text-area" value={q1Motivation} onChange={(e) => setQ1Motivation(e.target.value)} />

              <label className="field-label">{ui.grill.q2Label}</label>
              <textarea className="text-area" value={q2TaxTech} onChange={(e) => setQ2TaxTech(e.target.value)} />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label className="field-label">{ui.grill.maxLossLabel}</label>
                  <input
                    className="text-input"
                    type="number"
                    value={maxLoss}
                    onChange={(e) => setMaxLoss(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">{ui.grill.ownerLabel}</label>
                  <input
                    className="text-input"
                    value={dedicatedOwner}
                    onChange={(e) => setDedicatedOwner(e.target.value)}
                  />
                </div>
              </div>

              {charter.redlineAssumptions.map((warn, i) => (
                <div key={i} className="tag tag-danger" style={{ display: 'block', borderRadius: '8px', padding: '6px 8px', marginTop: '4px' }}>
                  {warn}
                </div>
              ))}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <GitBranch size={15} /> {ui.fork.title}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <button
                  type="button"
                  className={`seg-btn ${activeBranch === 'heavy' ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between', border: '1px solid var(--border-line)' }}
                  onClick={() => applyThoughtBranch('heavy')}
                >
                  <span>{ui.fork.heavyName}</span>
                  <span className="tag tag-danger">{ui.fork.heavyTag}</span>
                </button>
                <button
                  type="button"
                  className={`seg-btn ${activeBranch === 'light_mvp' ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between', border: '1px solid var(--border-line)' }}
                  onClick={() => applyThoughtBranch('light_mvp')}
                >
                  <span>{ui.fork.lightName}</span>
                  <span className="tag tag-ok">{ui.fork.lightTag}</span>
                </button>
                <button
                  type="button"
                  className={`seg-btn ${activeBranch === 'hybrid' ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between', border: '1px solid var(--border-line)' }}
                  onClick={() => applyThoughtBranch('hybrid')}
                >
                  <span>{ui.fork.hybridName}</span>
                  <span className="tag tag-purple">{ui.fork.hybridTag}</span>
                </button>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Cpu size={15} /> {ui.quota.title}
                </div>
                <span className="tag tag-ok">{ui.quota.maxBadge}</span>
              </div>
              {seatBindings.map((b) => (
                <div key={b.seatId} className="mini-card">
                  <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>{b.seatLabel[locale]}</div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '11px' }}>
                    {(['primaryModel', 'fallbackModel'] as const).map((field) => (
                      <label key={field}>
                        {field === 'primaryModel' ? ui.quota.primaryPrefix : ui.quota.fallbackPrefix}{' '}
                        <select value={b[field]} onChange={(e) => updateSeat(b.seatId, { [field]: e.target.value })}>
                          {SEAT_MODEL_WHITELIST.map((m) => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </label>
                    ))}
                    <label>
                      {ui.quota.effortLabel}{' '}
                      <select value={b.effort} onChange={(e) => updateSeat(b.seatId, { effort: e.target.value as ModelChannelBinding['effort'] })}>
                        {EFFORT_LEVELS.map((lv) => <option key={lv} value={lv}>{lv.toUpperCase()}</option>)}
                      </select>
                    </label>
                  </div>
                </div>
              ))}
              <button type="button" className="seg-btn" onClick={resetSeats}>{ui.quota.reset}</button>
            </section>
          </div>

          <div className="col-stack">
            <LivePanel
              copy={ui.live[edition]}
              edition={edition}
              locale={locale}
              ideaTitle={ideaTitle}
              maxLoss={maxLoss}
              dedicatedOwner={dedicatedOwner}
              seatBindings={seatBindings}
            />
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Bot size={15} /> {dict.sections.chiefTelemetry}
                </div>
                <div className="seg-group">
                  {(['directed_chain', 'dual_arena_swarm', 'red_blue_premortem'] as OrchestrationPattern[]).map((pat) => (
                    <button
                      key={pat}
                      type="button"
                      className={`seg-btn ${pattern === pat ? 'active' : ''}`}
                      onClick={() => setPattern(pat)}
                    >
                      {ui.telemetry.patterns[pat]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kpi-row">
                <div className="kpi-box">
                  <div className="kpi-label">{ui.telemetry.kpiChainLabel}</div>
                  <div className="kpi-num" style={{ fontSize: '14px' }}>
                    {ui.telemetry.kpiChainValues[pattern]}
                  </div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">{ui.telemetry.kpiEchoLabel}</div>
                  <div className="kpi-num" style={{ fontSize: '14px' }}>{ui.telemetry.kpiEchoValue}</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">{ui.telemetry.kpiSocialLabel}</div>
                  <div className="kpi-num" style={{ fontSize: '14px' }}>{ui.telemetry.kpiSocialValue}</div>
                </div>
              </div>

              <div className="mini-card">
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  {ui.telemetry.dissentTitle}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  • <strong>{ui.telemetry.dissentLeadEngName}</strong>: {ui.telemetry.dissentLeadEngQuote}
                  <br />• <strong>{ui.telemetry.dissentConsumerName}</strong>: {ui.telemetry.dissentConsumerQuote}
                </div>
              </div>

              <div className="mini-card" style={{ marginTop: '8px' }}>
                <label className="field-label">{ui.telemetry.deSlopLabel}</label>
                <input className="text-input" value={rawJargonSample} onChange={(e) => setRawJargonSample(e.target.value)} />
                <div style={{ fontSize: '12px' }}>
                  <span className="tag tag-ok">{ui.telemetry.deSlopBadge(deSlopDemo.rewriteCount)}</span>{' '}
                  <span>{deSlopDemo.cleanedText}</span>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Layers size={15} /> {dict.sections.sevenHatsAndSwarm}
                </div>
              </div>
              <div className="hat-bar" style={{ marginBottom: '10px' }}>
                {HAT_META.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className={`hat-pill ${activeHat === h.id ? 'active' : ''}`}
                    onClick={() => setActiveHat(h.id)}
                  >
                    <span className="hat-dot" style={{ background: h.color }} />
                    {h.label[locale]}
                  </button>
                ))}
              </div>
              <div className="mini-card" style={{ marginBottom: '10px' }}>
                <div style={{ fontSize: '12px', fontWeight: 600 }}>
                  {activeHatObj.label[locale]} · {ui.hatsAndStrike.disciplineSuffix}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{activeHatObj.focus[locale]}</div>
              </div>

              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                <button type="button" className={`seg-btn ${strikeMode === 'elevate' ? 'active' : ''}`} style={{ border: '1px solid var(--border-line)' }} onClick={() => setStrikeMode('elevate')}>
                  <Zap size={13} /> {ui.hatsAndStrike.btnElevate}
                </button>
                <button type="button" className={`seg-btn ${strikeMode === 'crush_peers' ? 'active' : ''}`} style={{ border: '1px solid var(--border-line)' }} onClick={() => setStrikeMode('crush_peers')}>
                  {ui.hatsAndStrike.btnCrushPeers}
                </button>
                <button type="button" className={`seg-btn ${strikeMode === 'giant_stress' ? 'active' : ''}`} style={{ border: '1px solid var(--border-line)' }} onClick={() => setStrikeMode('giant_stress')}>
                  {ui.hatsAndStrike.btnGiantStress}
                </button>
              </div>

              <div className="mini-card">
                {strikeMode === 'elevate' && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>{ui.hatsAndStrike.elevateTitle}</strong> {ui.hatsAndStrike.elevateBody}
                  </div>
                )}
                {strikeMode === 'crush_peers' && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>{ui.hatsAndStrike.crushTitle}</strong> {ui.hatsAndStrike.crushBody}
                  </div>
                )}
                {strikeMode === 'giant_stress' && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>{ui.hatsAndStrike.giantTitle}</strong> {ui.hatsAndStrike.giantBody}
                  </div>
                )}
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Scale size={15} /> {dict.sections.hardGateSeats}
                </div>
                <span className={`tag ${anyHardVeto ? 'tag-danger' : 'tag-ok'}`}>
                  {anyHardVeto ? ui.hardGates.vetoActiveBadge : ui.hardGates.allGreenBadge}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px', fontSize: '12px' }}>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={missingInvoices} onChange={(e) => setMissingInvoices(e.target.checked)} /> {ui.hardGates.chkMissingInvoices}
                </label>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={twoWeekFantasy} onChange={(e) => setTwoWeekFantasy(e.target.checked)} /> {ui.hardGates.chkTwoWeekFantasy}
                </label>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={minorPrivacyGap} onChange={(e) => setMinorPrivacyGap(e.target.checked)} /> {ui.hardGates.chkMinorPrivacy}
                </label>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={crossBorder} onChange={(e) => setCrossBorder(e.target.checked)} /> {ui.hardGates.chkCrossBorder}
                </label>
              </div>

              {hardGates.map((g) => (
                <div
                  key={g.seatId}
                  className="mini-card"
                  style={{
                    borderLeft: `3px solid ${g.vetoTriggered ? 'var(--danger)' : 'var(--ok)'}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700 }}>
                    <span>{g.seatId.toUpperCase()} · {g.modelSignature}</span>
                    <span className={`tag ${g.vetoTriggered ? 'tag-danger' : 'tag-ok'}`}>
                      {g.vetoTriggered ? ui.hardGates.vetoTag : ui.hardGates.passTag}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', marginTop: '4px' }}>{g.plainVerdict}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                    {ui.hardGates.flipPrefix}: {g.flipThreshold}
                  </div>
                </div>
              ))}
            </section>
          </div>

          <div className="col-stack">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <TrendingUp size={15} /> {dict.sections.quantAndPnl}
                </div>
                <span className={`tag ${verdictTagClass}`}>{verdictLabel}</span>
              </div>

              <div className="seg-group" style={{ width: '100%', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap' }}>
                {(['cashcow', 'powerlaw', 'blitz', 'efficiency'] as ScoringRegimeId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`seg-btn ${regime === id ? 'active' : ''}`}
                    onClick={() => setRegime(id)}
                  >
                    {ui.quant.regimes[id]}
                  </button>
                ))}
              </div>

              <div className="kpi-row">
                <div className="kpi-box">
                  <div className="kpi-label">{ui.quant.compositeLabel}</div>
                  <div className="kpi-num">{quantVerdict.compositeScore}</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">{ui.quant.sharpeLabel}</div>
                  <div className="kpi-num">{quantVerdict.strategicSharpe}</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">{ui.quant.kellyLabel}</div>
                  <div className="kpi-num">{quantVerdict.quarterKellyPositionPct}%</div>
                </div>
              </div>

              {quantVerdict.vetoReasons.map((vr, idx) => (
                <div key={idx} className="tag tag-danger" style={{ display: 'block', borderRadius: '8px', padding: '6px 9px', marginBottom: '8px' }}>
                  <AlertTriangle size={12} style={{ verticalAlign: 'middle' }} /> {vr}
                </div>
              ))}

              <div className="mini-card" style={{ marginBottom: '12px' }}>
                {ui.quant.factorLabels.map((lbl, idx) => {
                  const val = quantVerdict.normalizedFactors[idx];
                  const bench = benchmarkScores[idx];
                  return (
                    <div key={lbl} style={{ marginBottom: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                        <span>{lbl}</span>
                        <span>
                          <strong>{val}</strong> / {ui.quant.benchmarkPrefix} {bench}
                        </span>
                      </div>
                      <div style={{ position: 'relative', height: '7px', background: 'var(--bg-subtle)', borderRadius: '99px' }}>
                        <div
                          style={{
                            width: `${val}%`,
                            height: '100%',
                            borderRadius: '99px',
                            background: val >= bench ? 'var(--accent)' : 'var(--warn)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="slider-row">
                <div className="slider-top">
                  <span>{ui.quant.sliderPmf}</span>
                  <strong>{pmfPain} {ui.quant.pointsSuffix}</strong>
                </div>
                <input type="range" min={15} max={100} value={pmfPain} aria-label={ui.quant.sliderPmf} onChange={(e) => setPmfPain(Number(e.target.value))} />
              </div>

              <div className="slider-row">
                <div className="slider-top">
                  <span>{ui.quant.sliderOdds}</span>
                  <strong>{oddsRatio.toFixed(1)}×</strong>
                </div>
                <input type="range" min={1} max={15} step={0.5} value={oddsRatio} aria-label={ui.quant.sliderOdds} onChange={(e) => setOddsRatio(Number(e.target.value))} />
              </div>

              <div className="slider-row">
                <div className="slider-top">
                  <span>{ui.quant.sliderSafety}</span>
                  <strong>{cashSafety} {ui.quant.pointsSuffix}</strong>
                </div>
                <input type="range" min={15} max={100} value={cashSafety} aria-label={ui.quant.sliderSafety} onChange={(e) => setCashSafety(Number(e.target.value))} />
              </div>

              <div className="slider-row">
                <div className="slider-top">
                  <span>{ui.quant.sliderDrawdown}</span>
                  <strong>{maxDrawdownPct}%</strong>
                </div>
                <input type="range" min={2} max={40} value={maxDrawdownPct} aria-label={ui.quant.sliderDrawdown} onChange={(e) => setMaxDrawdownPct(Number(e.target.value))} />
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Activity size={15} /> {dict.metaphors.runway}
                </div>
                <span className={`tag ${pnl.circuitBreakerTriggered ? 'tag-danger' : 'tag-ok'}`}>
                  {pnl.circuitBreakerTriggered
                    ? ui.cashSvg.breachedBadge
                    : pnl.breakevenMonth
                      ? ui.cashSvg.breakevenBadge(pnl.breakevenMonth)
                      : ui.cashSvg.rampingBadge}
                </span>
              </div>
              {renderCashSvg()}
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px', display: 'flex', justifyContent: 'space-between' }}>
                <span>{dict.metaphors.capex}: {ui.currencySymbol}{pnl.capexStartup.toLocaleString()}</span>
                <span>{ui.cashSvg.taxAndLagSummary(taxPct, lagDays)}</span>
              </div>
            </section>
          </div>
        </main>
      )}

      {viewMode === 'collab' && (
        <main className="collab-layout">
          <section className="panel">
            <div className="panel-head">
              <div className="panel-title">
                <Users size={16} /> {dict.sections.whiteboardAndMeeting}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                <span className="cursor-pill" style={{ borderColor: '#3b82f6' }}>{ui.collab.cursors[0]}</span>
                <span className="cursor-pill" style={{ borderColor: '#10b981' }}>{ui.collab.cursors[1]}</span>
                <span className="cursor-pill" style={{ borderColor: '#a855f7' }}>{ui.collab.cursors[2]}</span>
                <span className="cursor-pill" style={{ borderColor: '#f59e0b' }}>{ui.collab.cursors[3]}</span>
              </div>
            </div>

            <div className="whiteboard-stage">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13px' }}>{ui.collab.whiteboardBanner}</strong>
                <span className="tag tag-warn">{ui.collab.cpaNote(taxPct, lagDays)}</span>
              </div>

              <div className="funnel-chain">
                {funnelNodes.map((node, idx) => (
                  <div key={node.id} className="panel" style={{ background: 'var(--bg-panel)' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px' }}>
                      {ui.collab.nodePrefix} {idx + 1}: {node.label}
                    </div>
                    <label className="field-label">{ui.collab.convLabel}</label>
                    <input
                      className="text-input"
                      type="number"
                      step="0.5"
                      value={node.conversionPct}
                      onChange={(e) => {
                        const next = [...funnelRates];
                        next[idx] = { ...next[idx], conversionPct: Number(e.target.value) };
                        setFunnelRates(next);
                      }}
                    />
                    <label className="field-label">{ui.collab.priceLabel}</label>
                    <input
                      className="text-input"
                      type="number"
                      value={node.unitPrice}
                      onChange={(e) => {
                        const next = [...funnelRates];
                        next[idx] = { ...next[idx], unitPrice: Number(e.target.value) };
                        setFunnelRates(next);
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div className="two-col">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Video size={15} /> {ui.collab.livekitTitle}
                </div>
                <span className="tag tag-ok">{ui.collab.livekitBadge}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginBottom: '12px' }}>
                <div className="mini-card">
                  <div style={{ fontSize: '12px', fontWeight: 700 }}>
                    <Mic size={13} /> {ui.collab.humanSeatTitle}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {ui.collab.humanSeatDesc}
                  </div>
                </div>
                <div className="mini-card">
                  <div style={{ fontSize: '12px', fontWeight: 700 }}>
                    <Bot size={13} /> {ui.collab.aiSeatTitle}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {edition === 'spark' ? ui.collab.aiSeatDescSpark : ui.collab.aiSeatDescExec}
                  </div>
                </div>
              </div>
              {renderCashSvg()}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">{ui.collab.notesTitle}</div>
                <span className="tag tag-accent">{ui.collab.notesBadge}</span>
              </div>
              <div className="mini-card" style={{ fontSize: '12px', lineHeight: 1.65 }}>
                <p style={{ margin: '0 0 8px' }}>
                  <strong>{ui.collab.note1Lead}</strong> {ui.collab.note1Body}
                </p>
                <p style={{ margin: 0 }}>
                  <strong>{ui.collab.note2Lead}</strong> {ui.collab.note2Body}
                </p>
              </div>
            </section>
          </div>
        </main>
      )}

      {viewMode === 'roadshow' && (
        <main className="roadshow-layout">
          <div className="two-col">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <CheckCircle2 size={16} /> {dict.sections.executionAndFilm}
                </div>
                <span className={`tag ${verdictTagClass}`}>{ui.roadshow.finalDirectivePrefix}{verdictLabel}</span>
              </div>

              <div className="mini-card" style={{ marginBottom: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700 }}>{ui.roadshow.kpiAuditTitle}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  {ui.roadshow.kpiAuditBody}
                </div>
              </div>

              <table className="wbs-table">
                <thead>
                  <tr>
                    <th>{ui.roadshow.thTrack}</th>
                    <th>{ui.roadshow.thActionAndDod}</th>
                    <th>{ui.roadshow.thKillGate}</th>
                  </tr>
                </thead>
                <tbody>
                  {wbsPlan.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className={`tag ${item.executorType === 'orca_local_agent' ? 'tag-purple' : 'tag-accent'}`}>
                          {item.executorType === 'orca_local_agent' ? ui.roadshow.trackOrca : ui.roadshow.trackHuman}
                        </span>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>{item.assignee}</div>
                      </td>
                      <td>
                        <strong>{item.title}</strong>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                          {ui.roadshow.dodPrefix}: {item.dodMetric}
                        </div>
                      </td>
                      <td style={{ color: 'var(--danger)', fontWeight: 600 }}>{item.killGateThreshold}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <div className="col-stack">
              <section className="panel">
                <div className="panel-head">
                  <div className="panel-title">
                    <Film size={15} /> {ui.roadshow.filmTitle}
                  </div>
                  <span className="tag tag-ok">{ui.roadshow.filmBadge}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
                  {ui.roadshow.filmCards.map((fc) => (
                    <div key={fc.title} className="mini-card">
                      <strong>{fc.title}</strong>
                      <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{fc.desc}</div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div className="panel-title">{ui.roadshow.sparringTitle}</div>
                  <button
                    type="button"
                    className="seg-btn active"
                    onClick={() => setSparringStep((s) => (s > 1 ? s - 1 : 3))}
                  >
                    {ui.roadshow.sparringRewindBtn(sparringStep)}
                  </button>
                </div>
                <div className="mini-card" style={{ fontSize: '12px' }}>
                  <div>
                    <strong>{ui.roadshow.sparringInvestorLead}</strong> {ui.roadshow.sparringInvestorQuote}
                  </div>
                  <div style={{ color: 'var(--warn)', fontSize: '11px', marginTop: '4px' }}>
                    {ui.roadshow.sparringHud(sparringStep * 22)}
                  </div>
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div className="panel-title">
                    <RefreshCw size={15} /> {dict.sections.rsiEvolution}
                  </div>
                  <span className={`tag ${rsiGate.approvedForMerge ? 'tag-ok' : 'tag-warn'}`}>
                    {rsiGate.approvedForMerge ? ui.roadshow.rsiMergedBadge : ui.roadshow.rsiBlockedBadge}
                  </span>
                </div>
                <div style={{ fontSize: '12px', marginBottom: '8px' }}>
                  {ui.roadshow.rsiRatePrompt}
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={`seg-btn ${rsiRating === star ? 'active' : ''}`}
                      style={{ marginLeft: '4px', border: '1px solid var(--border-line)' }}
                      aria-label={`Rate ${star} stars`}
                      onClick={() => setRsiRating(star)}
                    >
                      {star} ★
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{rsiGate.reason}</div>
              </section>
            </div>
          </div>
        </main>
      )}

      {showCua && (
        <aside className="cua-drawer" aria-label={dict.cuaHelperName}>
          <div className="panel-head">
            <div className="panel-title">
              <Eye size={15} /> {dict.cuaHelperName}
            </div>
            <button type="button" className="seg-btn" aria-label={ui.cua.closeAria} onClick={() => setShowCua(false)}>
              ✕
            </button>
          </div>
          <div className="tag tag-accent" style={{ marginBottom: '8px' }}>
            {dict.cuaActionBadge}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {ui.cua.focusWindowPrefix}{cuaGuide.activeWindowTitle}
          </div>
          <div className="spotlight-demo">{cuaGuide.coachPrompt}</div>
          <div style={{ fontSize: '12px', fontWeight: 600 }}>{cuaGuide.suggestedNextStep}</div>
        </aside>
      )}
    </div>
  );
}
