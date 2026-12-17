/**
 * M3.3 邀请真人一起聊面板（InvitePanel）与来宾入房卡片（GuestJoinCard）。
 *
 * 合流挂载点与 Props 契约：
 * - InvitePanel：挂在顶栏「拉人一起聊」弹层或右侧抽屉内；传 sessionId 与可选 onRoomChanged 回调即可独立工作。
 * - GuestJoinCard：当页面地址 hash 含 `#join=<token>&s=<id>` 或 `#j=<token>` 时全屏/弹窗挂载，
 *   完成一次性令牌核销后把来宾凭证存入 sessionStorage 并回调 onJoined({ sessionId, participant, participantToken })。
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

export interface InvitePanelProps {
  sessionId: string;
  /** 可选外部已缓存的房间状态 */
  initialRoom?: RoomStateSnapshot | null;
  /** 房间参与者或权限变化时通知宿主刷新 */
  onRoomChanged?(room: RoomStateSnapshot): void;
  /** 可选：点击「@他」时把 `@姓名 ` 插入输入框 */
  onMentionHuman?(displayName: string): void;
  /** 可选关闭按钮回调（用作顶栏弹层时） */
  onClose?(): void;
}

const PERMISSION_LABELS: Record<RoomParticipantPermission, string> = {
  read_only: '只读旁听',
  speak: '可发言',
};

export function InvitePanel({
  sessionId,
  initialRoom = null,
  onRoomChanged,
  onMentionHuman,
  onClose,
}: InvitePanelProps) {
  const [room, setRoom] = useState<RoomStateSnapshot | null>(initialRoom);
  const [loading, setLoading] = useState(!initialRoom);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState('');
  const [latestInvite, setLatestInvite] = useState<(RoomInviteCreated & { qrSvg: string }) | null>(null);
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <section className="m33-panel m33-invite-panel" aria-label="拉真人进房一起聊">
      <header className="m33-panel-head">
        <div>
          <h3 className="m33-panel-title">拉真人进房一起聊</h3>
          <p className="m33-panel-sub">
            同一局域网扫码或点短链即进房；新进来的来宾默认只能看，需你点“放行发言”才能说话，且永远看不到你的私密定心话
          </p>
        </div>
        <div className="m33-panel-head-actions">
          <button type="button" className="btn ghost rp-btn-sm" onClick={() => void refresh()} disabled={loading}>
            刷新
          </button>
          {onClose && (
            <button type="button" className="btn ghost rp-btn-sm" onClick={onClose}>
              收起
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
              placeholder="备注来宾称呼（可选，如：技术合伙人）"
              aria-label="来宾备注称呼"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <button
              type="button"
              className="btn primary rp-btn-sm"
              disabled={creating}
              onClick={() => void handleCreateInvite()}
            >
              {creating ? '生成中…' : '生成一次性入房链接'}
            </button>
          </div>
          <div className="meta">
            仅限当前局域网（{room?.lanIp ?? '本机局域网'}），每条链接用过一次立即失效，15 分钟自动过期
          </div>

          {latestInvite && (
            <div className="m33-qr-box">
              <img
                className="m33-qr-img"
                alt="局域网一次性入房二维码"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(latestInvite.qrSvg)}`}
              />
              <div className="m33-qr-info">
                <div className="m33-qr-label">
                  一次性入房短链{latestInvite.label ? ` · ${latestInvite.label}` : ''}
                </div>
                <code className="m33-url-code">{latestInvite.shortUrl}</code>
                <div className="m33-row">
                  <button
                    type="button"
                    className="btn primary rp-btn-sm"
                    onClick={() => handleCopy(latestInvite.shortUrl)}
                  >
                    {copied ? '已复制链接' : '一键复制短链'}
                  </button>
                  <button
                    type="button"
                    className="btn ghost rp-btn-sm"
                    onClick={() => void handleRevoke(latestInvite.id)}
                  >
                    立刻作废
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="m33-section">
        <div className="rp-group-title">当前在场真人（{participants.length} 人）</div>
        <div className="m33-list">
          {participants.map((p) => (
            <div className="m33-member-row" key={p.id}>
              <div className="m33-member-info">
                <b>{p.displayName}</b>
                {p.roleTitle && <span className="meta"> · {p.roleTitle}</span>}
                <span className={`m33-pill ${p.role === 'host' ? 'is-host' : p.permission === 'speak' ? 'is-speak' : 'is-readonly'}`}>
                  {p.role === 'host' ? '房主' : PERMISSION_LABELS[p.permission]}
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
                      {p.permission === 'speak' ? '改回旁听' : '放行发言'}
                    </button>
                    <button
                      type="button"
                      className="btn ghost rp-btn-sm"
                      disabled={busyId === p.id}
                      onClick={() => void handleKick(p)}
                    >
                      请出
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
          <div className="rp-group-title">待使用的邀请码（{activeInvites.length}）</div>
          <div className="m33-list">
            {activeInvites.map((inv) => (
              <div className="m33-member-row" key={inv.id}>
                <span className="meta">
                  {inv.label || '未命名邀请'} · {inv.tokenPreview} · 默认{PERMISSION_LABELS[inv.defaultPermission]}
                </span>
                <button
                  type="button"
                  className="rp-link-btn"
                  disabled={busyId === inv.id}
                  onClick={() => void handleRevoke(inv.id)}
                >
                  作废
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
    <div className="m33-join-card card" aria-label="局域网受邀入房">
      <h2 className="m33-panel-title">加入这场局域网讨论</h2>
      <p className="m33-panel-sub">
        写上你的名字即可进入房间。刚进入时默认为只读旁听，房主放行后就能和大家一起 @顾问 聊。
      </p>
      {error && <div className="rp-error">{error}</div>}
      <div className="m33-form-col">
        <input
          type="text"
          className="rp-input"
          maxLength={24}
          placeholder="怎么称呼你（必填，如：老周）"
          aria-label="你的名字"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <input
          type="text"
          className="rp-input"
          maxLength={24}
          placeholder="你的分工或身份（可选，如：负责产品 / 财务）"
          aria-label="你的分工"
          value={roleTitle}
          onChange={(e) => setRoleTitle(e.target.value)}
        />
        <button
          type="button"
          className="btn primary"
          disabled={!displayName.trim() || joining}
          onClick={() => void handleJoin()}
        >
          {joining ? '正在进入…' : '进入讨论房间'}
        </button>
      </div>
    </div>
  );
}
