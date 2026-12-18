/**
 * M4.0 房间真人语音开会与屏幕共享条（原生点对点多人 Mesh，2–8 人开箱即用，零第三方服务器依赖）。
 * 浏览器拒绝麦克风或环境不支持时友好降级，绝不抛未捕获异常。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BILINGUAL_COLLAB_M40 } from '@arkhe/i18n-locales';
import { getRtcConfig } from './collabApi';
import {
  pickPeerColor,
  type CollabPeerPresence,
  type CollabWsClient,
  type RtcSignalMessage,
} from './collabWsClient';
import { useAppPrefs } from './i18n';

export interface VoiceMeetingBarProps {
  sessionId: string;
  collabClient: CollabWsClient | null;
  peers: readonly CollabPeerPresence[];
  selfPeer: {
    id: string;
    name: string;
    color: string;
  };
}

interface RemoteMediaState {
  peerId: string;
  displayName: string;
  color: string;
  joined: boolean;
  muted: boolean;
  sharingScreen: boolean;
  speaking: boolean;
  audioStream: MediaStream | null;
  screenStream: MediaStream | null;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function RemoteAudioElement({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {
      /* autoplay blocked until user gesture; ignore gracefully */
    });
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline style={{ display: 'none' }} />;
}

function ScreenVideoElement({ stream, muted }: { stream: MediaStream; muted: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {
      /* ignore autoplay restriction */
    });
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className="voice-screen-video" />;
}

export function VoiceMeetingBar({
  sessionId,
  collabClient,
  peers,
  selfPeer,
}: VoiceMeetingBarProps) {
  const { locale } = useAppPrefs();
  const copy = BILINGUAL_COLLAB_M40[locale]?.voice ?? BILINGUAL_COLLAB_M40['zh-CN'].voice;

  const [expanded, setExpanded] = useState(false);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [screenExpanded, setScreenExpanded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteStates, setRemoteStates] = useState<Record<string, RemoteMediaState>>({});

  const localAudioRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const pcMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const screenSendersRef = useRef<Map<string, RTCRtpSender>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rtcConfigRef = useRef<RTCConfiguration>(RTC_CONFIG);

  // 拉取服务端 ICE / 语音房间配置（含可选自定义 TURN/STUN，离线时自动回退默认 STUN）
  useEffect(() => {
    let alive = true;
    void getRtcConfig(sessionId)
      .then((cfg) => {
        if (!alive) return;
        if (Array.isArray(cfg.iceServers) && cfg.iceServers.length > 0) {
          rtcConfigRef.current = { iceServers: cfg.iceServers as RTCIceServer[] };
        }
      })
      .catch(() => {
        rtcConfigRef.current = RTC_CONFIG;
      });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  const joinedRef = useRef(joined);
  const mutedRef = useRef(muted);
  const sharingRef = useRef(sharingScreen);
  const speakingRef = useRef(speaking);
  joinedRef.current = joined;
  mutedRef.current = muted;
  sharingRef.current = sharingScreen;
  speakingRef.current = speaking;

  const broadcastState = useCallback(
    (next: { joined: boolean; muted: boolean; sharingScreen: boolean; speaking: boolean }) => {
      collabClient?.sendRtcState(next);
    },
    [collabClient],
  );

  const stopAudioMeter = useCallback(() => {
    if (meterTimerRef.current) {
      clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setSpeaking(false);
  }, []);

  const startAudioMeter = useCallback(
    (stream: MediaStream) => {
      stopAudioMeter();
      try {
        const AudioCtx =
          globalThis.AudioContext ??
          (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        audioCtxRef.current = ctx;

        meterTimerRef.current = setInterval(() => {
          if (mutedRef.current || !joinedRef.current) {
            if (speakingRef.current) {
              setSpeaking(false);
              broadcastState({
                joined: joinedRef.current,
                muted: mutedRef.current,
                sharingScreen: sharingRef.current,
                speaking: false,
              });
            }
            return;
          }
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          const nowSpeaking = avg > 18;
          if (nowSpeaking !== speakingRef.current) {
            setSpeaking(nowSpeaking);
            broadcastState({
              joined: joinedRef.current,
              muted: mutedRef.current,
              sharingScreen: sharingRef.current,
              speaking: nowSpeaking,
            });
          }
        }, 180);
      } catch {
        /* 音频电平检测不可用时静默降级 */
      }
    },
    [broadcastState, stopAudioMeter],
  );

  const closePeerConnection = useCallback((remoteId: string) => {
    const pc = pcMapRef.current.get(remoteId);
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {
        /* ignore */
      }
      pcMapRef.current.delete(remoteId);
    }
    screenSendersRef.current.delete(remoteId);
    setRemoteStates((prev) => {
      const existing = prev[remoteId];
      if (!existing) return prev;
      return {
        ...prev,
        [remoteId]: {
          ...existing,
          audioStream: null,
          screenStream: null,
        },
      };
    });
  }, []);

  const ensurePeerConnection = useCallback(
    (remoteId: string, remoteName?: string, remoteColor?: string): RTCPeerConnection | null => {
      const existing = pcMapRef.current.get(remoteId);
      if (existing && existing.signalingState !== 'closed') return existing;
      if (typeof RTCPeerConnection === 'undefined') return null;

      let pc: RTCPeerConnection;
      try {
        pc = new RTCPeerConnection(rtcConfigRef.current);
      } catch {
        return null;
      }
      pcMapRef.current.set(remoteId, pc);

      // 挂载本地麦克风轨道
      if (localAudioRef.current) {
        for (const track of localAudioRef.current.getAudioTracks()) {
          try {
            pc.addTrack(track, localAudioRef.current);
          } catch {
            /* ignore duplicate track */
          }
        }
      }
      // 挂载本地屏幕共享轨道
      if (localScreenRef.current) {
        const videoTrack = localScreenRef.current.getVideoTracks()[0];
        if (videoTrack) {
          try {
            const sender = pc.addTrack(videoTrack, localScreenRef.current);
            screenSendersRef.current.set(remoteId, sender);
          } catch {
            /* ignore */
          }
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          collabClient?.sendRtcIce(remoteId, ev.candidate.toJSON());
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        const isVideo = ev.track.kind === 'video';
        setRemoteStates((prev) => {
          const cur = prev[remoteId] ?? {
            peerId: remoteId,
            displayName: remoteName ?? remoteId,
            color: remoteColor ?? pickPeerColor(remoteId),
            joined: true,
            muted: false,
            sharingScreen: isVideo,
            speaking: false,
            audioStream: null,
            screenStream: null,
          };
          return {
            ...prev,
            [remoteId]: {
              ...cur,
              ...(isVideo
                ? { screenStream: stream, sharingScreen: true }
                : { audioStream: stream }),
            },
          };
        });
        ev.track.onended = () => {
          if (isVideo) {
            setRemoteStates((prev) => {
              const cur = prev[remoteId];
              if (!cur) return prev;
              return {
                ...prev,
                [remoteId]: { ...cur, screenStream: null, sharingScreen: false },
              };
            });
          }
        };
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeerConnection(remoteId);
        }
      };

      return pc;
    },
    [closePeerConnection, collabClient],
  );

  const negotiateWithPeer = useCallback(
    async (remoteId: string, remoteName?: string, remoteColor?: string) => {
      const pc = ensurePeerConnection(remoteId, remoteName, remoteColor);
      if (!pc) return;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        collabClient?.sendRtcOffer(remoteId, offer);
      } catch {
        /* 协商失败时静默保持当前状态 */
      }
    },
    [collabClient, ensurePeerConnection],
  );

  const stopScreenShare = useCallback(() => {
    const stream = localScreenRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      localScreenRef.current = null;
    }
    for (const [remoteId, sender] of screenSendersRef.current.entries()) {
      const pc = pcMapRef.current.get(remoteId);
      if (pc && pc.signalingState !== 'closed') {
        try {
          pc.removeTrack(sender);
          void negotiateWithPeer(remoteId);
        } catch {
          /* ignore */
        }
      }
    }
    screenSendersRef.current.clear();
    setLocalScreenStream(null);
    setSharingScreen(false);
    setScreenExpanded(false);
    broadcastState({
      joined: joinedRef.current,
      muted: mutedRef.current,
      sharingScreen: false,
      speaking: speakingRef.current,
    });
  }, [broadcastState, negotiateWithPeer]);

  const leaveCall = useCallback(() => {
    stopAudioMeter();
    stopScreenShare();
    if (localAudioRef.current) {
      for (const track of localAudioRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      localAudioRef.current = null;
    }
    for (const remoteId of [...pcMapRef.current.keys()]) {
      closePeerConnection(remoteId);
    }
    setJoined(false);
    setMuted(false);
    setSpeaking(false);
    collabClient?.sendRtcLeave();
    broadcastState({ joined: false, muted: false, sharingScreen: false, speaking: false });
  }, [broadcastState, closePeerConnection, collabClient, stopAudioMeter, stopScreenShare]);

  // 会话切换或卸载时彻底清理媒体轨道与连接
  useEffect(() => {
    return () => {
      leaveCall();
      setRemoteStates({});
      setNotice(null);
      setExpanded(false);
    };
  }, [sessionId, leaveCall]);

  // 订阅房间语音与屏幕共享信令
  useEffect(() => {
    if (!collabClient) return;
    const unsub = collabClient.onRtcSignal((msg: RtcSignalMessage) => {
      if (msg.type === 'rtc.state') {
        if (msg.from === selfPeer.id) return;
        setRemoteStates((prev) => {
          const cur = prev[msg.from];
          if (!msg.joined && !msg.sharingScreen) {
            const copyMap = { ...prev };
            delete copyMap[msg.from];
            return copyMap;
          }
          return {
            ...prev,
            [msg.from]: {
              peerId: msg.from,
              displayName: msg.displayName || cur?.displayName || msg.from,
              color: msg.color || cur?.color || pickPeerColor(msg.from),
              joined: msg.joined,
              muted: msg.muted,
              sharingScreen: msg.sharingScreen,
              speaking: msg.speaking,
              audioStream: cur?.audioStream ?? null,
              screenStream: msg.sharingScreen ? cur?.screenStream ?? null : null,
            },
          };
        });
        if (!msg.joined && !msg.sharingScreen) {
          closePeerConnection(msg.from);
          return;
        }
        // 确定性发起方判定：避免两端同时发 offer 碰撞
        if (joinedRef.current && selfPeer.id < msg.from && !pcMapRef.current.has(msg.from)) {
          void negotiateWithPeer(msg.from, msg.displayName, msg.color);
        }
        return;
      }

      if (msg.to !== selfPeer.id || msg.from === selfPeer.id) return;

      if (msg.type === 'rtc.offer') {
        const pc = ensurePeerConnection(msg.from, msg.fromName);
        if (!pc) return;
        void (async () => {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            collabClient.sendRtcAnswer(msg.from, answer);
          } catch {
            /* ignore signaling race */
          }
        })();
        return;
      }

      if (msg.type === 'rtc.answer') {
        const pc = pcMapRef.current.get(msg.from);
        if (!pc) return;
        void pc.setRemoteDescription(new RTCSessionDescription(msg.sdp)).catch(() => {});
        return;
      }

      if (msg.type === 'rtc.ice') {
        const pc = pcMapRef.current.get(msg.from);
        if (!pc) return;
        void pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      }
    });

    return () => unsub();
  }, [closePeerConnection, collabClient, ensurePeerConnection, negotiateWithPeer, selfPeer.id]);

  // 同步 presence 中已在麦的成员
  useEffect(() => {
    setRemoteStates((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const p of peers) {
        if (p.peerId === selfPeer.id) continue;
        if (p.inVoice || p.sharingScreen) {
          const cur = next[p.peerId];
          if (
            !cur ||
            cur.displayName !== p.displayName ||
            cur.muted !== Boolean(p.muted) ||
            cur.speaking !== Boolean(p.speaking) ||
            cur.sharingScreen !== Boolean(p.sharingScreen)
          ) {
            next[p.peerId] = {
              peerId: p.peerId,
              displayName: p.displayName,
              color: p.color,
              joined: Boolean(p.inVoice),
              muted: Boolean(p.muted),
              sharingScreen: Boolean(p.sharingScreen),
              speaking: Boolean(p.speaking),
              audioStream: cur?.audioStream ?? null,
              screenStream: p.sharingScreen ? cur?.screenStream ?? null : null,
            };
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [peers, selfPeer.id]);

  const handleJoinCall = async () => {
    setNotice(null);
    const media = globalThis.navigator?.mediaDevices;
    if (typeof RTCPeerConnection === 'undefined' || !media?.getUserMedia) {
      setNotice(copy.micDeniedNotice);
      return;
    }

    try {
      const stream = await media.getUserMedia({ audio: true, video: false });
      localAudioRef.current = stream;
      setJoined(true);
      setMuted(false);
      startAudioMeter(stream);
      collabClient?.sendRtcJoin({ muted: false, screenSharing: sharingRef.current });
      broadcastState({ joined: true, muted: false, sharingScreen: sharingRef.current, speaking: false });

      // 向已在麦的同房成员建立连接
      for (const remote of Object.values(remoteStates)) {
        if ((remote.joined || remote.sharingScreen) && selfPeer.id < remote.peerId) {
          void negotiateWithPeer(remote.peerId, remote.displayName, remote.color);
        }
      }
    } catch {
      setNotice(copy.micDeniedNotice);
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (localAudioRef.current) {
      for (const track of localAudioRef.current.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
    }
    if (nextMuted) setSpeaking(false);
    broadcastState({
      joined,
      muted: nextMuted,
      sharingScreen,
      speaking: nextMuted ? false : speaking,
    });
  };

  const handleToggleScreenShare = async () => {
    setNotice(null);
    if (sharingScreen) {
      stopScreenShare();
      return;
    }
    const media = globalThis.navigator?.mediaDevices;
    if (typeof RTCPeerConnection === 'undefined' || !media?.getDisplayMedia) {
      setNotice(copy.screenDeniedNotice);
      return;
    }

    try {
      const stream = await media.getDisplayMedia({ video: true, audio: false });
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        setNotice(copy.screenDeniedNotice);
        return;
      }
      localScreenRef.current = stream;
      setLocalScreenStream(stream);
      setSharingScreen(true);

      videoTrack.onended = () => {
        stopScreenShare();
      };

      // 把共享画面轨道推给已连上的每位同房成员
      const peerIds = new Set<string>([
        ...pcMapRef.current.keys(),
        ...Object.keys(remoteStates),
      ]);
      for (const remoteId of peerIds) {
        if (remoteId === selfPeer.id) continue;
        const pc = ensurePeerConnection(remoteId);
        if (!pc) continue;
        try {
          const sender = pc.addTrack(videoTrack, stream);
          screenSendersRef.current.set(remoteId, sender);
          void negotiateWithPeer(remoteId);
        } catch {
          /* ignore */
        }
      }

      broadcastState({
        joined: joinedRef.current,
        muted: mutedRef.current,
        sharingScreen: true,
        speaking: speakingRef.current,
      });
    } catch {
      setNotice(copy.screenDeniedNotice);
    }
  };

  const voiceParticipants = useMemo(() => {
    const byId = new Map<
      string,
      {
        id: string;
        name: string;
        color: string;
        muted: boolean;
        speaking: boolean;
        sharingScreen: boolean;
        isSelf: boolean;
      }
    >();
    if (joined || sharingScreen) {
      byId.set(selfPeer.id, {
        id: selfPeer.id,
        name: selfPeer.name,
        color: selfPeer.color,
        muted,
        speaking,
        sharingScreen,
        isSelf: true,
      });
    }
    for (const p of peers) {
      if (p.peerId === selfPeer.id || (!p.inVoice && !p.sharingScreen)) continue;
      byId.set(p.peerId, {
        id: p.peerId,
        name: p.displayName,
        color: p.color,
        muted: Boolean(p.muted),
        speaking: Boolean(p.speaking),
        sharingScreen: Boolean(p.sharingScreen),
        isSelf: false,
      });
    }
    for (const remote of Object.values(remoteStates)) {
      if (remote.peerId === selfPeer.id || (!remote.joined && !remote.sharingScreen)) continue;
      byId.set(remote.peerId, {
        id: remote.peerId,
        name: remote.displayName,
        color: remote.color,
        muted: remote.muted,
        speaking: remote.speaking,
        sharingScreen: remote.sharingScreen,
        isSelf: false,
      });
    }
    return [...byId.values()];
  }, [joined, muted, peers, remoteStates, selfPeer, sharingScreen, speaking]);

  const activeScreen = useMemo(() => {
    if (localScreenStream) {
      return { stream: localScreenStream, owner: selfPeer.name, isLocal: true };
    }
    for (const remote of Object.values(remoteStates)) {
      if (remote.screenStream) {
        return { stream: remote.screenStream, owner: remote.displayName, isLocal: false };
      }
    }
    return null;
  }, [localScreenStream, remoteStates, selfPeer.name]);

  const inCallCount = voiceParticipants.length;

  return (
    <div className="voice-bar-wrap" data-voice-joined={joined ? 'true' : 'false'}>
      {/* 隐藏的远端语音播放节点 */}
      {Object.values(remoteStates).map((r) =>
        r.audioStream ? <RemoteAudioElement key={r.peerId} stream={r.audioStream} /> : null,
      )}

      <div className="voice-pill-row">
        <button
          type="button"
          className={`voice-capsule${joined || inCallCount > 0 ? ' is-live' : ''}${expanded ? ' is-open' : ''}`}
          aria-expanded={expanded}
          data-voice-trigger="true"
          onClick={() => setExpanded((v) => !v)}
        >
          <span className={`voice-dot${joined || inCallCount > 0 ? ' live' : ''}`} aria-hidden="true" />
          <span>{copy.pillLabel}</span>
          {inCallCount > 0 && (
            <span className="voice-count num">
              · {inCallCount} {copy.inCallLabel}
            </span>
          )}
        </button>

        {voiceParticipants.length > 0 && (
          <div className="voice-avatar-strip" aria-label={copy.pillLabel}>
            {voiceParticipants.slice(0, 5).map((p) => (
              <span
                key={p.id}
                className={`voice-avatar-chip${p.speaking ? ' is-speaking' : ''}${p.muted ? ' is-muted' : ''}`}
                style={{ borderColor: p.speaking ? 'var(--v-go)' : p.color }}
                title={p.speaking ? `${p.name} · ${copy.speakingLabel}` : p.name}
              >
                <span className="voice-avatar-initial" style={{ background: p.color }}>
                  {p.name.slice(0, 1)}
                </span>
                <span className="voice-avatar-name">{p.name.slice(0, 6)}</span>
                {p.muted && <span className="voice-muted-tag">{copy.mutedBadge}</span>}
              </span>
            ))}
          </div>
        )}
      </div>

      {expanded && (
        <div className="voice-drawer" role="region" aria-label={copy.pillLabel}>
          <div className="voice-controls">
            {!joined ? (
              <button
                type="button"
                className="btn primary rp-btn-sm"
                onClick={() => void handleJoinCall()}
              >
                {copy.joinCall}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={`btn ghost rp-btn-sm${muted ? ' voice-btn-muted' : ''}`}
                  onClick={handleToggleMute}
                >
                  {muted ? copy.unmute : copy.mute}
                </button>
                <button
                  type="button"
                  className="btn ghost rp-btn-sm voice-btn-leave"
                  onClick={leaveCall}
                >
                  {copy.leaveCall}
                </button>
              </>
            )}

            <button
              type="button"
              className={`btn ghost rp-btn-sm${sharingScreen ? ' voice-btn-sharing' : ''}`}
              onClick={() => void handleToggleScreenShare()}
            >
              {sharingScreen ? copy.stopSharing : copy.shareScreen}
            </button>
          </div>

          {!notice && !joined && !sharingScreen && (
            <p className="voice-hint">{copy.readyHint}</p>
          )}

          {notice && (
            <div className="voice-notice" role="status" data-voice-notice="true">
              {notice}
            </div>
          )}
        </div>
      )}

      {activeScreen && (
        <div
          className={`voice-screen-preview${screenExpanded ? ' is-expanded' : ''}`}
          role="region"
          aria-label={copy.screenPreviewTitle}
        >
          <div className="voice-screen-head">
            <span>
              {copy.screenPreviewTitle} · {activeScreen.owner}
            </span>
            <div className="voice-screen-actions">
              <button
                type="button"
                className="btn ghost rp-btn-sm"
                onClick={() => setScreenExpanded((v) => !v)}
              >
                {screenExpanded ? copy.shrinkPreview : copy.expandPreview}
              </button>
              {activeScreen.isLocal && (
                <button
                  type="button"
                  className="btn ghost rp-btn-sm"
                  onClick={stopScreenShare}
                >
                  {copy.stopSharing}
                </button>
              )}
            </div>
          </div>
          <ScreenVideoElement stream={activeScreen.stream} muted={activeScreen.isLocal} />
        </div>
      )}
    </div>
  );
}
