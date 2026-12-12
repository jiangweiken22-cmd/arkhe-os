import React, { useMemo, useState } from 'react';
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
import {
  DEFAULT_ROLE_QUOTA_BINDINGS,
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

const HAT_META: Array<{ id: ThinkingHatColor; color: string; label: Record<LocaleCode, string>; focus: Record<LocaleCode, string> }> = [
  { id: 'white', color: '#e2e8f0', label: { 'zh-CN': '白帽 · 纯事实底账', 'zh-TW': '白帽 · 純事實底帳', 'en-US': 'White · Pure Facts' }, focus: { 'zh-CN': '仅允许引用联网实测报价、社媒原帖与公司现金余额，严禁主观看法。', 'zh-TW': '僅允許引用聯網實測報價、社群原帖與公司現金餘額，嚴禁主觀看法。', 'en-US': 'Strictly verified quotes, scraped user posts, and cash ledger balances only.' } },
  { id: 'red', color: '#ef4444', label: { 'zh-CN': '红帽 · 直觉与抵触', 'zh-TW': '紅帽 · 直覺與抵觸', 'en-US': 'Red · Gut & Friction' }, focus: { 'zh-CN': '暴露高管与中层走廊私聊里的真实焦虑、部门抢预算私心与直觉排斥。', 'zh-TW': '暴露高管與中層走廊私聊裡的真實焦慮、部門搶預算私心與直覺排斥。', 'en-US': 'Surfaces raw gut feelings, hallway pushback, and departmental turf friction.' } },
  { id: 'black', color: '#64748b', label: { 'zh-CN': '黑帽 · 死穴与熔断', 'zh-TW': '黑帽 · 死穴與熔斷', 'en-US': 'Black · Lethal Risks' }, focus: { 'zh-CN': '法务、CPA 财税、合规与冷血挑刺官集中火力寻找一击必杀的亏损死穴。', 'zh-TW': '法務、會計稅務、法遵與冷血挑刺官集中火力尋找一擊必殺的虧損死穴。', 'en-US': 'Legal, CPA, Compliance, and Contrarian hunt fatal blind spots and cash traps.' } },
  { id: 'yellow', color: '#eab308', label: { 'zh-CN': '黄帽 · 复利与上限', 'zh-TW': '黃帽 · 複利與上限', 'en-US': 'Yellow · Compound Upside' }, focus: { 'zh-CN': '测算战略协同复利、品牌溢价与复用现有私域渠道的顺风放大倍数。', 'zh-TW': '測算戰略協同複利、品牌溢價與複用現有私域渠道的順風放大倍數。', 'en-US': 'Evaluates compound asset reuse, distribution tailwinds, and strategic optionality.' } },
  { id: 'green', color: '#22c55e', label: { 'zh-CN': '绿帽 · 杂交与破局', 'zh-TW': '綠帽 · 雜交與破局', 'en-US': 'Green · Creative Pivot' }, focus: { 'zh-CN': '把半成品点子基因杂交，寻找零代码预售或借船出海的轻资产新切口。', 'zh-TW': '把半成品點子基因雜交，尋找零程式碼預售或借船出海的輕資產新切口。', 'en-US': 'Cross-breeds half-baked ideas into capital-light pre-sale or partner pivots.' } },
  { id: 'purple', color: '#a855f7', label: { 'zh-CN': '紫金帽 · 第一性原理与赔率', 'zh-TW': '紫金帽 · 第一性原理與賠率', 'en-US': 'Purple-Gold · First Principles & Odds' }, focus: { 'zh-CN': '第 7 顶企业家专属帽：剥离行业惯例回到物理成本极限，裁决“小亏博十倍”非对称赔率！', 'zh-TW': '第 7 頂企業家專屬帽：剝離行業慣例回到物理成本極限，裁決「小虧博十倍」非對稱賠率！', 'en-US': '7th Entrepreneur Hat: strips convention to physical cost limits & asymmetric 10x odds!' } },
  { id: 'blue', color: '#3b82f6', label: { 'zh-CN': '蓝帽 · 总管控场收敛', 'zh-TW': '藍帽 · 總管控場收斂', 'en-US': 'Blue · Chief-of-Staff Control' }, focus: { 'zh-CN': '大内总管控制换帽节拍、拦截 60% 同质化马屁回音室并汇总白盒述职单。', 'zh-TW': '大內總管控制換帽節拍、攔截 60% 同質化馬屁回音室並彙總白盒述職單。', 'en-US': 'Chief-of-Staff governs turn cadence, blocks echo chambers, and compiles glass-box telemetry.' } },
];

export function App() {
  const [edition, setEdition] = useState<EditionMode>('executive');
  const [locale, setLocale] = useState<LocaleCode>('zh-CN');
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('studio');
  const [showCua, setShowCua] = useState<boolean>(false);

  // Stage 0 Heavyweight Grill Me State
  const [ideaTitle, setIdeaTitle] = useState<string>('老板非常看好的 AI 软硬件创客实训营与订阅平台');
  const [q1Motivation, setQ1Motivation] = useState<string>('现有咨询业务靠人力交付难扩规模，3 家合作校与 40 位家长已明确询问暑期付费名额');
  const [q2TaxTech, setQ2TaxTech] = useState<string>('硬件走成熟开源件直采拿 13% 专票，软件复用本地订阅模型把单客边际算力压在客单价 8% 内');
  const [maxLoss, setMaxLoss] = useState<number>(120000);
  const [dedicatedOwner, setDedicatedOwner] = useState<string>('小李（全职脱产一号位）');

  // Orchestration, Hats & Dimensional Strike State
  const [pattern, setPattern] = useState<OrchestrationPattern>('directed_chain');
  const [activeHat, setActiveHat] = useState<ThinkingHatColor>('purple');
  const [strikeMode, setStrikeMode] = useState<'elevate' | 'crush_peers' | 'giant_stress'>('giant_stress');
  const [activeBranch, setActiveBranch] = useState<'heavy' | 'light_mvp' | 'hybrid'>('light_mvp');

  // Hard-Gate Redline Toggles
  const [missingInvoices, setMissingInvoices] = useState<boolean>(false);
  const [crossBorder, setCrossBorder] = useState<boolean>(false);
  const [minorPrivacyGap, setMinorPrivacyGap] = useState<boolean>(false);
  const [twoWeekFantasy, setTwoWeekFantasy] = useState<boolean>(false);

  // Plain-spoken De-Slop Live Tester
  const [rawJargonSample, setRawJargonSample] = useState<string>(
    '综上所述，建议以社群私域为抓手赋能商业生态闭环，颗粒度对齐是一把双刃剑。'
  );

  // Stock-Style Quant Factor State
  const [regime, setRegime] = useState<ScoringRegimeId>('powerlaw');
  const [pmfPain, setPmfPain] = useState<number>(86);
  const [oddsRatio, setOddsRatio] = useState<number>(8.5);
  const [cashSafety, setCashSafety] = useState<number>(74);
  const [moatScore, setMoatScore] = useState<number>(79);
  const [orgFit, setOrgFit] = useState<number>(76);
  const [maxDrawdownPct, setMaxDrawdownPct] = useState<number>(9);

  // Multiplayer Whiteboard Funnel -> Tax-Adjusted P&L State
  const [funnelNodes, setFunnelNodes] = useState<WhiteboardFunnelNode[]>([
    { id: 'f1', label: '短视频/社媒实测触达 → 体验营', conversionPct: 4.5, unitPrice: 99, unitVariableCost: 18 },
    { id: 'f2', label: '体验营 → 核心季度项目包', conversionPct: 22, unitPrice: 2980, unitVariableCost: 480 },
    { id: 'f3', label: '季度包 → 年度进阶赛事订阅', conversionPct: 35, unitPrice: 6800, unitVariableCost: 950 },
  ]);
  const [capex, setCapex] = useState<number>(95000);
  const [fixedOpex, setFixedOpex] = useState<number>(58000);
  const [taxPct, setTaxPct] = useState<number>(11);
  const [lagDays, setLagDays] = useState<number>(30);
  const availableMasterCash = edition === 'spark' ? 5000 : 800000;

  // Negotiation Sparring & RSI State
  const [sparringStep, setSparringStep] = useState<number>(2);
  const [rsiRating, setRsiRating] = useState<number>(5);

  const dict = ARKHE_LOCALES[edition][locale];

  const charter = useMemo(() => {
    const emptyPrompt = { executive: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' }, spark: { 'zh-CN': '', 'zh-TW': '', 'en-US': '' } };
    return evaluateProblemCharter(
      ideaTitle,
      [
        { id: 'g1', layer: 1, weight: 50, prompt: emptyPrompt, answer: q1Motivation },
        { id: 'g2', layer: 3, weight: 50, prompt: emptyPrompt, answer: q2TaxTech },
      ],
      maxLoss,
      dedicatedOwner
    );
  }, [ideaTitle, q1Motivation, q2TaxTech, maxLoss, dedicatedOwner]);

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
        regime
      ),
    [pmfPain, oddsRatio, cashSafety, moatScore, orgFit, maxDrawdownPct, anyHardVeto, regime]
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
      validateRsiCandidatePatch({
        antiSycophancyScore: 94,
        plainSpokenScore: 96,
        baselineAntiSycophancy: 91,
        baselinePlainSpoken: 93,
        historicalBrierImprovement: rsiRating >= 4 ? 0.092 : -0.02,
      }),
    [rsiRating]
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

  // Render SVG polyline helper for 12-month Post-Tax Cash Flow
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
      <svg viewBox="0 0 336 156" style={{ width: '100%', height: '156px', display: 'block' }}>
        <line x1="32" y1={redlineY} x2="322" y2={redlineY} stroke="#ef4444" strokeDasharray="4 4" strokeWidth="1.2" />
        <text x="36" y={Math.max(14, redlineY - 4)} fill="#ef4444" fontSize="10">
          20% 现金安全熔断红线
        </text>
        <path d={toPath(pnl.monthlyNetCashCurve.optimistic)} fill="none" stroke="#10b981" strokeWidth="1.8" />
        <path d={toPath(pnl.monthlyNetCashCurve.baseline)} fill="none" stroke="#3b82f6" strokeWidth="2.5" />
        <path d={toPath(pnl.monthlyNetCashCurve.pessimistic)} fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeDasharray="3 3" />
        <text x="32" y="149" fill="currentColor" opacity="0.65" fontSize="10">
          M1 (乐观/基准/悲观税后净现金流)
        </text>
        <text x="275" y="149" fill="currentColor" opacity="0.65" fontSize="10">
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
              Executive 成人版
            </button>
            <button type="button" className={`seg-btn ${edition === 'spark' ? 'active' : ''}`} onClick={() => setEdition('spark')}>
              <Sparkles size={13} /> Spark 少年版 (9–12)
            </button>
          </div>

          <div className="seg-group" role="group" aria-label="Locale Switcher">
            {(['zh-CN', 'zh-TW', 'en-US'] as LocaleCode[]).map((loc) => (
              <button key={loc} type="button" className={`seg-btn ${locale === loc ? 'active' : ''}`} onClick={() => setLocale(loc)}>
                <Globe size={12} /> {loc === 'zh-CN' ? '简' : loc === 'zh-TW' ? '繁' : 'EN'}
              </button>
            ))}
          </div>

          <button type="button" className="btn-accent" onClick={() => setShowCua((v) => !v)}>
            <Eye size={14} /> {dict.cuaHelperName}
          </button>
        </div>
      </header>

      <div className="jurisdiction-banner">
        <span>{dict.jurisdictionPackNote}</span>
        <span>
          盲审反讨好去老板标签 ID: <strong>{charter.anonymousMaskId}</strong> · 开源净室协议: <strong>100% MIT + Apache-2.0</strong>
        </span>
      </div>

      {viewMode === 'studio' && (
        <main className="studio-grid">
          {/* LEFT COLUMN: Stage 0 Heavyweight Grill Me + Thought Git Fork + Orca Quota Router */}
          <div className="col-stack">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <ShieldAlert size={15} /> {dict.sections.grillGate}
                </div>
                <span className={`tag ${charter.unlocked ? 'tag-ok' : 'tag-danger'}`}>
                  {charter.clarityScore}% {charter.unlocked ? '已放行' : '拦截中'}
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

              <label className="field-label">待审商业命题（自动剥离老板倾向匿名送审）</label>
              <input className="text-input" value={ideaTitle} onChange={(e) => setIdeaTitle(e.target.value)} />

              <label className="field-label">第 1 层拷问：不做会死在哪？真客户付定金了吗？</label>
              <textarea className="text-area" value={q1Motivation} onChange={(e) => setQ1Motivation(e.target.value)} />

              <label className="field-label">第 3 层拷问：进项专票/合规牌照/边际算力摸清了吗？</label>
              <textarea className="text-area" value={q2TaxTech} onChange={(e) => setQ2TaxTech(e.target.value)} />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label className="field-label">最大认输止损额</label>
                  <input
                    className="text-input"
                    type="number"
                    value={maxLoss}
                    onChange={(e) => setMaxLoss(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">脱产一号位（填“老板兼管”即拦截）</label>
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
                  <GitBranch size={15} /> 思考分支树 (Thought Git Fork) & 基因杂交
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <button
                  type="button"
                  className={`seg-btn ${activeBranch === 'heavy' ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between', border: '1px solid var(--border-line)' }}
                  onClick={() => applyThoughtBranch('heavy')}
                >
                  <span>main · 全自建重资产团队</span>
                  <span className="tag tag-danger">回撤 28% 熔断</span>
                </button>
                <button
                  type="button"
                  className={`seg-btn ${activeBranch === 'light_mvp' ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between', border: '1px solid var(--border-line)' }}
                  onClick={() => applyThoughtBranch('light_mvp')}
                >
                  <span>fork/mvp · 预售定金轻资产试水</span>
                  <span className="tag tag-ok">夏普 2.1+</span>
                </button>
                <button
                  type="button"
                  className={`seg-btn ${activeBranch === 'hybrid' ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between', border: '1px solid var(--border-line)' }}
                  onClick={() => applyThoughtBranch('hybrid')}
                >
                  <span>crossover · 赛事引流+工具订阅杂交种</span>
                  <span className="tag tag-purple">赔率 11.5×</span>
                </button>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Cpu size={15} /> Orca 异构 CLI 订阅额度按角绑模
                </div>
                <span className="tag tag-ok">Max 思考档</span>
              </div>
              {DEFAULT_ROLE_QUOTA_BINDINGS.map((b) => (
                <div key={b.seatId} className="mini-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 600 }}>{b.seatLabel[locale]}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      主: {b.primaryModel} · 备: {b.fallbackModel}
                    </div>
                  </div>
                  <span className="tag tag-accent">{b.effort.toUpperCase()}</span>
                </div>
              ))}
            </section>
          </div>

          {/* CENTER COLUMN: Chief-of-Staff Telemetry + 6+1 Hats + 5 Hard-Gate Seats + Consumer Swarm & Dimensional Strike */}
          <div className="col-stack">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Bot size={15} /> {dict.sections.chiefTelemetry}
                </div>
                <div className="seg-group">
                  <button type="button" className={`seg-btn ${pattern === 'directed_chain' ? 'active' : ''}`} onClick={() => setPattern('directed_chain')}>
                    科层指挥链
                  </button>
                  <button type="button" className={`seg-btn ${pattern === 'dual_arena_swarm' ? 'active' : ''}`} onClick={() => setPattern('dual_arena_swarm')}>
                    双场域自由涌现
                  </button>
                  <button type="button" className={`seg-btn ${pattern === 'red_blue_premortem' ? 'active' : ''}`} onClick={() => setPattern('red_blue_premortem')}>
                    红蓝事前验尸
                  </button>
                </div>
              </div>

              <div className="kpi-row">
                <div className="kpi-box">
                  <div className="kpi-label">推演链路与轮次</div>
                  <div className="kpi-num" style={{ fontSize: '14px' }}>
                    {pattern === 'directed_chain' ? 'CEO→HRD/采购→CPA→定案' : pattern === 'dual_arena_swarm' ? '4轮圆桌 + 11条走廊私聊' : '18个月后暴死倒推验尸'}
                  </div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">反讨好回音室拦截</div>
                  <div className="kpi-num" style={{ fontSize: '14px' }}>拦截 2 次 (&lt;60% 门禁)</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">社媒与核价联网取证</div>
                  <div className="kpi-num" style={{ fontSize: '14px' }}>31 条原帖与实测报价</div>
                </div>
              </div>

              <div className="mini-card">
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  少数派保留反对意见（禁止总管报喜不报忧）：
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  • <strong>毒舌一线主程 (走廊私聊)</strong>：“如果既要做硬件套件又要自己写多人白板，现有 2 个工程师必崩，首期必须直接复用开源组件，只做核心业务卡片。”
                  <br />• <strong>挑剔消费者黑粉代表 #047 (小红书抓取克隆)</strong>：“市面上打着 AI 旗号卖 3980 的夏令营太多了，除非孩子两天真能做出自己能玩的作品带走，否则我绝不掏钱。”
                </div>
              </div>

              <div className="mini-card" style={{ marginTop: '8px' }}>
                <label className="field-label">电车站 (tramstop-skill) 强制“说人话”黑话清洗网关实时实测：</label>
                <input className="text-input" value={rawJargonSample} onChange={(e) => setRawJargonSample(e.target.value)} />
                <div style={{ fontSize: '12px' }}>
                  <span className="tag tag-ok">已清洗 {deSlopDemo.rewriteCount} 处黑话</span>{' '}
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
                <div style={{ fontSize: '12px', fontWeight: 600 }}>{activeHatObj.label[locale]} 当前纪律：</div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{activeHatObj.focus[locale]}</div>
              </div>

              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                <button type="button" className={`seg-btn ${strikeMode === 'elevate' ? 'active' : ''}`} style={{ border: '1px solid var(--border-line)' }} onClick={() => setStrikeMode('elevate')}>
                  <Zap size={13} /> 四棱镜升维破局
                </button>
                <button type="button" className={`seg-btn ${strikeMode === 'crush_peers' ? 'active' : ''}`} style={{ border: '1px solid var(--border-line)' }} onClick={() => setStrikeMode('crush_peers')}>
                  我方高维 → 降维清场传统同行
                </button>
                <button type="button" className={`seg-btn ${strikeMode === 'giant_stress' ? 'active' : ''}`} style={{ border: '1px solid var(--border-line)' }} onClick={() => setStrikeMode('giant_stress')}>
                  假想巨头进场 → 降维暴击我方方案
                </button>
              </div>

              <div className="mini-card">
                {strikeMode === 'elevate' && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>交易结构升维提案：</strong>别自己先掏 30 万囤硬件租场地！先拿概念解说短片与合作校签“最低 25 人成班预收款协议”，用客户预付款覆盖 100% 启动 BOM，把重资产风险直接折叠为零。
                  </div>
                )}
                {strikeMode === 'crush_peers' && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>对外降维清场剧本：</strong>传统教培机构靠全职讲师备课，人力成本占 55%；我们用多智能体工作台把课程研发与作品脚手架成本压降 80%，直接把传统机构卖 1980 元的基础导学课做成 99 元引流标配，击穿对手获客底线。
                  </div>
                )}
                {strikeMode === 'giant_stress' && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>高维巨擘暴击预警：</strong>假设字节/大厂明天免费开放同类少儿 AI 创作网页工具，纯线上工具订阅壁垒会在 60 天内归零！<strong>唯一抗暴击护城河</strong>必须建立在“线下高密度真实同伴路演场 + 真人导师反代劳作品集认证 + 本地校企赛事生态位”。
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
                  {anyHardVeto ? '已触发专业一票否决！' : '五专席绿灯'}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px', fontSize: '12px' }}>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={missingInvoices} onChange={(e) => setMissingInvoices(e.target.checked)} /> 模拟缺少渠道进项专票
                </label>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={twoWeekFantasy} onChange={(e) => setTwoWeekFantasy(e.target.checked)} /> 模拟“两周全量上线”排期幻觉
                </label>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={minorPrivacyGap} onChange={(e) => setMinorPrivacyGap(e.target.checked)} /> 模拟未成年人隐私未脱敏
                </label>
                <label style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={crossBorder} onChange={(e) => setCrossBorder(e.target.checked)} /> 开启跨境贸易/出海合规审查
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
                      {g.vetoTriggered ? '一票否决 VETO' : 'PASS'}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', marginTop: '4px' }}>{g.plainVerdict}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                    翻转条件 (FLIP): {g.flipThreshold}
                  </div>
                </div>
              ))}
            </section>
          </div>

          {/* RIGHT COLUMN: Stock-Style Multi-Factor Quant Scorer & Post-Tax P&L Curve */}
          <div className="col-stack">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <TrendingUp size={15} /> {dict.sections.quantAndPnl}
                </div>
                <span className={`tag ${verdictTagClass}`}>{verdictLabel}</span>
              </div>

              <div className="seg-group" style={{ width: '100%', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap' }}>
                {([
                  ['cashcow', '现金牛稳健'],
                  ['powerlaw', '高赔率幂律'],
                  ['blitz', '闪电战窗口'],
                  ['efficiency', '内部提效'],
                ] as Array<[ScoringRegimeId, string]>).map(([id, name]) => (
                  <button
                    key={id}
                    type="button"
                    className={`seg-btn ${regime === id ? 'active' : ''}`}
                    onClick={() => setRegime(id)}
                  >
                    {name}
                  </button>
                ))}
              </div>

              <div className="kpi-row">
                <div className="kpi-box">
                  <div className="kpi-label">综合量化分</div>
                  <div className="kpi-num">{quantVerdict.compositeScore}</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">商业夏普比率</div>
                  <div className="kpi-num">{quantVerdict.strategicSharpe}</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-label">1/4 凯利仓位</div>
                  <div className="kpi-num">{quantVerdict.quarterKellyPositionPct}%</div>
                </div>
              </div>

              {quantVerdict.vetoReasons.map((vr, idx) => (
                <div key={idx} className="tag tag-danger" style={{ display: 'block', borderRadius: '8px', padding: '6px 9px', marginBottom: '8px' }}>
                  <AlertTriangle size={12} style={{ verticalAlign: 'middle' }} /> {vr}
                </div>
              ))}

              {/* Factor vs Benchmark Comparison Bars */}
              <div className="mini-card" style={{ marginBottom: '12px' }}>
                {['社媒真需求', '非对称赔率', '税后安全垫', '降维抗揍度', '组织顺滑度'].map((lbl, idx) => {
                  const val = quantVerdict.normalizedFactors[idx];
                  const bench = benchmarkScores[idx];
                  return (
                    <div key={lbl} style={{ marginBottom: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                        <span>{lbl}</span>
                        <span>
                          <strong>{val}</strong> / 基准 {bench}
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
                  <span>社媒真需求烈度 (BettaFish 实测)</span>
                  <strong>{pmfPain} 分</strong>
                </div>
                <input type="range" min={15} max={100} value={pmfPain} onChange={(e) => setPmfPain(Number(e.target.value))} />
              </div>

              <div className="slider-row">
                <div className="slider-top">
                  <span>非对称盈亏赔率倍数</span>
                  <strong>{oddsRatio.toFixed(1)}×</strong>
                </div>
                <input type="range" min={1} max={15} step={0.5} value={oddsRatio} onChange={(e) => setOddsRatio(Number(e.target.value))} />
              </div>

              <div className="slider-row">
                <div className="slider-top">
                  <span>税后现金回本安全垫 (&lt;35 熔断)</span>
                  <strong>{cashSafety} 分</strong>
                </div>
                <input type="range" min={15} max={100} value={cashSafety} onChange={(e) => setCashSafety(Number(e.target.value))} />
              </div>

              <div className="slider-row">
                <div className="slider-top">
                  <span>悲观最大资金回撤 (&gt;25% 一票否决)</span>
                  <strong>{maxDrawdownPct}%</strong>
                </div>
                <input type="range" min={2} max={40} value={maxDrawdownPct} onChange={(e) => setMaxDrawdownPct(Number(e.target.value))} />
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">
                  <Activity size={15} /> {dict.metaphors.runway}
                </div>
                <span className={`tag ${pnl.circuitBreakerTriggered ? 'tag-danger' : 'tag-ok'}`}>
                  {pnl.circuitBreakerTriggered ? '击穿现金红线！' : pnl.breakevenMonth ? `M${pnl.breakevenMonth} 回正` : '12个月内爬坡'}
                </span>
              </div>
              {renderCashSvg()}
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px', display: 'flex', justifyContent: 'space-between' }}>
                <span>{dict.metaphors.capex}: ¥{pnl.capexStartup.toLocaleString()}</span>
                <span>综合税率 {taxPct}% · 账期 {lagDays} 天</span>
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
                <span className="cursor-pill" style={{ borderColor: '#3b82f6' }}>● Ken (创始人 · 在线编辑)</span>
                <span className="cursor-pill" style={{ borderColor: '#10b981' }}>● Jennifer (联合决策人 · 在线)</span>
                <span className="cursor-pill" style={{ borderColor: '#a855f7' }}>◆ CEO · Opus 5.5 光标跟随</span>
                <span className="cursor-pill" style={{ borderColor: '#f59e0b' }}>◆ CPA 财税官 · 实时审账中</span>
              </div>
            </div>

            <div className="whiteboard-stage">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ fontSize: '13px' }}>
                  Excalidraw + Yjs “画图即算账”活算子交互白板（直接修改任一白板节点转化率/单价，右侧税后现金流同步重算！）
                </strong>
                <span className="tag tag-warn">
                  CPA 智能体便签：已自动扣除 {taxPct}% 税负与 {lagDays} 天回款账期延迟
                </span>
              </div>

              <div className="funnel-chain">
                {funnelNodes.map((node, idx) => (
                  <div key={node.id} className="panel" style={{ background: 'var(--bg-panel)' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px' }}>
                      节点 {idx + 1}: {node.label}
                    </div>
                    <label className="field-label">环节转化率 (%)</label>
                    <input
                      className="text-input"
                      type="number"
                      step="0.5"
                      value={node.conversionPct}
                      onChange={(e) => {
                        const next = [...funnelNodes];
                        next[idx] = { ...node, conversionPct: Number(e.target.value) };
                        setFunnelNodes(next);
                      }}
                    />
                    <label className="field-label">客单价 (¥)</label>
                    <input
                      className="text-input"
                      type="number"
                      value={node.unitPrice}
                      onChange={(e) => {
                        const next = [...funnelNodes];
                        next[idx] = { ...node, unitPrice: Number(e.target.value) };
                        setFunnelNodes(next);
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
                  <Video size={15} /> LiveKit 人机混合实时音视频会议室 & 真人匿名底牌共振
                </div>
                <span className="tag tag-ok">WebRTC 低延迟连线中</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginBottom: '12px' }}>
                <div className="mini-card">
                  <div style={{ fontSize: '12px', fontWeight: 700 }}>
                    <Mic size={13} /> 人类团队席位 (Ken & 合伙人)
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    共享屏幕白板中 · 已开启“匿名底牌盲投”（3 位真人合伙人心理止损线共识区间：10–15 万）
                  </div>
                </div>
                <div className="mini-card">
                  <div style={{ fontSize: '12px', fontWeight: 700 }}>
                    <Bot size={13} /> AI 语音参会席 (大内总管 + CPA + 少年导师)
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    支持随时语音点名插话算账 · {edition === 'spark' ? '已开启跨版本爸妈虚拟投委会路演连线桥！' : '替真人团队唱黑脸挑破预算泡沫'}
                  </div>
                </div>
              </div>
              {renderCashSvg()}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">双链纯净思考笔记 (BlockSuite / TipTap 协同同步)</div>
                <span className="tag tag-accent">零 AI 腔</span>
              </div>
              <div className="mini-card" style={{ fontSize: '12px', lineHeight: 1.65 }}>
                <p style={{ margin: '0 0 8px' }}>
                  <strong>[[2026-12 战略纪要]] 核心反转阈值：</strong>
                  只要首期体验营到正价包的转化率守住 <strong>18%</strong> 且走合作校预收款模式，账面最低现金点不会跌破安全垫。
                </p>
                <p style={{ margin: 0 }}>
                  <strong>[[7×24 条件挂单哨兵]]：</strong>
                  已挂单监控“上游多模态 API 推理单价再降 40%”与“同城竞品夏令营差评率异动”，触发即自动重算选股得分并弹窗唤醒。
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
                <span className={`tag ${verdictTagClass}`}>终局指令：{verdictLabel}</span>
              </div>

              <div className="mini-card" style={{ marginBottom: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700 }}>30 秒“组织传话筒失真”四级 KPI 变形预演已通过：</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  拦截原方案“按拉新进群人数发奖金”（一线会塞羊毛党假粉）→ 已修正为“按完课且产出真实原创作品的净推荐人数结算激励”。
                </div>
              </div>

              <table className="wbs-table">
                <thead>
                  <tr>
                    <th>执行轨道</th>
                    <th>具体推进动作与交付标准 (DoD)</th>
                    <th>硬停损撤退红线 (Kill-Gate)</th>
                  </tr>
                </thead>
                <tbody>
                  {wbsPlan.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className={`tag ${item.executorType === 'orca_local_agent' ? 'tag-purple' : 'tag-accent'}`}>
                          {item.executorType === 'orca_local_agent' ? 'Orca Agent 自动代工' : '真人一号位执行'}
                        </span>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>{item.assignee}</div>
                      </td>
                      <td>
                        <strong>{item.title}</strong>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>验收: {item.dodMetric}</div>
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
                    <Film size={15} /> 花叔 (huashu-art-motion) 9 语法概念解说短片工坊
                  </div>
                  <span className="tag tag-ok">反 PPT 动态门禁已通过</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
                  <div className="mini-card">
                    <strong>00:00–00:18 · Vox 剪报语法</strong>
                    <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>高亮红线标出小红书家长对传统代写培训班的真实吐槽证据</div>
                  </div>
                  <div className="mini-card">
                    <strong>00:18–00:42 · Whiteboard 手绘语法</strong>
                    <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>笔尖实时画出“苏格拉底防代劳引导 + 真作品验证”飞轮</div>
                  </div>
                  <div className="mini-card">
                    <strong>00:42–01:05 · Finance Charts 语法</strong>
                    <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>先出坐标轴再生长三态税后现金流曲线，聚光打亮回本拐点</div>
                  </div>
                  <div className="mini-card">
                    <strong>01:05–01:20 · Kinetic 大字重锤</strong>
                    <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>打出 48 小时最小证伪行动令与核心里程碑</div>
                  </div>
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div className="panel-title">1v1 高压谈判实战陪练舱（支持存档回档重谈）</div>
                  <button
                    type="button"
                    className="seg-btn active"
                    onClick={() => setSparringStep((s) => (s > 1 ? s - 1 : 3))}
                  >
                    ⏪ 回档至 3 句话前换话术重测 (Turn {sparringStep}/3)
                  </button>
                </div>
                <div className="mini-card" style={{ fontSize: '12px' }}>
                  <div>
                    <strong>挑剔合作方 / 投资人席：</strong>“你们这套系统和市面上普通大模型套壳到底有什么本质壁垒？”
                  </div>
                  <div style={{ color: 'var(--warn)', fontSize: '11px', marginTop: '4px' }}>
                    [潜台词弹幕 HUD · 心理防御值 {sparringStep * 22}%]：别讲技术名词！直接拿“客户预付定金转化率 + 税后单客净现金流”砸他！
                  </div>
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div className="panel-title">
                    <RefreshCw size={15} /> {dict.sections.rsiEvolution}
                  </div>
                  <span className={`tag ${rsiGate.approvedForMerge ? 'tag-ok' : 'tag-warn'}`}>
                    {rsiGate.approvedForMerge ? 'Git 沙盒回归通过' : '拦截退化补丁'}
                  </span>
                </div>
                <div style={{ fontSize: '12px', marginBottom: '8px' }}>
                  给本次推演精准度打分（直接驱动后台 `RSI Meta-Agent` 进化题库与权重）：
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={`seg-btn ${rsiRating === star ? 'active' : ''}`}
                      style={{ marginLeft: '4px', border: '1px solid var(--border-line)' }}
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
        <aside className="cua-drawer" aria-label="CUA Screen Assistant & Socratic Youth Mentor">
          <div className="panel-head">
            <div className="panel-title">
              <Eye size={15} /> {dict.cuaHelperName}
            </div>
            <button type="button" className="seg-btn" onClick={() => setShowCua(false)}>
              ✕
            </button>
          </div>
          <div className="tag tag-accent" style={{ marginBottom: '8px' }}>
            {dict.cuaActionBadge}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            实时视觉焦点窗口：{cuaGuide.activeWindowTitle}
          </div>
          <div className="spotlight-demo">{cuaGuide.coachPrompt}</div>
          <div style={{ fontSize: '12px', fontWeight: 600 }}>{cuaGuide.suggestedNextStep}</div>
        </aside>
      )}
    </div>
  );
}
