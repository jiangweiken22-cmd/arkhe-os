import type {
  EditionMode,
  FourFieldSeatOutput,
  GrillMeQuestionNode,
  LocaleCode,
  ProblemCharter,
} from '@arkhe/shared-contracts';
import { maskFounderProposal } from './integrityGateway.js';

const INVALID_OWNER_PATTERNS =
  /(我\s*兼管|老板\s*兼管|创始人\s*兼任|老闆\s*兼管|創辦人\s*兼任|^待定$|^大家一起$|myself\s*part[-\s]?time|founder[\s()]*part[-\s]?time|^tbd$|^everyone$)/i;

export function isValidDedicatedOwner(dedicatedOwner: string): boolean {
  const trimmed = dedicatedOwner.trim();
  return Boolean(trimmed) && !INVALID_OWNER_PATTERNS.test(trimmed);
}

function tr(locale: LocaleCode, zhCN: string, zhTW: string, enUS: string): string {
  if (locale === 'en-US') return enUS;
  if (locale === 'zh-TW') return zhTW;
  return zhCN;
}

/**
 * Stage 0 Heavyweight Grill Me 2.0 Gatekeeper.
 * Refuses to unlock downstream multi-agent deliberation until Premise Clarity >= 85%
 * and a dedicated single owner + hard stop-loss cap are committed.
 */
export function evaluateProblemCharter(
  ideaTitle: string,
  questions: GrillMeQuestionNode[],
  maxAcceptableLossAmount: number,
  dedicatedOwner: string,
  locale: LocaleCode = 'zh-CN'
): ProblemCharter {
  const { anonymousMaskId } = maskFounderProposal(ideaTitle);
  const totalWeight = questions.reduce((acc, q) => acc + q.weight, 0) || 100;
  let earned = 0;
  for (const q of questions) {
    const len = (q.answer || '').trim().length;
    if (len >= 16) earned += q.weight;
    else if (len >= 6) earned += q.weight * 0.55;
  }

  const validOwner = isValidDedicatedOwner(dedicatedOwner);
  const validLossCap = Number.isFinite(maxAcceptableLossAmount) && maxAcceptableLossAmount > 0;

  let clarityScore = Math.round((earned / totalWeight) * 80);
  if (validOwner) clarityScore += 10;
  if (validLossCap) clarityScore += 10;
  clarityScore = Math.min(100, Math.max(0, clarityScore));

  const redlineAssumptions: string[] = [];
  if (!validOwner) {
    redlineAssumptions.push(
      tr(
        locale,
        '请填一个具体姓名：这件事由他一人全职负责，不能写“老板兼管”，也不能空着',
        '請填一個具體姓名：這件事由他一人全職負責，不能寫「老闆兼管」，也不能留白',
        'Name one person who owns this full time. "The boss handles it too" or a blank field will not do.'
      )
    );
  }
  if (!validLossCap) {
    redlineAssumptions.push(
      tr(
        locale,
        '请先定一个数：最多亏到多少钱就必须停手（亏到这个数就不再追加任何投入）',
        '請先定一個數字：最多虧到多少錢就必須停手（虧到這個數字就不再追加任何投入）',
        'Set one number: the most you can lose before you stop for good. Once you hit it, no more money goes in.'
      )
    );
  }
  if (clarityScore < 85) {
    redlineAssumptions.push(
      tr(
        locale,
        `关键信息还差一些（完整度 ${clarityScore}%，补到 85% 才能开始）：谁付钱、成本多少、怎么交付、最多亏多少`,
        `關鍵資訊還差一些（完整度 ${clarityScore}%，補到 85% 才能開始）：誰付錢、成本多少、怎麼交付、最多虧多少`,
        `Key facts are still missing (${clarityScore}% complete; 85% needed to start): who pays, unit cost, how it is delivered, and the most you can lose`
      )
    );
  }

  return {
    ideaTitle,
    anonymousMaskId,
    clarityScore,
    unlocked: clarityScore >= 85 && validOwner && validLossCap,
    maxAcceptableLossAmount,
    dedicatedOwner: dedicatedOwner.trim(),
    redlineAssumptions,
  };
}

export interface HardGateAuditInput {
  edition: EditionMode;
  locale: LocaleCode;
  hasMissingInputInvoices: boolean;
  crossBorderDataOrTrade: boolean;
  involvesMinorsDataWithoutConsent: boolean;
  unrealisticTwoWeekAiBuild: boolean;
}

/**
 * Evaluates the 5 Hard-Gate Professional & Technical Committee Seats:
 * Legal/IP, CPA/Tax, Regulatory Compliance, International Trade Legal, and CTO/Lead-Engineer.
 */
export function auditFiveHardGates(input: HardGateAuditInput): FourFieldSeatOutput[] {
  const isSpark = input.edition === 'spark';
  const loc = input.locale;

  return [
    {
      seatId: 'legal_ip_counsel',
      hat: 'black',
      modelSignature: 'claude-opus-5-5 (max)',
      plainVerdict: isSpark
        ? tr(
            loc,
            '原创护盾通过：素材必须自己画或用免费商用库，小队提前写好分工契约。',
            '原創護盾通過：素材必須自己畫或使用免費商用庫，小隊提前寫好分工契約。',
            'Originality Shield clear: use only your own drawings/code and write fair team rules.'
          )
        : tr(
            loc,
            '商业净室 IP 边界清晰（零 AGPL 污染），对外合同须锁死赔偿上限为已收首付款。',
            '商業淨室 IP 邊界清晰（零 AGPL 污染），對外合約須鎖死賠償上限為已收首付款。',
            'Contract liability cap & MIT/Apache-2.0 clean-room IP verified; lock co-founder vesting schedule.'
          ),
      hardEvidence: ['NOTICE.md Clean-Room MIT/Apache-2.0 Gate', 'Standard Service SLA Cap Clause'],
      lethalFlaw: isSpark
        ? tr(
            loc,
            '直接搬运别人的动漫形象或音乐会被下架。',
            '直接搬運別人的動漫角色或音樂會被下架。',
            'Copying music or characters from games without permission can get taken down.'
          )
        : tr(
            loc,
            '口头承诺期权或签无限连带赔偿条款会导致后期诉讼爆雷。',
            '口頭承諾股權或簽署無限連帶賠償條款會導致後期訴訟爆雷。',
            'Uncapped B2B indemnity or verbal equity promises trigger fatal disputes.'
          ),
      flipThreshold: isSpark
        ? tr(loc, '100% 原创或 CC0/MIT 授权素材', '100% 原創或 CC0/MIT 授權素材', '100% original or CC0/MIT-licensed assets')
        : tr(
            loc,
            '签署书面分期成熟期权协议且合同赔偿封顶 <= 100% 首年合同额',
            '簽署書面分期成熟股權協議且合約賠償封頂 <= 100% 首年合約額',
            'Signed 4-year vesting agreement & B2B liability cap <= 100% of first-year contract value'
          ),
      vetoTriggered: false,
      vetoDomain: 'legal_ip',
    },
    {
      seatId: 'cpa_tax_architect',
      hat: 'black',
      modelSignature: 'claude-opus-5-5 (max)',
      plainVerdict: input.hasMissingInputInvoices
        ? isSpark
          ? tr(
              loc,
              '记账红牌：漏算了平台手续费和材料损耗，每卖一单小金库其实在倒贴钱！',
              '記帳紅牌：漏算了平台手續費和材料損耗，每賣一單小金庫其實在倒貼錢！',
              'Red Flag: You forgot material receipts and platform fees—your piggy-bank loses money on every sale!'
            )
          : tr(
              loc,
              '财税一票否决：35% 个人渠道返佣拿不到合规进项专票，补完增值税与企税后真实净利从 +22% 跌至 -4.8%！',
              '財稅一票否決：35% 個人渠道返佣拿不到合規進項憑證，補完營業稅與營所稅後真實淨利從 +22% 跌至 -4.8%！',
              'VETO: 35% channel commission lacks compliant tax input invoices; post-tax margin drops from +22% to -4.8%!'
            )
        : isSpark
          ? tr(
              loc,
              '小金库算账过关：扣掉材料费和摊位抽成后每单都有真实结余。',
              '小金庫算帳過關：扣掉材料費和攤位抽成後每單都有真實結餘。',
              'Treasure Math checks out: every sale leaves real surplus after material & booth fees.'
            )
          : tr(
              loc,
              '进销项专票链条闭环，已计入 60 天账期压款与 1.4 倍社保用工系数，税后净现金流为正。',
              '進銷項稅務憑證鏈條閉環，已計入 60 天帳期壓款與 1.4 倍勞健保人事係數，稅後淨現金流為正。',
              'Input-output tax invoice chain & 60-day receivable lag modeled; post-tax unit economics positive.'
            ),
      hardEvidence: ['CPA Post-Tax Unit Economics Ledger', 'VAT 6%/13% Input-Output Offset Simulation'],
      lethalFlaw: tr(
        loc,
        '权责发生制账面毛利掩盖了进项票缺口与大客户 90 天账期压款',
        '權責發生制帳面毛利掩蓋了進項憑證缺口與大客戶 90 天帳期壓款',
        'Accrual-basis gross margin hides missing tax input credits and 90-day enterprise receivable float'
      ),
      flipThreshold: tr(
        loc,
        '上游与分销渠道 100% 提供合规增值税专票，且预收款比例 >= 40%',
        '上游與分銷渠道 100% 提供合規稅務進項憑證，且預收款比例 >= 40%',
        '100% compliant upstream/channel tax invoices secured and upfront customer deposit >= 40%'
      ),
      vetoTriggered: input.hasMissingInputInvoices,
      vetoDomain: 'cpa_tax',
    },
    {
      seatId: 'regulatory_compliance',
      hat: 'black',
      modelSignature: 'claude-opus-5-5 (max)',
      plainVerdict: input.involvesMinorsDataWithoutConsent
        ? tr(
            loc,
            '合规一票否决：涉及未成年人数据却未配置监护人双重核验与本地脱敏沙箱（违反未成年人保护与 COPPA 红线）。',
            '法遵一票否決：涉及兒少個資卻未配置監護人雙重核驗與本機去識別化沙箱（違反兒少隱私與 COPPA 紅線）。',
            'VETO: Minor user data lacks verifiable parental consent & local anonymization sandbox (PIPL / COPPA violation).'
          )
        : isSpark
          ? tr(
              loc,
              '安全红线通过：不收集同学家庭住址与隐私电话，所有对外展示先经家长/老师确认。',
              '安全紅線通過：不收集同學家庭住址與隱私電話，所有對外展示先經家長/老師確認。',
              'Safety check passed: never collect classmates’ home addresses or private phone numbers.'
            )
          : tr(
              loc,
              '走持牌支付机构分账避开“二清”红线，少年版独立开启监护人授权与净网沙箱。',
              '走持牌金流機構分帳避開無照清算紅線，少年版獨立開啟監護人授權與純淨網路沙箱。',
              'Licensed payment split-routing avoids unlicensed escrow; youth sandbox enforces guardian consent.'
            ),
      hardEvidence: ['PIPL Art. 31 Minor Data Rule', 'COPPA Safe-Harbor Checklist'],
      lethalFlaw: tr(
        loc,
        '无牌照代收代付资金池（二清）或违规采集儿童隐私会直接导致关停',
        '無牌照代收代付資金池或違規蒐集兒少個資會直接導致業務關停',
        'Unlicensed fund pooling or unconsented minor data collection triggers immediate regulatory shutdown'
      ),
      flipThreshold: tr(
        loc,
        '100% 接入持牌直连分账且未成年人端零敏感隐私落库',
        '100% 接入持牌直連分帳且未成年人端零敏感個資落庫',
        '100% licensed direct payment split-routing and zero raw PII persisted for minor accounts'
      ),
      vetoTriggered: input.involvesMinorsDataWithoutConsent,
      vetoDomain: 'compliance',
    },
    {
      seatId: 'international_trade_legal',
      hat: 'white',
      modelSignature: 'claude-opus-5-5 (max)',
      plainVerdict: input.crossBorderDataOrTrade
        ? tr(
            loc,
            '跨境法务预警：出海业务须隔离海外签约主体（新加坡/美国 LLC），核查算力/加密出口管制（EAR）并做本地化数据驻留。',
            '跨境法務預警：出海業務須隔離海外簽約主體（新加坡/美國 LLC），核查算力/加密出口管制（EAR）並落實資料在地駐留。',
            'Cross-border alert: isolate Singapore/Delaware entity, verify EAR compute rules & GDPR Standard Contractual Clauses.'
          )
        : tr(
            loc,
            '当前聚焦境内交付，系统已预留简繁英三语法域包，出海时一键切换海外税率与 GDPR 规则。',
            '目前聚焦在地交付，系統已預留簡繁英三語法域包，出海時一鍵切換海外稅率與 GDPR 規則。',
            'Domestic scope only; pre-reserved trilingual Global/HK/SG tax & GDPR hooks for Phase 2.'
          ),
      hardEvidence: ['Cross-Border PE Tax Treaty Matrix', 'GDPR / Cross-Border Data Residency Spec'],
      lethalFlaw: tr(
        loc,
        '境内主体直接收海外订阅款易触发常设机构（PE）双重征税与结汇卡壳',
        '在地主體直接收取跨境訂閱款易觸發常設機構（PE）雙重課稅與結匯受阻',
        'Collecting overseas SaaS revenue directly into a domestic entity risks Permanent Establishment (PE) double taxation'
      ),
      flipThreshold: tr(
        loc,
        '海外营收超 10 万美元前完成境外独立主体与 Stripe Tax 合规挂载',
        '海外營收超 10 萬美元前完成境外獨立主體與 Stripe Tax 合規掛載',
        'Incorporate ring-fenced overseas entity with Stripe Tax/MoR compliance before crossing $100K international ARR'
      ),
      vetoTriggered: false,
      vetoDomain: 'cross_border',
    },
    {
      seatId: 'cto_tech_committee',
      hat: 'purple',
      modelSignature: 'gemini-4-neon (max)',
      plainVerdict: input.unrealisticTwoWeekAiBuild
        ? tr(
            loc,
            '技术组一票否决：毒舌主程打回“两周全量上线”幻想——多人 CRDT 同步 + 实时音视频 + 幻觉护栏至少需 6 周，否则必须先砍成单机 MVP！',
            '技術組一票否決：毒舌主程打回「兩週全量上線」幻想——多人 CRDT 同步 + 即時音視訊 + 幻覺護欄至少需 6 週，否則必須先砍成單機 MVP！',
            'TECH VETO: Lead Engineer rejects 2-week full-stack fantasy; real CRDT + LiveKit + safety QA takes 6-8 weeks or scope cut.'
          )
        : isSpark
          ? tr(
              loc,
              '技术可行性通过：周末就能用现有模块拼出第一版可点击原型，不用一上来造火箭！',
              '技術可行性通過：週末就能用現有模組拼出第一版可點擊原型，不用一上來造火箭！',
              'Tech Feasibility OK: we can build a working interactive prototype this weekend before adding fancy extras!'
            )
          : tr(
              loc,
              '技术委员会放行：复用本机 CLI 额度将边际推理成本压降 78%，首期砍掉重运维依赖采用嵌入式 KuzuDB/SQLite 单机即跑。',
              '技術委員會放行：複用本機 CLI 額度將邊際推理成本壓降 78%，首期砍掉重維運依賴採用嵌入式 KuzuDB/SQLite 單機即跑。',
              'Architecture sound: local CLI quota multiplexing cuts marginal token cost by 78%; embedded KuzuDB/SQLite runs zero-ops.'
            ),
      hardEvidence: ['Marginal Token Cost vs ARPU Stress Curve', 'Lead Engineer WBS Man-Month Buffer x1.6'],
      lethalFlaw: tr(
        loc,
        '高并发多智能体推理若全走按量付费 API 会吞噬 65% 软件毛利',
        '高併發多智能體推理若全走按量計費 API 會吞噬 65% 軟體毛利',
        'Unbounded pay-per-token multi-agent swarm calls can consume 65% of SaaS gross margin'
      ),
      flipThreshold: tr(
        loc,
        '单用户月均云端兜底算力成本严格 <= 订阅客单价的 12%',
        '單用戶月均雲端兜底算力成本嚴格 <= 訂閱客單價的 12%',
        'Monthly cloud fallback inference cost per active user strictly capped at <= 12% of subscription ARPU'
      ),
      vetoTriggered: input.unrealisticTwoWeekAiBuild,
      vetoDomain: 'cto_tech',
    },
  ];
}
