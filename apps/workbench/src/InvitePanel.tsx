/**
 * M3.3/M3.5 邀请真人一起聊面板（InvitePanel）与来宾入房卡片（GuestJoinCard，含一键中文/EN切换）。
 */
import { useCallback, useEffect, useState } from 'react';
import type {
  RoomInviteCreated,
  RoomParticipant,
  RoomParticipantPermission,
  RoomStateSnapshot,
} from '@arkhe/shared-contracts';
import {
  createRoomInvite,
  getRoomState,
  kickParticipant,
  PARTICIPANT_INFO_KEY,
  PARTICIPANT_TOKEN_KEY,
  redeemRoomInvite,
  revokeRoomInvite,
  setParticipantPermission,
} from './collabApi';
import { useAppPrefs } from './i18n';

export interface InvitePanelProps {
  sessionId: string;
  initialRoom?: RoomStateSnapshot | null;
  onRoomChanged?(room: RoomStateSnapshot): void;
  onMentionHuman?(displayName: string): void;
  onClose?(): void;
}

export function InvitePanel({
  sessionId,
  initialRoom = null,
  onRoomChanged,
  onMentionHuman,
  onClose,
}: InvitePanelProps) {
  const { isEn, t } = useAppPrefs();
  const [room, setRoom] = useState<RoomStateSnapshot | null>(initialRoom);
  const [loading, setLoading] = useState(!initialRoom);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState('');
  const [latestInvite, setLatestInvite] = useState<(RoomInviteCreated & { qrSvg: string }) | null>(null);
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const permissionLabels: Record<RoomParticipantPermission, string> = {
    read_only: t('只读旁听', 'View only'),
    speak: t('可发言', 'Can chat'),
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await getRoomState(sessionId);
      setRoom(next);
      onRoomChanged?.(next);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [sessionId, onRoomChanged]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleCreateInvite = async () => {
    setCreating(true);
    setError(null);
    setCopied(false);
    try {
      const inv = await createRoomInvite(sessionId, {
        ...(label.trim() ? { label: label.trim() } : {}),
        defaultPermission: 'read_only',
        expiresInMinutes: 15,
      });
      setLatestInvite(inv);
      setLabel('');
      await refresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = (url: string) => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleTogglePermission = async (p: RoomParticipant) => {
    setBusyId(p.id);
    setError(null);
    try {
      const nextPerm: RoomParticipantPermission = p.permission === 'speak' ? 'read_only' : 'speak';
      await setParticipantPermission(sessionId, p.id, nextPerm);
      await refresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleKick = async (p: RoomParticipant) => {
    setBusyId(p.id);
    setError(null);
    try {
      await kickParticipant(sessionId, p.id);
      await refresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (inviteId: string) => {
    setBusyId(inviteId);
    setError(null);
    try {
      await revokeRoomInvite(sessionId, inviteId);
      if (latestInvite?.id === inviteId) setLatestInvite(null);
      await refresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const isHost = (room?.viewerRole ?? 'host') === 'host';
  const participants = room?.participants ?? [];
  const activeInvites = (room?.invites ?? []).filter((inv) => inv.status === 'active');

  return (
    <section className="m33-panel m33-invite-panel" aria-label={t('拉真人进房一起聊', 'Invite teammates to this room')}>
      <header className="m33-panel-head">
        <div>
          <h3 className="m33-panel-title">{t('拉真人进房一起聊', 'Invite Teammates')}</h3>
          <p className="m33-panel-sub">
            {t(
              '扫码或点短链即进房；新进来的来宾默认只能看，需你点“放行发言”才能说话，且永远看不到你的私密定心话',
              'Scan the QR or open the one-time link to join. Guests start view-only until you allow chat, and never see your private notes.',
            )}
          </p>
        </div>
        <div className="m33-panel-head-actions">
          <button type="button" className="btn ghost rp-btn-sm" onClick={() => void refresh()} disabled={loading}>
            {t('刷新', 'Refresh')}
          </button>
          {onClose && (
            <button type="button" className="btn ghost rp-btn-sm" onClick={onClose}>
              {t('收起', 'Close')}
            </button>
          )}
        </div>
      </header>

      {error && <div className="rp-error">{error}</div>}

      {isHost && (
        <div className="m33-card">
          <div className="m33-row">
            <input
              type="text"
              className="rp-input"
              maxLength={24}
              placeholder={t('备注来宾称呼（可选，如：技术合伙人）', 'Label for this guest (optional, e.g. Co-founder)')}
              aria-label={t('来宾备注称呼', 'Guest label')}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={creating}
              onClick={() => void handleCreateInvite()}
            >
              {creating ? t('生成中…', 'Creating...') : t('生成一次性入房链接', 'Create one-time link')}
            </button>
          </div>
          <div className="meta">
            {isEn
              ? `Network: ${room?.lanIp ?? 'current network'} · Each link works once and expires in 15 min`
              : `当前网络（${room?.lanIp ?? '本机网络'}），每条链接用过一次立即失效，15 分钟自动过期`}
          </div>

          {latestInvite && (
            <div className="m33-qr-box">
              <img
                className="m33-qr-img"
                alt={t('一次性入房二维码', 'One-time room join QR code')}
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(latestInvite.qrSvg)}`}
              />
              <div className="m33-qr-info">
                <div className="m33-qr-label">
                  {t('一次性入房短链', 'One-time invite link')}
                  {latestInvite.label ? ` · ${latestInvite.label}` : ''}
                </div>
                <code className="m33-url-code">{latestInvite.shortUrl}</code>
                <div className="m33-row">
                  <button
                    type="button"
                    className="btn primary rp-btn-sm"
                    onClick={() => handleCopy(latestInvite.shortUrl)}
                  >
                    {copied ? t('已复制链接', 'Link copied') : t('一键复制短链', 'Copy link')}
                  </button>
                  <button
                    type="button"
                    className="btn ghost rp-btn-sm"
                    onClick={() => void handleRevoke(latestInvite.id)}
                  >
                    {t('立刻作废', 'Revoke')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="m33-section">
        <div className="rp-group-title">
          {isEn ? `People in this room (${participants.length})` : `当前在场真人（${participants.length} 人）`}
        </div>
        <div className="m33-list">
          {participants.map((p) => (
            <div className="m33-member-row" key={p.id}>
              <div className="m33-member-info">
                <b>{p.displayName}</b>
                {p.roleTitle && <span className="meta"> · {p.roleTitle}</span>}
                <span className={`m33-pill ${p.role === 'host' ? 'is-host' : p.permission === 'speak' ? 'is-speak' : 'is-readonly'}`}>
                  {p.role === 'host' ? t('房主', 'Host') : permissionLabels[p.permission]}
                </span>
              </div>
              <div className="m33-row">
                {onMentionHuman && (
                  <button
                    type="button"
                    className="rp-link-btn"
                    onClick={() => onMentionHuman(p.displayName)}
                  >
                    @{p.displayName}
                  </button>
                )}
                {isHost && p.role !== 'host' && (
                  <>
                    <button
                      type="button"
                      className={`btn ${p.permission === 'speak' ? 'ghost' : 'primary'} rp-btn-sm`}
                      disabled={busyId === p.id}
                      onClick={() => void handleTogglePermission(p)}
                    >
                      {p.permission === 'speak' ? t('改回旁听', 'Set view-only') : t('放行发言', 'Allow chat')}
                    </button>
                    <button
                      type="button"
                      className="btn ghost rp-btn-sm"
                      disabled={busyId === p.id}
                      onClick={() => void handleKick(p)}
                    >
                      {t('请出', 'Remove')}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {isHost && activeInvites.length > 0 && (
        <div className="m33-section">
          <div className="rp-group-title">
            {isEn ? `Unused invite links (${activeInvites.length})` : `待使用的邀请码（${activeInvites.length}）`}
          </div>
          <div className="m33-list">
            {activeInvites.map((inv) => (
              <div className="m33-member-row" key={inv.id}>
                <span className="meta">
                  {inv.label || t('未命名邀请', 'Invite')} · {inv.tokenPreview} · {permissionLabels[inv.defaultPermission]}
                </span>
                <button
                  type="button"
                  className="rp-link-btn"
                  disabled={busyId === inv.id}
                  onClick={() => void handleRevoke(inv.id)}
                >
                  {t('作废', 'Revoke')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export interface GuestJoinCardProps {
  inviteToken: string;
  onJoined(result: { sessionId: string; participant: RoomParticipant; participantToken: string }): void;
}

export function GuestJoinCard({ inviteToken, onJoined }: GuestJoinCardProps) {
  const { isEn, toggleLocale, t } = useAppPrefs();
  const [displayName, setDisplayName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async () => {
    if (!displayName.trim() || joining) return;
    setJoining(true);
    setError(null);
    try {
      const res = await redeemRoomInvite({
        token: inviteToken,
        displayName: displayName.trim(),
        ...(roleTitle.trim() ? { roleTitle: roleTitle.trim() } : {}),
      });
      sessionStorage.setItem(PARTICIPANT_TOKEN_KEY, res.participantToken);
      sessionStorage.setItem(PARTICIPANT_INFO_KEY, JSON.stringify(res.participant));
      onJoined(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="m33-join-card card" aria-label={t('受邀入房', 'Join discussion room')}>
      <div className="m33-row between">
        <h2 className="m33-panel-title">{t('加入这场讨论', 'Join This Discussion')}</h2>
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
          '写上你的名字即可进入房间。刚进入时默认为只读旁听，房主放行后就能和大家一起 @顾问 聊。',
          'Enter your name to join the room. You start in view-only mode until the host enables chat.',
        )}
      </p>
      {error && <div className="rp-error">{error}</div>}
      <div className="m33-form-col">
        <input
          type="text"
          className="rp-input"
          maxLength={24}
          placeholder={t('怎么称呼你（必填，如：老周）', 'Your name (required, e.g. Alex)')}
          aria-label={t('你的名字', 'Your name')}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <input
          type="text"
          className="rp-input"
          maxLength={24}
          placeholder={t('你的分工或身份（可选，如：负责产品 / 财务）', 'Your role (optional, e.g. Product / Finance)')}
          aria-label={t('你的分工', 'Your role')}
          value={roleTitle}
          onChange={(e) => setRoleTitle(e.target.value)}
        />
        <button
          type="button"
          className="btn primary"
          disabled={!displayName.trim() || joining}
          onClick={() => void handleJoin()}
        >
          {joining ? t('正在进入…', 'Joining...') : t('进入讨论房间', 'Enter room')}
        </button>
      </div>
    </div>
  );
}
