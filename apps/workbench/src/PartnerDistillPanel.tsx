/**
 * M3.3 合伙人分身三源蒸馏与 1v1 可倒带谈判练手面板（PartnerDistillPanel）+ 合伙人手机问卷卡片（MobileSurveyCard）。
 *
 * 合流挂载点与 Props 契约：
 * - PartnerDistillPanel：挂在右侧「在场班子 / 合伙人分身」抽屉或独立弹窗；
 *   三源（① 微信/飞书聊天记录导入、② 3 分钟手机二选一情境问卷链接 + 团队分歧对照卡、③ 1v1 可倒带谈判练手）
 *   全部汇合到同一个合伙人分身 personaId 上，并实时显示一致率估算。
 * - MobileSurveyCard：当页面地址 hash 含 `#survey=<surveyToken>` 时挂载，供合伙人本人用手机 3 分钟填答。
 */
import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import type {
  NegotiationDifficulty,
  NegotiationRehearsal,
  NegotiationStance,
  PartnerMobileSurveyAnswer,
  PartnerMobileSurveyLink,
  PartnerMobileSurveyView,
  PersonaCard,
  TeamDivergenceCard,
} from '@arkhe/shared-contracts';
import {
  createPartnerSurveyLink,
  distillPartnerTwin,
  getMobileSurvey,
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

export interface PartnerDistillPanelProps {
  /** 可选当前会话 ID（传入后谈判预演会关联到当前会话） */
  sessionId?: string | null;
  /** 可选：把练手出来的合伙人分身一键拉进当前讨论当列席顾问 */
  onInviteTwinToSession?(payload: { name: string; slug: string; personaId: string; card: PersonaCard }): void;
  /** 可选：把谈判上桌备忘卡一键摘进笔记 */
  onExcerptSummary?(label: string, text: string): void;
}

type DistillTab = 'chat' | 'survey' | 'rehearse';

const NEG_STANCE_LABELS: Record<NegotiationStance, string> = {
  firm: '态度很硬',
  probing: '正在试探',
  conditional: '愿意换条件',
  agree: '基本谈拢',
  walkaway: '快掀桌了',
};

export function PartnerDistillPanel({
  sessionId = null,
  onInviteTwinToSession,
  onExcerptSummary,
}: PartnerDistillPanelProps) {
  const [tab, setTab] = useState<DistillTab>('chat');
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

  // 源 ②：3 分钟手机二选一问卷链接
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
  }, [refreshPersonas]);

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
      setError('读取聊天记录文件失败，请确认是文本导出文件');
    }
  };

  const handleDistillOrImportChat = async (mode: 'create' | 'append') => {
    if (!chatText.trim()) {
      setError('请先粘贴或导入微信 / 飞书聊天记录');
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
        setNotice(`已把聊天记录融合进「${res.persona.name}」分身，当前一致率估算 ${res.persona.negotiationProfile?.estimatedFidelityPct ?? res.persona.fidelityPct ?? 72}%`);
      } else {
        const name = partnerName.trim() || targetSpeaker.trim() || '合伙人分身';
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
        setNotice(`已从聊天记录提炼出「${res.name}」分身，可以继续发 3 分钟手机问卷或直接做谈判练手`);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSurveyLink = async () => {
    if (!selectedPersona) return;
    setBusy(true);
    setError(null);
    setSurveyCopied(false);
    try {
      const link = await createPartnerSurveyLink(selectedPersona.id, { expiresInHours: 24 });
      setSurveyLink(link);
      setNotice('已生成 3 分钟手机二选一问卷链接，发给本人填完后会自动更新分身并出团队分歧对照卡');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleStartRehearsal = async () => {
    if (!selectedPersona || !topic.trim() || !myGoal.trim() || !myBottomLine.trim()) {
      setError('请填清楚这次要谈什么、你想拿到什么结果，以及你绝不能退的底线');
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
      setNotice(`已倒带回第 ${toRound} 轮，现在可以换一种话术重新谈`);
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
  const fidelityPct = selectedPersona?.fidelityPct ?? profile?.estimatedFidelityPct;
  const divergenceCard = profile?.teamDivergenceCard ?? sources?.mobileSurvey.divergenceCard ?? null;

  return (
    <section className="m33-panel m33-partner-panel" aria-label="合伙人分身三源提炼与谈判练手">
      <header className="m33-panel-head">
        <div>
          <h3 className="m33-panel-title">合伙人分身与谈判练手</h3>
          <p className="m33-panel-sub">
            把聊天记录、3 分钟手机问卷和 1v1 谈判练手汇到同一个分身上，越练越像本人
          </p>
        </div>
        {selectedPersona && onInviteTwinToSession && (
          <button
            type="button"
            className="btn primary rp-btn-sm"
            onClick={() =>
              onInviteTwinToSession({
                name: `${selectedPersona.name}分身`,
                slug: `twin-${selectedPersona.slug}`,
                personaId: selectedPersona.id,
                card: selectedPersona.card,
              })
            }
          >
            拉进当前讨论
          </button>
        )}
      </header>

      {error && <div className="rp-error">{error}</div>}
      {notice && <div className="rp-notice">{notice}</div>}

      {/* 分身选择器 + 三源汇合进度与一致率估算 */}
      {personas.length > 0 && (
        <div className="m33-card">
          <div className="m33-row between">
            <label className="m33-inline-label">
              <span>当前分身</span>
              <select
                className="rp-input"
                aria-label="选择合伙人分身"
                value={selectedPersona?.id ?? ''}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.negotiationProfile?.roleTitle ? `（${p.negotiationProfile.roleTitle}）` : ''}
                  </option>
                ))}
              </select>
            </label>
            {fidelityPct !== undefined && (
              <span className="m33-pill is-live num">像本人估算 {fidelityPct}%</span>
            )}
          </div>
          {selectedPersona && (
            <div className="m33-source-pills">
              <span className={`m33-pill ${sources?.chatHistory.imported ? 'is-done' : ''}`}>
                ① 聊天记录 {sources?.chatHistory.imported ? `已导入 ${sources.chatHistory.messageCount} 句` : '未导入'}
              </span>
              <span className={`m33-pill ${sources?.mobileSurvey.completed ? 'is-done' : ''}`}>
                ② 手机问卷 {sources?.mobileSurvey.completed ? `已填 ${sources.mobileSurvey.answeredCount} 题` : '未填'}
              </span>
              <span className={`m33-pill ${sources?.negotiationRehearsal.practiced ? 'is-done' : ''}`}>
                ③ 谈判练手 {sources?.negotiationRehearsal.practiced ? `${sources.negotiationRehearsal.totalRounds} 轮` : '未练'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* 三源子页签 */}
      <div className="dmap-subswitch" role="tablist" aria-label="合伙人分身三源切换">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          className={`dmap-sub-btn${tab === 'chat' ? ' on' : ''}`}
          onClick={() => setTab('chat')}
        >
          ① 聊天记录
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'survey'}
          className={`dmap-sub-btn${tab === 'survey' ? ' on' : ''}`}
          onClick={() => setTab('survey')}
        >
          ② 手机问卷与分歧卡
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'rehearse'}
          className={`dmap-sub-btn${tab === 'rehearse' ? ' on' : ''}`}
          onClick={() => setTab('rehearse')}
        >
          ③ 1v1 谈判练手
        </button>
      </div>

      {tab === 'chat' && (
        <div className="m33-card m33-form-col">
          <div className="m33-row">
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              placeholder="合伙人名字（新建分身时填，如：老周）"
              aria-label="合伙人名字"
              value={partnerName}
              onChange={(e) => setPartnerName(e.target.value)}
            />
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              placeholder="分工（如：管财务 / 管技术）"
              aria-label="合伙人分工"
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
            />
          </div>
          <div className="m33-row between">
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              placeholder="指定聊天记录里的发言人名字（不填自动猜）"
              aria-label="聊天记录发言人"
              value={targetSpeaker}
              onChange={(e) => setTargetSpeaker(e.target.value)}
            />
            <label className="btn ghost rp-btn-sm m33-file-label">
              导入聊天文本
              <input type="file" accept=".txt,.csv,.json" hidden onChange={(e) => void handleChatFilePick(e)} />
            </label>
          </div>
          <textarea
            className="aud-import-area"
            rows={5}
            placeholder="直接贴微信 / 飞书导出的聊天记录（例如：2026-12-01 10:02 老周：\n先收定金再开工…），本机会自动隐去手机号和真名"
            aria-label="粘贴微信或飞书聊天记录"
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
          />
          {detectedSpeakers.length > 0 && (
            <div className="m33-row">
              <span className="meta">识别到的发言人：</span>
              {detectedSpeakers.map((sp) => (
                <button
                  key={sp.name}
                  type="button"
                  className="composer-hint-pill"
                  onClick={() => setTargetSpeaker(sp.name)}
                >
                  {sp.name}（{sp.count} 句）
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
              {busy ? '提炼中…' : '新建合伙人分身'}
            </button>
            {selectedPersona && (
              <button
                type="button"
                className="btn ghost rp-btn-sm"
                disabled={busy || !chatText.trim()}
                onClick={() => void handleDistillOrImportChat('append')}
              >
                追加汇入「{selectedPersona.name}」
              </button>
            )}
          </div>
        </div>
      )}

      {tab === 'survey' && (
        <div className="m33-card m33-form-col">
          {!selectedPersona ? (
            <div className="meta">请先在「① 聊天记录」里建一个合伙人分身，再给他发 3 分钟手机二选一问卷。</div>
          ) : (
            <>
              <div className="m33-row between">
                <span>发给「{selectedPersona.name}」本人的 3 分钟手机二选一问卷（6 道真实生意情境）</span>
                <button
                  type="button"
                  className="btn primary rp-btn-sm"
                  disabled={busy}
                  onClick={() => void handleCreateSurveyLink()}
                >
                  {busy ? '生成中…' : '生成手机问卷链接'}
                </button>
              </div>
              {surveyLink && (
                <div className="m33-qr-box">
                  <img
                    className="m33-qr-img"
                    alt="3 分钟合伙人手机问卷二维码"
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(surveyLink.qrSvg)}`}
                  />
                  <div className="m33-qr-info">
                    <div className="m33-qr-label">手机扫码或点链接直接填（24 小时内有效）</div>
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
                      {surveyCopied ? '已复制链接' : '复制手机链接'}
                    </button>
                  </div>
                </div>
              )}

              {divergenceCard ? (
                <div className="m33-divergence-card">
                  <div className="m33-row between">
                    <b>团队分歧对照卡 · {divergenceCard.partnerName}</b>
                    <span className="m33-pill is-live num">一致率 {divergenceCard.alignmentPct}%</span>
                  </div>
                  <div className="meta">{divergenceCard.headline}</div>
                  <div className="m33-list">
                    {divergenceCard.items.map((item) => (
                      <div className={`m33-div-item${item.aligned ? ' aligned' : ' split'}`} key={item.questionId}>
                        <div className="m33-row between">
                          <b>{item.dimension}</b>
                          <span className={`m33-pill ${item.aligned ? 'is-done' : 'is-warn'}`}>
                            {item.aligned ? '想法一致' : '有分歧'}
                          </span>
                        </div>
                        <div className="meta">TA 选了：{item.partnerChoiceLabel}</div>
                        {!item.aligned && <div className="meta">团队默认：{item.teamChoiceLabel}</div>}
                        <div className="m33-div-note">{item.coachingNote}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="meta">等合伙人在手机上填完 6 道二选一题，这里会自动生成「团队分歧对照卡」并同步更新分身。</div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'rehearse' && (
        <div className="m33-form-col">
          {!selectedPersona ? (
            <div className="m33-card meta">请先创建一个合伙人分身，再开启 1v1 谈判练手。</div>
          ) : (
            <>
              <div className="m33-card m33-form-col">
                <div className="rp-group-title">开一局新练手（和「{selectedPersona.name}」分身 1v1 对谈）</div>
                <input
                  type="text"
                  className="rp-input"
                  maxLength={120}
                  placeholder="要谈什么事（如：股权比例与 4 年兑现期 / 90 天账期）"
                  aria-label="谈判议题"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                />
                <div className="m33-row">
                  <input
                    type="text"
                    className="rp-input"
                    maxLength={120}
                    placeholder="我最想谈成的结果"
                    aria-label="我方目标"
                    value={myGoal}
                    onChange={(e) => setMyGoal(e.target.value)}
                  />
                  <input
                    type="text"
                    className="rp-input"
                    maxLength={120}
                    placeholder="绝不能退的底线"
                    aria-label="我方底线"
                    value={myBottomLine}
                    onChange={(e) => setMyBottomLine(e.target.value)}
                  />
                </div>
                <div className="m33-row">
                  <input
                    type="text"
                    className="rp-input"
                    maxLength={200}
                    placeholder="开场第一句怎么说（可选）"
                    aria-label="开场话术"
                    value={openingOffer}
                    onChange={(e) => setOpeningOffer(e.target.value)}
                  />
                  <select
                    className="rp-input m33-diff-sel"
                    aria-label="练手难度"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as NegotiationDifficulty)}
                  >
                    <option value="realistic">贴近本人</option>
                    <option value="tough">高压强硬</option>
                    <option value="cooperative">偏合作</option>
                  </select>
                  <button
                    type="button"
                    className="btn primary rp-btn-sm"
                    disabled={busy || !topic.trim() || !myGoal.trim() || !myBottomLine.trim()}
                    onClick={() => void handleStartRehearsal()}
                  >
                    开始练手
                  </button>
                </div>
              </div>

              {activeReh && (
                <div className="m33-card m33-reh-box">
                  <div className="m33-row between">
                    <b>
                      练手：{activeReh.topic}
                      {activeReh.rewindCount > 0 ? `（已倒带重练 ${activeReh.rewindCount} 次）` : ''}
                    </b>
                    <button
                      type="button"
                      className="btn ghost rp-btn-sm"
                      disabled={busy}
                      onClick={() => void handleSummarize()}
                    >
                      出上桌备忘卡
                    </button>
                  </div>

                  <div className="m33-reh-turns">
                    {activeReh.turns.map((t) => (
                      <div className={`m33-reh-turn ${t.speaker}`} key={t.id}>
                        <div className="m33-row between">
                          <span className="meta">
                            第 {t.round} 轮 · {t.speaker === 'user' ? '我' : `${activeReh.personaName}分身（模拟）`}
                            {t.stance ? ` · ${NEG_STANCE_LABELS[t.stance]}` : ''}
                            {t.dealProbability !== undefined ? ` · 谈成把握 ${t.dealProbability}%` : ''}
                          </span>
                          {t.speaker === 'partner_twin' && (
                            <button
                              type="button"
                              className="rp-link-btn"
                              disabled={busy}
                              onClick={() => void handleRewind(t.round)}
                            >
                              倒带到这一轮重来
                            </button>
                          )}
                        </div>
                        <p className="m33-reh-msg">{t.message}</p>
                        {t.unspokenConcern && (
                          <div className="m33-reh-hint">潜台词：{t.unspokenConcern}</div>
                        )}
                        {t.concessionCondition && (
                          <div className="m33-reh-hint">松口条件：{t.concessionCondition}</div>
                        )}
                        {t.coachTip && (
                          <div className="m33-reh-tip">下一句建议：{t.coachTip}</div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="m33-form-col">
                    <textarea
                      className="aud-import-area"
                      rows={2}
                      placeholder="输入你下一句准备怎么说…"
                      aria-label="下一轮谈判话术"
                      value={turnMsg}
                      onChange={(e) => setTurnMsg(e.target.value)}
                    />
                    <div className="m33-row">
                      <input
                        type="text"
                        className="rp-input"
                        placeholder="本轮换条件/让步（可选）"
                        aria-label="交换条件"
                        value={turnConcession}
                        onChange={(e) => setTurnConcession(e.target.value)}
                      />
                      <input
                        type="text"
                        className="rp-input"
                        placeholder="亮出的硬证据（可选，如定金/账单）"
                        aria-label="事实证据"
                        value={turnEvidence}
                        onChange={(e) => setTurnEvidence(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn primary rp-btn-sm"
                        disabled={busy || !turnMsg.trim()}
                        onClick={() => void handleSendTurn()}
                      >
                        发出这一句
                      </button>
                    </div>
                  </div>

                  {activeReh.summary && (
                    <div className="m33-summary-card">
                      <div className="m33-row between">
                        <b>上桌前备忘卡（谈成把握 {activeReh.summary.dealProbability}%）</b>
                        {onExcerptSummary && (
                          <button
                            type="button"
                            className="rp-link-btn"
                            onClick={() =>
                              onExcerptSummary(
                                `谈判备忘·${activeReh.personaName}`,
                                `${activeReh.summary!.recommendedScript}\n对方最在意：${activeReh.summary!.effectiveLevers.join('；')}`,
                              )
                            }
                          >
                            摘进笔记
                          </button>
                        )}
                      </div>
                      <p>{activeReh.summary.recommendedScript}</p>
                      <div className="meta">最管用的筹码：{activeReh.summary.effectiveLevers.join('；')}</div>
                      <div className="meta">{activeReh.summary.disclaimer}</div>
                    </div>
                  )}
                </div>
              )}

              {rehearsals.length > 1 && (
                <div className="m33-row">
                  <span className="meta">历史练手：</span>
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
      setError(`还有 ${view.questions.length - list.length} 道题没选，请全部二选一后再提交`);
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
  if (!view) return <div className="m33-join-card card meta">正在打开 3 分钟问卷…</div>;

  return (
    <div className="m33-join-card card" aria-label="3 分钟合伙人情境问卷">
      <h2 className="m33-panel-title">3 分钟做事风格小问卷 · {view.personaName}</h2>
      <p className="m33-panel-sub">共 6 道真实二选一，凭第一反应选就行，填完会生成团队分歧对照卡。</p>
      {error && <div className="rp-error">{error}</div>}
      {doneCard ? (
        <div className="m33-divergence-card">
          <b>已收到你的选择 · {doneCard.headline}</b>
          <div className="m33-list">
            {doneCard.items.map((item) => (
              <div className={`m33-div-item${item.aligned ? ' aligned' : ' split'}`} key={item.questionId}>
                <b>{item.dimension}</b> · {item.aligned ? '与团队一致' : '与团队有分歧'}
                <div className="meta">你的选择：{item.partnerChoiceLabel}</div>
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
            {submitting ? '提交中…' : '提交问卷并生成分歧对照卡'}
          </button>
        </div>
      )}
    </div>
  );
}
