/**
 * M3.3/M3.5 合伙人分身三源提炼 + 房主先勾 6 题立场再发 3 分钟手机问卷 + 1v1 可倒带谈判练手（完整中英双语）。
 */
import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import type {
  NegotiationDifficulty,
  NegotiationRehearsal,
  NegotiationStance,
  PartnerMobileSurveyAnswer,
  PartnerMobileSurveyLink,
  PartnerMobileSurveyQuestion,
  PartnerMobileSurveyView,
  PersonaCard,
  TeamDivergenceCard,
} from '@arkhe/shared-contracts';
import {
  createPartnerSurveyLink,
  distillPartnerTwin,
  getMobileSurvey,
  getPartnerQuestionnaires,
  importPartnerChatLog,
  listNegotiations,
  listPartnerPersonas,
  rewindNegotiation,
  sendNegotiationTurn,
  startNegotiationRehearsal,
  submitMobileSurvey,
  summarizeNegotiation,
  type StoredPartnerPersona,
} from './collabApi';
import { useAppPrefs } from './i18n';

export interface PartnerDistillPanelProps {
  sessionId?: string | null;
  initialTab?: 'chat' | 'survey' | 'rehearse';
  initialTabTick?: number;
  onInviteTwinToSession?(payload: { name: string; slug: string; personaId: string; card: PersonaCard }): void;
  onExcerptSummary?(label: string, text: string): void;
}

type DistillTab = 'chat' | 'survey' | 'rehearse';

const FALLBACK_SURVEY_QUESTIONS_ZH: PartnerMobileSurveyQuestion[] = [
  { id: 'ms-1', dimension: '现金与扩张', scenario: '账上多出 30 万闲钱，你更倾向怎么用？', optionA: '留足 6 个月安全备用金再慢慢扩', optionB: '立刻拿去抢市场窗口，速度第一', teamBaselineChoice: 0 },
  { id: 'ms-2', dimension: '客户与账期', scenario: '大客户给双倍订单但要求 90 天账期，接不接？', optionA: '必须先收 30% 定金否则不接', optionB: '先接单占坑，现金压力边干边扛', teamBaselineChoice: 0 },
  { id: 'ms-3', dimension: '产品打磨', scenario: '新产品还不够完美，先上线卖还是继续打磨？', optionA: '先拿最小版本找真买家付钱验证', optionB: '打磨到体验挑不出毛病再亮相', teamBaselineChoice: 0 },
  { id: 'ms-4', dimension: '团队分工', scenario: '核心意见谈不拢时，怎么拍板？', optionA: '谁负责那一块就由谁最终拍板', optionB: '必须所有人聊到达成一致再动', teamBaselineChoice: 0 },
  { id: 'ms-5', dimension: '止损节奏', scenario: '试水 3 个月没达标，你通常会怎么处理？', optionA: '按说好的红线果断止损收口', optionB: '再加一点时间和预算搏一把', teamBaselineChoice: 0 },
  { id: 'ms-6', dimension: '定价策略', scenario: '对手突然降价 25% 抢客，你怎么应对？', optionA: '守住毛利，加服务不打价格战', optionB: '立刻跟进降价，先保住老客户', teamBaselineChoice: 0 },
];

const FALLBACK_SURVEY_QUESTIONS_EN: PartnerMobileSurveyQuestion[] = [
  { id: 'ms-1', dimension: 'Cash vs Speed', scenario: 'You have extra cash in the bank — what comes first?', optionA: 'Keep a 6-month safety cushion and grow steadily', optionB: 'Spend now to capture the market window fast', teamBaselineChoice: 0 },
  { id: 'ms-2', dimension: 'Big Deal Terms', scenario: 'A big buyer offers double volume but wants 90-day payment terms.', optionA: 'Require a 30% deposit up front or walk away', optionB: 'Take the deal to win the logo and manage cash later', teamBaselineChoice: 0 },
  { id: 'ms-3', dimension: 'Launch Timing', scenario: 'Version one feels rough — ship now or polish longer?', optionA: 'Put a minimal version in front of paying buyers now', optionB: 'Polish the craft until there are no obvious rough edges', teamBaselineChoice: 0 },
  { id: 'ms-4', dimension: 'Disagreements', scenario: 'When co-founders disagree strongly, how should you decide?', optionA: 'The owner of that area makes the final call', optionB: 'Keep talking until everyone is fully on board', teamBaselineChoice: 0 },
  { id: 'ms-5', dimension: 'Stop-Loss', scenario: 'A 90-day pilot misses its target. What is your instinct?', optionA: 'Stick to the pre-agreed stop-loss and shut it down', optionB: 'Give it one more push with a bit more budget', teamBaselineChoice: 0 },
  { id: 'ms-6', dimension: 'Price War', scenario: 'A rival cuts prices by 25%. How do you respond?', optionA: 'Hold your margin and add better service instead', optionB: 'Match the discount fast so buyers do not leave', teamBaselineChoice: 0 },
];

export function PartnerDistillPanel({
  sessionId = null,
  initialTab = 'chat',
  initialTabTick = 0,
  onInviteTwinToSession,
  onExcerptSummary,
}: PartnerDistillPanelProps) {
  const { isEn, t } = useAppPrefs();
  const [tab, setTab] = useState<DistillTab>(initialTab);
  const [personas, setPersonas] = useState<StoredPartnerPersona[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 源 ①：聊天记录导入
  const [partnerName, setPartnerName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [targetSpeaker, setTargetSpeaker] = useState('');
  const [chatText, setChatText] = useState('');
  const [detectedSpeakers, setDetectedSpeakers] = useState<Array<{ name: string; count: number }>>([]);

  // 源 ②：先勾你的 6 题立场 → 生成 3 分钟手机二选一问卷链接
  const [surveyQuestions, setSurveyQuestions] = useState<PartnerMobileSurveyQuestion[]>(
    () => (isEn ? FALLBACK_SURVEY_QUESTIONS_EN : FALLBACK_SURVEY_QUESTIONS_ZH),
  );
  const [hostChoices, setHostChoices] = useState<Record<string, 0 | 1>>({});
  const [surveyLink, setSurveyLink] = useState<(PartnerMobileSurveyLink & { qrSvg: string }) | null>(null);
  const [surveyCopied, setSurveyCopied] = useState(false);

  // 源 ③：1v1 谈判练手（可倒带重来）
  const [rehearsals, setRehearsals] = useState<NegotiationRehearsal[]>([]);
  const [activeReh, setActiveReh] = useState<NegotiationRehearsal | null>(null);
  const [topic, setTopic] = useState('');
  const [myGoal, setMyGoal] = useState('');
  const [myBottomLine, setMyBottomLine] = useState('');
  const [openingOffer, setOpeningOffer] = useState('');
  const [difficulty, setDifficulty] = useState<NegotiationDifficulty>('realistic');
  const [turnMsg, setTurnMsg] = useState('');
  const [turnConcession, setTurnConcession] = useState('');
  const [turnEvidence, setTurnEvidence] = useState('');

  useEffect(() => {
    if (initialTabTick > 0) setTab(initialTab);
  }, [initialTab, initialTabTick]);

  const negStanceLabels: Record<NegotiationStance, string> = {
    firm: t('态度很硬', 'Holding firm'),
    probing: t('正在试探', 'Testing you'),
    conditional: t('愿意换条件', 'Open to trade'),
    agree: t('基本谈拢', 'Close to deal'),
    walkaway: t('快掀桌了', 'Near walkaway'),
  };

  const selectedPersona = personas.find((p) => p.id === selectedId) ?? personas[0] ?? null;

  const refreshPersonas = useCallback(async (preferredId?: string) => {
    try {
      const list = await listPartnerPersonas();
      setPersonas(list);
      if (preferredId) setSelectedId(preferredId);
      else if (!selectedId && list[0]) setSelectedId(list[0].id);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [selectedId]);

  useEffect(() => {
    void refreshPersonas();
    void getPartnerQuestionnaires()
      .then((res) => {
        if (res.mobileSurveyQuestions?.length) {
          setSurveyQuestions(res.mobileSurveyQuestions);
        }
      })
      .catch(() => {
        setSurveyQuestions(isEn ? FALLBACK_SURVEY_QUESTIONS_EN : FALLBACK_SURVEY_QUESTIONS_ZH);
      });
  }, [refreshPersonas, isEn]);

  useEffect(() => {
    if (!selectedPersona) return;
    void listNegotiations({ personaId: selectedPersona.id })
      .then((list) => {
        setRehearsals(list);
        setActiveReh((prev) => (prev && prev.personaId === selectedPersona.id ? list.find((x) => x.id === prev.id) ?? list[0] ?? null : list[0] ?? null));
      })
      .catch(() => {});
  }, [selectedPersona?.id]);

  const handleChatFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      setChatText(txt.slice(0, 48_000));
    } catch {
      setError(t('读取聊天记录文件失败，请确认是文本导出文件', 'Could not read the chat file — please pick a text export'));
    }
  };

  const handleDistillOrImportChat = async (mode: 'create' | 'append') => {
    if (!chatText.trim()) {
      setError(t('请先粘贴或导入聊天记录', 'Please paste or import a chat log first'));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'append' && selectedPersona) {
        const res = await importPartnerChatLog(selectedPersona.id, {
          chatTranscript: chatText.trim(),
          ...(targetSpeaker.trim() ? { targetSpeaker: targetSpeaker.trim() } : {}),
        });
        setDetectedSpeakers(res.extractedSpeakers);
        await refreshPersonas(res.persona.id);
        const pct = res.persona.negotiationProfile?.estimatedFidelityPct ?? res.persona.fidelityPct ?? 72;
        setNotice(
          isEn
            ? `Merged chat log into "${res.persona.name}" (estimated match: ${pct}%)`
            : `已把聊天记录融合进「${res.persona.name}」分身，当前像本人估算 ${pct}%`,
        );
      } else {
        const name = partnerName.trim() || targetSpeaker.trim() || t('合伙人分身', 'Partner Twin');
        const res = await distillPartnerTwin({
          name,
          ...(roleTitle.trim() ? { roleTitle: roleTitle.trim() } : {}),
          chatTranscript: chatText.trim(),
          ...(targetSpeaker.trim() ? { targetSpeaker: targetSpeaker.trim() } : {}),
          consentConfirmed: true,
        });
        setDetectedSpeakers(res.extractedSpeakers ?? []);
        await refreshPersonas(res.id);
        setPartnerName('');
        setNotice(
          isEn
            ? `Created "${res.name}" twin from chat log. Send the 3-min quiz or start a 1-on-1 practice next.`
            : `已从聊天记录提炼出「${res.name}」分身，可以继续发 3 分钟手机问卷或直接做谈判练手`,
        );
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const answeredHostCount = surveyQuestions.filter((q) => hostChoices[q.id] === 0 || hostChoices[q.id] === 1).length;
  const hostReadyForSurvey = surveyQuestions.length > 0 && answeredHostCount === surveyQuestions.length;

  const handleCreateSurveyLink = async () => {
    if (!selectedPersona) return;
    if (!hostReadyForSurvey) {
      setError(
        isEn
          ? `Pick your own stance on all ${surveyQuestions.length} quick questions first (${answeredHostCount}/${surveyQuestions.length} done)`
          : `请先花 60 秒勾完你的 ${surveyQuestions.length} 道立场题（已勾 ${answeredHostCount}/${surveyQuestions.length}），才能生成“你 vs 合伙人”分歧对照卡`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    setSurveyCopied(false);
    try {
      const link = await createPartnerSurveyLink(selectedPersona.id, {
        hostChoices,
        teamChoices: hostChoices,
        expiresInHours: 24,
      });
      setSurveyLink(link);
      setNotice(
        isEn
          ? '3-minute mobile quiz link ready! Once they submit, you will get a real "You vs Partner" comparison card.'
          : '已带上你的 6 题立场生成手机问卷链接！对方填完后会自动出真正的“你 vs 合伙人”团队分歧对照卡',
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleStartRehearsal = async () => {
    if (!selectedPersona || !topic.trim() || !myGoal.trim() || !myBottomLine.trim()) {
      setError(t('请填清楚这次要谈什么、你想拿到什么结果，以及你绝不能退的底线', 'Fill in the topic, your goal, and your walk-away bottom line'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await startNegotiationRehearsal({
        personaId: selectedPersona.id,
        ...(sessionId ? { sessionId } : {}),
        topic: topic.trim(),
        myGoal: myGoal.trim(),
        myBottomLine: myBottomLine.trim(),
        ...(openingOffer.trim() ? { openingOffer: openingOffer.trim() } : {}),
        difficulty,
      });
      setActiveReh(res.rehearsal);
      setRehearsals((prev) => [res.rehearsal, ...prev.filter((r) => r.id !== res.rehearsal.id)]);
      await refreshPersonas(selectedPersona.id);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSendTurn = async () => {
    if (!activeReh || !turnMsg.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await sendNegotiationTurn(activeReh.id, {
        message: turnMsg.trim(),
        ...(turnConcession.trim() ? { concession: turnConcession.trim() } : {}),
        ...(turnEvidence.trim() ? { evidence: turnEvidence.trim() } : {}),
      });
      setActiveReh(res.rehearsal);
      setTurnMsg('');
      setTurnConcession('');
      setTurnEvidence('');
      await refreshPersonas(activeReh.personaId);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRewind = async (toRound: number) => {
    if (!activeReh || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await rewindNegotiation(activeReh.id, toRound);
      setActiveReh(res.rehearsal);
      setNotice(
        isEn
          ? `Rewound to round ${toRound} — try a different way to say it`
          : `已倒带回第 ${toRound} 轮，现在可以换一种话术重新谈`,
      );
      await refreshPersonas(activeReh.personaId);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSummarize = async () => {
    if (!activeReh || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await summarizeNegotiation(activeReh.id);
      setActiveReh(res.rehearsal);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const profile = selectedPersona?.negotiationProfile;
  const sources = profile?.sources;
  const verifiedFidelityPct = profile?.verifiedFidelityPct ?? (selectedPersona?.verified ? selectedPersona.fidelityPct : null) ?? null;
  const materialCoveragePct = profile?.materialCoveragePct ?? profile?.estimatedFidelityPct ?? selectedPersona?.fidelityPct;
  const divergenceCard = profile?.teamDivergenceCard ?? sources?.mobileSurvey.divergenceCard ?? null;

  return (
    <section className="m33-panel m33-partner-panel" aria-label={t('合伙人分身与谈判练手', 'Partner Twin & Practice')}>
      <header className="m33-panel-head">
        <div>
          <h3 className="m33-panel-title">{t('合伙人分身与谈判练手', 'Partner Twin & Practice')}</h3>
          <p className="m33-panel-sub">
            {t(
              '把聊天记录、3 分钟手机问卷和 1v1 谈判练手汇到同一个分身上，越练越像本人',
              'Combine chat logs, a 3-min quiz, and 1-on-1 practice on one twin — it gets closer to the real person over time',
            )}
          </p>
        </div>
        {selectedPersona && onInviteTwinToSession && (
          <button
            type="button"
            className="btn primary rp-btn-sm"
            onClick={() =>
              onInviteTwinToSession({
                name: isEn ? `${selectedPersona.name} (Twin)` : `${selectedPersona.name}分身`,
                slug: `twin-${selectedPersona.slug}`,
                personaId: selectedPersona.id,
                card: selectedPersona.card,
              })
            }
          >
            {t('拉进当前讨论', 'Add to this discussion')}
          </button>
        )}
      </header>

      {error && <div className="rp-error">{error}</div>}
      {notice && <div className="rp-notice">{notice}</div>}

      {personas.length > 0 && (
        <div className="m33-card">
          <div className="m33-row between">
            <label className="m33-inline-label">
              <span>{t('当前分身', 'Active twin')}</span>
              <select
                className="rp-input"
                aria-label={t('选择合伙人分身', 'Select partner twin')}
                value={selectedPersona?.id ?? ''}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.negotiationProfile?.roleTitle ? ` (${p.negotiationProfile.roleTitle})` : ''}
                  </option>
                ))}
              </select>
            </label>
            {verifiedFidelityPct !== null ? (
              <span className="m33-pill is-live num">
                {isEn ? `Verified match ${verifiedFidelityPct}%` : `实测一致率 ${verifiedFidelityPct}%`}
              </span>
            ) : materialCoveragePct !== undefined ? (
              <span className="m33-pill num">
                {isEn ? `Material coverage ${materialCoveragePct}%` : `素材完整度 ${materialCoveragePct}%`}
              </span>
            ) : null}
          </div>
          {selectedPersona && (
            <div className="m33-source-pills">
              <span className={`m33-pill ${sources?.chatHistory.imported ? 'is-done' : ''}`}>
                {isEn
                  ? `① Chat log ${sources?.chatHistory.imported ? `(${sources.chatHistory.messageCount} msgs)` : 'none'}`
                  : `① 聊天记录 ${sources?.chatHistory.imported ? `已导入 ${sources.chatHistory.messageCount} 句` : '未导入'}`}
              </span>
              <span className={`m33-pill ${sources?.mobileSurvey.completed ? 'is-done' : ''}`}>
                {isEn
                  ? `② Mobile quiz ${sources?.mobileSurvey.completed ? `(${sources.mobileSurvey.answeredCount}/6)` : 'pending'}`
                  : `② 手机问卷 ${sources?.mobileSurvey.completed ? `已填 ${sources.mobileSurvey.answeredCount} 题` : '未填'}`}
              </span>
              <span className={`m33-pill ${sources?.negotiationRehearsal.practiced ? 'is-done' : ''}`}>
                {isEn
                  ? `③ Practice ${sources?.negotiationRehearsal.practiced ? `(${sources.negotiationRehearsal.totalRounds} turns)` : 'none'}`
                  : `③ 谈判练手 ${sources?.negotiationRehearsal.practiced ? `${sources.negotiationRehearsal.totalRounds} 轮` : '未练'}`}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="dmap-subswitch" role="tablist" aria-label={t('合伙人分身三源切换', 'Partner twin tabs')}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          className={`dmap-sub-btn${tab === 'chat' ? ' on' : ''}`}
          onClick={() => setTab('chat')}
        >
          {t('① 聊天记录', '① Chat log')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'survey'}
          className={`dmap-sub-btn${tab === 'survey' ? ' on' : ''}`}
          onClick={() => setTab('survey')}
        >
          {t('② 手机问卷与分歧卡', '② Quiz & Split Card')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'rehearse'}
          className={`dmap-sub-btn${tab === 'rehearse' ? ' on' : ''}`}
          onClick={() => setTab('rehearse')}
        >
          {t('③ 1v1 谈判练手', '③ 1-on-1 Practice')}
        </button>
      </div>

      {tab === 'chat' && (
        <div className="m33-card m33-form-col">
          <div className="m33-row">
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              placeholder={t('合伙人名字（新建分身时填，如：老周）', 'Partner name (e.g. Alex)')}
              aria-label={t('合伙人名字', 'Partner name')}
              value={partnerName}
              onChange={(e) => setPartnerName(e.target.value)}
            />
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              placeholder={t('分工（如：管财务 / 管技术）', 'Role (e.g. Finance / Tech)')}
              aria-label={t('合伙人分工', 'Partner role')}
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
            />
          </div>
          <div className="m33-row between">
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              placeholder={t('指定聊天记录里的发言人名字（不填自动猜）', 'Speaker name in chat log (auto-detected if blank)')}
              aria-label={t('聊天记录发言人', 'Target speaker')}
              value={targetSpeaker}
              onChange={(e) => setTargetSpeaker(e.target.value)}
            />
            <label className="btn ghost rp-btn-sm m33-file-label">
              {t('导入聊天文本', 'Import text file')}
              <input type="file" accept=".txt,.csv,.json" hidden onChange={(e) => void handleChatFilePick(e)} />
            </label>
          </div>
          <textarea
            className="aud-import-area"
            rows={5}
            placeholder={t(
              '直接贴微信 / 飞书导出的聊天记录，本机会自动隐去手机号和真名',
              'Paste exported chat messages here — phone numbers and personal names are masked locally',
            )}
            aria-label={t('粘贴聊天记录', 'Paste chat log')}
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
          />
          {detectedSpeakers.length > 0 && (
            <div className="m33-row">
              <span className="meta">{t('识别到的发言人：', 'Detected speakers:')}</span>
              {detectedSpeakers.map((sp) => (
                <button
                  key={sp.name}
                  type="button"
                  className="composer-hint-pill"
                  onClick={() => setTargetSpeaker(sp.name)}
                >
                  {sp.name} ({sp.count})
                </button>
              ))}
            </div>
          )}
          <div className="m33-row">
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={busy || !chatText.trim()}
              onClick={() => void handleDistillOrImportChat('create')}
            >
              {busy ? t('提炼中…', 'Building...') : t('新建合伙人分身', 'Create partner twin')}
            </button>
            {selectedPersona && (
              <button
                type="button"
                className="btn ghost rp-btn-sm"
                disabled={busy || !chatText.trim()}
                onClick={() => void handleDistillOrImportChat('append')}
              >
                {isEn ? `Merge into "${selectedPersona.name}"` : `追加汇入「${selectedPersona.name}」`}
              </button>
            )}
          </div>
        </div>
      )}

      {tab === 'survey' && (
        <div className="m33-card m33-form-col">
          {!selectedPersona ? (
            <div className="meta">
              {t(
                '请先在「① 聊天记录」里建一个合伙人分身，再给他发 3 分钟手机二选一问卷。',
                'Create a partner twin in tab ① first before sending the 3-minute mobile quiz.',
              )}
            </div>
          ) : (
            <>
              {/* 60 秒先勾房主自己的 6 题立场，确保生成真正的「你 vs 合伙人」团队分歧对照卡 */}
              <div className="m35-host-stance-box" data-host-stance-step="true">
                <div className="m33-row between">
                  <b>
                    {t('第 1 步（60 秒）：先勾你的 6 题立场', 'Step 1 (60s): Pick your own 6 stances first')}
                  </b>
                  <span className={`m33-pill num ${hostReadyForSurvey ? 'is-done' : ''}`}>
                    {answeredHostCount}/{surveyQuestions.length}
                  </span>
                </div>
                <div className="meta">
                  {t(
                    '先记下你的真实选择，再发链接给合伙人填，就能自动对照出真正的“你 vs 合伙人”分歧卡',
                    'Your choices become the real baseline so the result compares You vs your Partner honestly.',
                  )}
                </div>
                <div className="m35-host-q-list">
                  {surveyQuestions.map((q, idx) => (
                    <div className="m35-host-q" key={q.id}>
                      <div className="m35-host-q-title">
                        {idx + 1}. [{q.dimension}] {q.scenario}
                      </div>
                      <div className="m35-host-opts">
                        <button
                          type="button"
                          className={`capsule-btn${hostChoices[q.id] === 0 ? ' on' : ''}`}
                          onClick={() => setHostChoices((prev) => ({ ...prev, [q.id]: 0 }))}
                        >
                          A. {q.optionA}
                        </button>
                        <button
                          type="button"
                          className={`capsule-btn${hostChoices[q.id] === 1 ? ' on' : ''}`}
                          onClick={() => setHostChoices((prev) => ({ ...prev, [q.id]: 1 }))}
                        >
                          B. {q.optionB}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="m33-row between">
                <span>
                  {isEn
                    ? `Step 2: Send 3-min quiz link to "${selectedPersona.name}"`
                    : `第 2 步：发给「${selectedPersona.name}」本人的 3 分钟手机二选一问卷`}
                </span>
                <button
                  type="button"
                  className="btn primary rp-btn-sm"
                  disabled={busy || !hostReadyForSurvey}
                  onClick={() => void handleCreateSurveyLink()}
                >
                  {busy ? t('生成中…', 'Creating...') : t('生成手机问卷链接', 'Generate quiz link')}
                </button>
              </div>
              {surveyLink && (
                <div className="m33-qr-box">
                  <img
                    className="m33-qr-img"
                    alt={t('3 分钟合伙人手机问卷二维码', '3-minute partner quiz QR code')}
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(surveyLink.qrSvg)}`}
                  />
                  <div className="m33-qr-info">
                    <div className="m33-qr-label">{t('手机扫码或点链接直接填（24 小时内有效）', 'Scan or tap link on mobile (valid 24h)')}</div>
                    <code className="m33-url-code">{surveyLink.surveyUrl}</code>
                    <button
                      type="button"
                      className="btn primary rp-btn-sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(surveyLink.surveyUrl).then(() => {
                          setSurveyCopied(true);
                          setTimeout(() => setSurveyCopied(false), 1800);
                        });
                      }}
                    >
                      {surveyCopied ? t('已复制链接', 'Copied') : t('复制手机链接', 'Copy quiz link')}
                    </button>
                  </div>
                </div>
              )}

              {divergenceCard ? (
                <div className="m33-divergence-card">
                  <div className="m33-row between">
                    <b>
                      {isEn
                        ? `You vs ${divergenceCard.partnerName} · Split Card`
                        : `你 vs ${divergenceCard.partnerName} · 团队分歧对照卡`}
                    </b>
                    <span className="m33-pill is-live num">
                      {isEn ? `${divergenceCard.alignmentPct}% match` : `一致率 ${divergenceCard.alignmentPct}%`}
                    </span>
                  </div>
                  <div className="meta">{divergenceCard.headline}</div>
                  <div className="m33-list">
                    {divergenceCard.items.map((item) => (
                      <div className={`m33-div-item${item.aligned ? ' aligned' : ' split'}`} key={item.questionId}>
                        <div className="m33-row between">
                          <b>{item.dimension}</b>
                          <span className={`m33-pill ${item.aligned ? 'is-done' : 'is-warn'}`}>
                            {item.aligned ? t('想法一致', 'Aligned') : t('有分歧', 'Split')}
                          </span>
                        </div>
                        <div className="meta">
                          {t('TA 选了：', 'They picked: ')}{item.partnerChoiceLabel}
                        </div>
                        {!item.aligned && (
                          <div className="meta">
                            {t('你选了：', 'You picked: ')}{item.teamChoiceLabel}
                          </div>
                        )}
                        <div className="m33-div-note">{item.coachingNote}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="meta">
                  {t(
                    '等合伙人在手机上填完 6 道二选一题，这里会自动生成「你 vs 合伙人」分歧对照卡并同步更新分身。',
                    'Once your partner finishes the 6 choices on their phone, the "You vs Partner" comparison card appears here.',
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'rehearse' && (
        <div className="m33-form-col">
          {!selectedPersona ? (
            <div className="m33-card meta">
              {t('请先创建一个合伙人分身，再开启 1v1 谈判练手。', 'Create a partner twin first to start 1-on-1 negotiation practice.')}
            </div>
          ) : (
            <>
              <div className="m33-card m33-form-col">
                <div className="rp-group-title">
                  {isEn
                    ? `Start a new 1-on-1 practice with "${selectedPersona.name}"`
                    : `开一局新练手（和「${selectedPersona.name}」分身 1v1 对谈）`}
                </div>
                <input
                  type="text"
                  className="rp-input"
                  maxLength={120}
                  placeholder={t('要谈什么事（如：股权比例与 4 年兑现期 / 90 天账期）', 'Topic (e.g. equity split / 90-day payment terms)')}
                  aria-label={t('谈判议题', 'Negotiation topic')}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                />
                <div className="m33-row">
                  <input
                    type="text"
                    className="rp-input"
                    maxLength={120}
                    placeholder={t('我最想谈成的结果', 'Your ideal outcome')}
                    aria-label={t('我方目标', 'Your goal')}
                    value={myGoal}
                    onChange={(e) => setMyGoal(e.target.value)}
                  />
                  <input
                    type="text"
                    className="rp-input"
                    maxLength={120}
                    placeholder={t('绝不能退的底线', 'Your walk-away bottom line')}
                    aria-label={t('我方底线', 'Your bottom line')}
                    value={myBottomLine}
                    onChange={(e) => setMyBottomLine(e.target.value)}
                  />
                </div>
                <div className="m33-row">
                  <input
                    type="text"
                    className="rp-input"
                    maxLength={200}
                    placeholder={t('开场第一句怎么说（可选）', 'Your opening line (optional)')}
                    aria-label={t('开场话术', 'Opening line')}
                    value={openingOffer}
                    onChange={(e) => setOpeningOffer(e.target.value)}
                  />
                  <select
                    className="rp-input m33-diff-sel"
                    aria-label={t('练手难度', 'Practice difficulty')}
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as NegotiationDifficulty)}
                  >
                    <option value="realistic">{t('贴近本人', 'Realistic')}</option>
                    <option value="tough">{t('高压强硬', 'Tough')}</option>
                    <option value="cooperative">{t('偏合作', 'Friendly')}</option>
                  </select>
                  <button
                    type="button"
                    className="btn primary rp-btn-sm"
                    disabled={busy || !topic.trim() || !myGoal.trim() || !myBottomLine.trim()}
                    onClick={() => void handleStartRehearsal()}
                  >
                    {t('开始练手', 'Start practice')}
                  </button>
                </div>
              </div>

              {activeReh && (
                <div className="m33-card m33-reh-box">
                  <div className="m33-row between">
                    <b>
                      {t('练手：', 'Practice: ')}{activeReh.topic}
                      {activeReh.rewindCount > 0
                        ? (isEn ? ` (rewound ${activeReh.rewindCount}x)` : `（已倒带重练 ${activeReh.rewindCount} 次）`)
                        : ''}
                    </b>
                    <button
                      type="button"
                      className="btn ghost rp-btn-sm"
                      disabled={busy}
                      onClick={() => void handleSummarize()}
                    >
                      {t('出上桌备忘卡', 'Get prep card')}
                    </button>
                  </div>

                  <div className="m33-reh-turns">
                    {activeReh.turns.map((turn) => (
                      <div className={`m33-reh-turn ${turn.speaker}`} key={turn.id}>
                        <div className="m33-row between">
                          <span className="meta">
                            {isEn ? `Turn ${turn.round}` : `第 ${turn.round} 轮`} ·{' '}
                            {turn.speaker === 'user'
                              ? t('我', 'Me')
                              : (isEn ? `${activeReh.personaName} (Twin)` : `${activeReh.personaName}分身（模拟）`)}
                            {turn.stance ? ` · ${negStanceLabels[turn.stance]}` : ''}
                            {turn.dealProbability !== undefined
                              ? (isEn ? ` · Deal odds ${turn.dealProbability}%` : ` · 谈成把握 ${turn.dealProbability}%`)
                              : ''}
                          </span>
                          {turn.speaker === 'partner_twin' && (
                            <button
                              type="button"
                              className="rp-link-btn"
                              disabled={busy}
                              onClick={() => void handleRewind(turn.round)}
                            >
                              {t('倒带到这一轮重来', 'Rewind to this turn')}
                            </button>
                          )}
                        </div>
                        <p className="m33-reh-msg">{turn.message}</p>
                        {turn.unspokenConcern && (
                          <div className="m33-reh-hint">{t('潜台词：', 'Unspoken worry: ')}{turn.unspokenConcern}</div>
                        )}
                        {turn.concessionCondition && (
                          <div className="m33-reh-hint">{t('松口条件：', 'What makes them move: ')}{turn.concessionCondition}</div>
                        )}
                        {turn.coachTip && (
                          <div className="m33-reh-tip">{t('下一句建议：', 'Next-line tip: ')}{turn.coachTip}</div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="m33-form-col">
                    <textarea
                      className="aud-import-area"
                      rows={2}
                      placeholder={t('输入你下一句准备怎么说…', 'Type what you plan to say next...')}
                      aria-label={t('下一轮谈判话术', 'Your next line')}
                      value={turnMsg}
                      onChange={(e) => setTurnMsg(e.target.value)}
                    />
                    <div className="m33-row">
                      <input
                        type="text"
                        className="rp-input"
                        placeholder={t('本轮换条件/让步（可选）', 'Trade or concession (optional)')}
                        aria-label={t('交换条件', 'Concession')}
                        value={turnConcession}
                        onChange={(e) => setTurnConcession(e.target.value)}
                      />
                      <input
                        type="text"
                        className="rp-input"
                        placeholder={t('亮出的硬证据（可选，如定金/账单）', 'Hard proof to show (optional)')}
                        aria-label={t('事实证据', 'Supporting proof')}
                        value={turnEvidence}
                        onChange={(e) => setTurnEvidence(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn primary rp-btn-sm"
                        disabled={busy || !turnMsg.trim()}
                        onClick={() => void handleSendTurn()}
                      >
                        {t('发出这一句', 'Say it')}
                      </button>
                    </div>
                  </div>

                  {activeReh.summary && (
                    <div className="m33-summary-card">
                      <div className="m33-row between">
                        <b>
                          {isEn
                            ? `Table Prep Card (Deal odds ${activeReh.summary.dealProbability}%)`
                            : `上桌前备忘卡（谈成把握 ${activeReh.summary.dealProbability}%）`}
                        </b>
                        {onExcerptSummary && (
                          <button
                            type="button"
                            className="rp-link-btn"
                            onClick={() =>
                              onExcerptSummary(
                                isEn ? `Prep · ${activeReh.personaName}` : `谈判备忘·${activeReh.personaName}`,
                                `${activeReh.summary!.recommendedScript}\n${t('对方最在意：', 'Key levers: ')}${activeReh.summary!.effectiveLevers.join(isEn ? '; ' : '；')}`,
                              )
                            }
                          >
                            {t('摘进笔记', 'Save to notes')}
                          </button>
                        )}
                      </div>
                      <p>{activeReh.summary.recommendedScript}</p>
                      <div className="meta">
                        {t('最管用的筹码：', 'Strongest levers: ')}{activeReh.summary.effectiveLevers.join(isEn ? '; ' : '；')}
                      </div>
                      <div className="meta">{activeReh.summary.disclaimer}</div>
                    </div>
                  )}
                </div>
              )}

              {rehearsals.length > 1 && (
                <div className="m33-row">
                  <span className="meta">{t('历史练手：', 'Past practices:')}</span>
                  {rehearsals.slice(0, 5).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`composer-hint-pill${activeReh?.id === r.id ? ' on' : ''}`}
                      onClick={() => setActiveReh(r)}
                    >
                      {r.topic.slice(0, 14)}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export interface MobileSurveyCardProps {
  surveyToken: string;
  onSubmitted?(card: TeamDivergenceCard): void;
}

export function MobileSurveyCard({ surveyToken, onSubmitted }: MobileSurveyCardProps) {
  const { isEn, toggleLocale, t } = useAppPrefs();
  const [view, setView] = useState<PartnerMobileSurveyView | null>(null);
  const [answers, setAnswers] = useState<Record<string, 0 | 1>>({});
  const [submitting, setSubmitting] = useState(false);
  const [doneCard, setDoneCard] = useState<TeamDivergenceCard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getMobileSurvey(surveyToken)
      .then((res) => {
        setView(res);
        if (res.divergenceCard) setDoneCard(res.divergenceCard);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [surveyToken]);

  const handleSubmit = async () => {
    if (!view || submitting) return;
    const list: PartnerMobileSurveyAnswer[] = view.questions
      .filter((q) => answers[q.id] === 0 || answers[q.id] === 1)
      .map((q) => ({ questionId: q.id, choice: answers[q.id] }));
    if (list.length < view.questions.length) {
      setError(
        isEn
          ? `${view.questions.length - list.length} questions left — please pick A or B for each`
          : `还有 ${view.questions.length - list.length} 道题没选，请全部二选一后再提交`,
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitMobileSurvey(surveyToken, list);
      setDoneCard(res.divergenceCard);
      onSubmitted?.(res.divergenceCard);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (error && !view) return <div className="m33-join-card card rp-error">{error}</div>;
  if (!view) return <div className="m33-join-card card meta">{t('正在打开 3 分钟问卷…', 'Loading 3-minute quiz...')}</div>;

  return (
    <div className="m33-join-card card" aria-label={t('3 分钟合伙人情境问卷', '3-minute partner quiz')}>
      <div className="m33-row between">
        <h2 className="m33-panel-title">
          {isEn ? `3-Min Working Style Quiz · ${view.personaName}` : `3 分钟做事风格小问卷 · ${view.personaName}`}
        </h2>
        <button
          type="button"
          className="btn ghost rp-btn-sm lang-toggle-btn"
          aria-label={t('切换语言', 'Switch language')}
          onClick={toggleLocale}
        >
          {isEn ? '中文' : 'EN'}
        </button>
      </div>
      <p className="m33-panel-sub">
        {t(
          '共 6 道真实二选一，凭第一反应选就行，填完会生成团队分歧对照卡。',
          '6 quick either-or scenarios. Go with your gut — submitting creates a clear team comparison card.',
        )}
      </p>
      {error && <div className="rp-error">{error}</div>}
      {doneCard ? (
        <div className="m33-divergence-card">
          <b>{t('已收到你的选择 · ', 'Submitted · ')}{doneCard.headline}</b>
          <div className="m33-list">
            {doneCard.items.map((item) => (
              <div className={`m33-div-item${item.aligned ? ' aligned' : ' split'}`} key={item.questionId}>
                <b>{item.dimension}</b> · {item.aligned ? t('与团队一致', 'Aligned') : t('与团队有分歧', 'Different view')}
                <div className="meta">{t('你的选择：', 'Your pick: ')}{item.partnerChoiceLabel}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="m33-form-col">
          {view.questions.map((q, idx) => (
            <div className="m33-survey-q" key={q.id}>
              <div className="m33-vote-question">
                {idx + 1}. [{q.dimension}] {q.scenario}
              </div>
              <div className="m33-form-col">
                <button
                  type="button"
                  className={`rp-preset-btn${answers[q.id] === 0 ? ' active' : ''}`}
                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: 0 }))}
                >
                  <span>A. {q.optionA}</span>
                </button>
                <button
                  type="button"
                  className={`rp-preset-btn${answers[q.id] === 1 ? ' active' : ''}`}
                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: 1 }))}
                >
                  <span>B. {q.optionB}</span>
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn primary"
            disabled={submitting}
            onClick={() => void handleSubmit()}
          >
            {submitting ? t('提交中…', 'Submitting...') : t('提交问卷并生成分歧对照卡', 'Submit & build comparison card')}
          </button>
        </div>
      )}
    </div>
  );
}
