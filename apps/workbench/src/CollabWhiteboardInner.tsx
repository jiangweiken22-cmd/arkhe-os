/**
 * M4.0 多人实时互动白板核心实现（异步懒加载分包，仅在用户打开白板时下载）。
 */
import '@excalidraw/excalidraw/index.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CaptureUpdateAction,
  Excalidraw,
  convertToExcalidrawElements,
  exportToBlob,
  restoreElements,
} from '@excalidraw/excalidraw';
import type {
  Collaborator,
  ExcalidrawImperativeAPI,
  SocketId,
} from '@excalidraw/excalidraw/types';
import * as Y from 'yjs';
import { BILINGUAL_COLLAB_M40 } from '@arkhe/i18n-locales';
import { analyzeWhiteboard } from './collabApi';
import {
  decodeBase64ToUint8,
  encodeUint8ToBase64,
  type CollabAwarenessCursor,
  type CollabConnectionStatus,
  type CollabPeerPresence,
  type CollabWsClient,
} from './collabWsClient';
import { useAppPrefs } from './i18n';
import {
  buildWhiteboardTemplateDrafts,
  canEditWhiteboard,
  extractWhiteboardTextNotes,
  getWhiteboardTemplates,
  readElementsFromYDoc,
  syncElementsToYDoc,
  type WhiteboardSyncElement,
  type WhiteboardTemplateId,
} from './whiteboardTemplates';

export interface CollabWhiteboardInnerProps {
  sessionId: string;
  collabClient: CollabWsClient | null;
  collabStatus: CollabConnectionStatus;
  peers: readonly CollabPeerPresence[];
  readOnly: boolean;
  theme: 'light' | 'dark';
  wide: boolean;
  onToggleWide(): void;
  onClose(): void;
  onAnalyzed?(): void;
  onFallbackDiscuss?(promptText: string): void;
  onNotify?(message: string): void;
}

const STORAGE_PREFIX = 'arkhe.wb.v1.';

function loadLocalDocUpdate(sessionId: string): Uint8Array | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${sessionId}`);
    if (!raw) return null;
    return decodeBase64ToUint8(raw);
  } catch {
    return null;
  }
}

function saveLocalDocUpdate(sessionId: string, doc: Y.Doc): void {
  try {
    const update = Y.encodeStateAsUpdate(doc);
    if (update.byteLength <= 2) return;
    localStorage.setItem(`${STORAGE_PREFIX}${sessionId}`, encodeUint8ToBase64(update));
  } catch {
    /* ignore storage quota */
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return encodeUint8ToBase64(new Uint8Array(buf));
}

export default function CollabWhiteboardInner({
  sessionId,
  collabClient,
  collabStatus,
  peers,
  readOnly,
  theme,
  wide,
  onToggleWide,
  onClose,
  onAnalyzed,
  onFallbackDiscuss,
  onNotify,
}: CollabWhiteboardInnerProps) {
  const { locale, isEn } = useAppPrefs();
  const copy = BILINGUAL_COLLAB_M40[locale]?.whiteboard ?? BILINGUAL_COLLAB_M40['zh-CN'].whiteboard;
  const templates = useMemo(() => getWhiteboardTemplates(locale), [locale]);

  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [lastTemplate, setLastTemplate] = useState<WhiteboardTemplateId | null>(null);
  const [cursors, setCursors] = useState<CollabAwarenessCursor[]>([]);

  const docRef = useRef<Y.Doc | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const applyingRemoteRef = useRef(false);
  const pointerThrottleRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  apiRef.current = api;

  const scheduleLocalSave = useCallback(
    (doc: Y.Doc) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        saveLocalDocUpdate(sessionId, doc);
      }, 600);
    },
    [sessionId],
  );

  // 初始化当前会话的文档并加载本机缓存
  useEffect(() => {
    const doc = new Y.Doc();
    const cached = loadLocalDocUpdate(sessionId);
    if (cached) {
      try {
        Y.applyUpdate(doc, cached, 'local-cache');
      } catch {
        /* ignore corrupt local cache */
      }
    }
    docRef.current = doc;

    const pushDocToScene = () => {
      const currentApi = apiRef.current;
      if (!currentApi) return;
      const rawEls = readElementsFromYDoc(doc);
      if (rawEls.length === 0) return;
      applyingRemoteRef.current = true;
      try {
        const restored = restoreElements(rawEls as unknown as Parameters<typeof restoreElements>[0], null, {
          refreshDimensions: false,
        });
        currentApi.updateScene({
          elements: restored,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      } finally {
        setTimeout(() => {
          applyingRemoteRef.current = false;
        }, 0);
      }
    };

    const onDocUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin === 'remote') {
        pushDocToScene();
        scheduleLocalSave(doc);
      }
    };
    doc.on('update', onDocUpdate);

    return () => {
      doc.off('update', onDocUpdate);
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      saveLocalDocUpdate(sessionId, doc);
      doc.destroy();
      docRef.current = null;
    };
  }, [sessionId, scheduleLocalSave]);

  // Excalidraw API 就绪后回填已有元素
  useEffect(() => {
    if (!api || !docRef.current) return;
    const rawEls = readElementsFromYDoc(docRef.current);
    if (rawEls.length === 0) return;
    applyingRemoteRef.current = true;
    try {
      const restored = restoreElements(rawEls as unknown as Parameters<typeof restoreElements>[0], null, {
        refreshDimensions: false,
      });
      api.updateScene({
        elements: restored,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    } finally {
      setTimeout(() => {
        applyingRemoteRef.current = false;
      }, 0);
    }
  }, [api, sessionId]);

  // 订阅实时增量、光标与在线状态
  useEffect(() => {
    if (!collabClient) return;
    collabClient.sendPresence({ onWhiteboard: true });

    const cachedRemote = collabClient.getLatestYjsSync();
    if (cachedRemote && cachedRemote.byteLength > 2 && docRef.current) {
      try {
        Y.applyUpdate(docRef.current, cachedRemote, 'remote');
      } catch {
        /* ignore malformed initial state */
      }
    }

    const unsubYjs = collabClient.onYjsUpdate((ev) => {
      const doc = docRef.current;
      if (!doc) return;
      try {
        Y.applyUpdate(doc, ev.update, 'remote');
      } catch {
        /* ignore malformed remote frame */
      }
    });

    const unsubAwareness = collabClient.onAwareness((list) => {
      setCursors(list);
      const currentApi = apiRef.current;
      if (!currentApi) return;
      const map = new Map<SocketId, Collaborator>();
      for (const peer of list) {
        map.set(peer.clientId as SocketId, {
          id: peer.peerId,
          socketId: peer.clientId as SocketId,
          username: peer.displayName,
          color: {
            background: `${peer.color}26`,
            stroke: peer.color,
          },
          pointer: peer.cursor
            ? {
                x: peer.cursor.x,
                y: peer.cursor.y,
                tool: 'pointer',
                renderCursor: true,
              }
            : undefined,
        });
      }
      currentApi.updateScene({ collaborators: map });
    });

    const syncOnConnect = (status: CollabConnectionStatus) => {
      if (status !== 'connected') return;
      const doc = docRef.current;
      collabClient.sendPresence({ onWhiteboard: true });
      if (doc) {
        collabClient.requestYjsSync(Y.encodeStateVector(doc));
        if (!readOnly) {
          const full = Y.encodeStateAsUpdate(doc);
          if (full.byteLength > 2) {
            collabClient.sendYjsUpdate(full);
          }
        }
      }
    };

    const unsubStatus = collabClient.onStatus(syncOnConnect);
    if (collabClient.getStatus() === 'connected') {
      syncOnConnect('connected');
    }

    return () => {
      unsubYjs();
      unsubAwareness();
      unsubStatus();
      collabClient.sendAwareness(null);
      collabClient.sendPresence({ onWhiteboard: false });
    };
  }, [collabClient, readOnly]);

  const handleSceneChange = useCallback(
    (elements: readonly WhiteboardSyncElement[]) => {
      if (applyingRemoteRef.current || !canEditWhiteboard(readOnly)) return;
      const doc = docRef.current;
      if (!doc) return;
      const delta = syncElementsToYDoc(doc, elements, readOnly, 'local');
      if (delta) {
        collabClient?.sendYjsUpdate(delta);
        scheduleLocalSave(doc);
      }
    },
    [collabClient, readOnly, scheduleLocalSave],
  );

  const handlePointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number } }) => {
      if (!collabClient) return;
      const now = Date.now();
      if (now - pointerThrottleRef.current < 60) return;
      pointerThrottleRef.current = now;
      collabClient.sendAwareness({ x: payload.pointer.x, y: payload.pointer.y });
    },
    [collabClient],
  );

  const handleInsertTemplate = useCallback(
    (templateId: WhiteboardTemplateId) => {
      if (!canEditWhiteboard(readOnly) || !apiRef.current || !docRef.current) return;
      const currentApi = apiRef.current;
      const existing = currentApi.getSceneElements();
      let maxBottom = 20;
      for (const el of existing) {
        if (el.isDeleted) continue;
        const bottom = (el.y ?? 0) + (el.height ?? 0);
        if (bottom > maxBottom) maxBottom = bottom;
      }
      const offsetY = existing.some((e) => !e.isDeleted) ? Math.round(maxBottom + 64) : 40;
      const seed = Date.now().toString(36).slice(-4);
      const drafts = buildWhiteboardTemplateDrafts(templateId, locale, 40, offsetY, seed);
      const converted = convertToExcalidrawElements(
        drafts as unknown as Parameters<typeof convertToExcalidrawElements>[0],
        { regenerateIds: true },
      );
      const merged = [...existing, ...converted];
      currentApi.updateScene({ elements: merged });
      currentApi.scrollToContent(converted, {
        fitToViewport: true,
        viewportZoomFactor: 0.72,
        animate: false,
      });
      // Push content below the floating top Excalidraw toolbar after viewport settlement
      setTimeout(() => {
        const apiNow = apiRef.current;
        if (!apiNow) return;
        const st = apiNow.getAppState();
        if (typeof st.scrollY === 'number') {
          apiNow.updateScene({
            appState: { scrollY: st.scrollY + 86 },
          });
        }
      }, 60);

      const delta = syncElementsToYDoc(
        docRef.current,
        merged as unknown as WhiteboardSyncElement[],
        readOnly,
        'local',
      );
      if (delta) {
        collabClient?.sendYjsUpdate(delta);
        scheduleLocalSave(docRef.current);
      }
      setLastTemplate(templateId);
      onNotify?.(copy.templateInsertedToast);
    },
    [collabClient, copy.templateInsertedToast, locale, onNotify, readOnly, scheduleLocalSave],
  );

  const handleAskAdvisors = useCallback(async () => {
    const currentApi = apiRef.current;
    if (!currentApi || analyzing) return;
    const rawElements = currentApi.getSceneElements().filter((el) => !el.isDeleted);
    const textNotes = extractWhiteboardTextNotes(rawElements as unknown as WhiteboardSyncElement[]);
    if (rawElements.length === 0 && textNotes.length === 0) {
      onNotify?.(copy.emptyBoardHint);
      return;
    }

    setAnalyzing(true);
    try {
      let snapshotPngBase64: string | null = null;
      try {
        const blob = await exportToBlob({
          elements: rawElements,
          appState: {
            ...currentApi.getAppState(),
            exportWithDarkMode: theme === 'dark',
            exportBackground: true,
          },
          files: currentApi.getFiles(),
          mimeType: 'image/png',
          exportPadding: 16,
        });
        snapshotPngBase64 = await blobToBase64(blob);
      } catch {
        snapshotPngBase64 = null;
      }

      const imageDataUrl = snapshotPngBase64 ? `data:image/png;base64,${snapshotPngBase64}` : undefined;
      const noteSummary = lastTemplate
        ? isEn
          ? `Shared whiteboard (${rawElements.length} items, template: ${lastTemplate})`
          : `协同白板（共 ${rawElements.length} 个图形/便签，含模板）`
        : isEn
          ? `Shared whiteboard (${rawElements.length} items)`
          : `协同白板（共 ${rawElements.length} 个图形/便签）`;

      await analyzeWhiteboard(sessionId, {
        textElements: textNotes,
        noteSummary,
        ...(imageDataUrl ? { imageDataUrl } : {}),
        triggerAdvisors: true,
        locale,
      });
      onNotify?.(copy.analyzedToast);
      onAnalyzed?.();
    } catch {
      const noteLines = textNotes.slice(0, 18).map((line, i) => `${i + 1}. ${line}`).join('\n');
      const fallbackPrompt = isEn
        ? `Please review our shared whiteboard (${rawElements.length} items):\n${noteLines || '(Sketch without text labels)'}\nPoint out the biggest gap and the cheapest first test.`
        : `请帮我们看看刚刚一起画的白板（共 ${rawElements.length} 个图形/便签）：\n${noteLines || '（以示意图为主，暂未写文字便签）'}\n请挑出最容易漏掉的坑和最省钱的第一步试水做法。`;
      if (onFallbackDiscuss) {
        onFallbackDiscuss(fallbackPrompt);
        onNotify?.(copy.analyzeFallbackToast);
      }
    } finally {
      setAnalyzing(false);
    }
  }, [
    analyzing,
    copy.analyzeFallbackToast,
    copy.analyzedToast,
    copy.emptyBoardHint,
    isEn,
    lastTemplate,
    locale,
    onAnalyzed,
    onFallbackDiscuss,
    onNotify,
    sessionId,
    theme,
  ]);

  const activePeers = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; color: string }>();
    for (const p of peers) {
      byId.set(p.peerId, { id: p.peerId, name: p.displayName, color: p.color });
    }
    for (const c of cursors) {
      if (!byId.has(c.peerId)) {
        byId.set(c.peerId, { id: c.peerId, name: c.displayName, color: c.color });
      }
    }
    return [...byId.values()];
  }, [peers, cursors]);

  const statusBadge =
    collabStatus === 'connected'
      ? copy.liveBadge
      : collabStatus === 'reconnecting'
        ? copy.reconnectingBadge
        : copy.offlineBadge;

  return (
    <div className="wb-inner" data-read-only={readOnly ? 'true' : 'false'}>
      <header className="wb-toolbar">
        <div className="wb-toolbar-left">
          <strong className="wb-title">{copy.title}</strong>
          <span className={`wb-sync-pill is-${collabStatus}`}>{statusBadge}</span>
          {activePeers.length > 0 && (
            <div className="wb-peer-avatars" aria-label={`${activePeers.length} ${copy.onlineLabel}`}>
              {activePeers.slice(0, 6).map((p) => (
                <span
                  key={p.id}
                  className="wb-avatar-pill"
                  style={{ borderColor: p.color, color: p.color }}
                  title={p.name}
                >
                  <span className="wb-avatar-dot" style={{ background: p.color }} />
                  <span>{p.name.slice(0, 6)}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="wb-toolbar-right">
          <button
            type="button"
            className="btn primary rp-btn-sm wb-ask-btn"
            disabled={analyzing || readOnly}
            onClick={() => void handleAskAdvisors()}
          >
            {analyzing ? copy.askingAdvisors : copy.askAdvisors}
          </button>
          <button
            type="button"
            className="btn ghost rp-btn-sm"
            onClick={onToggleWide}
          >
            {wide ? copy.collapse : copy.expand}
          </button>
          <button
            type="button"
            className="btn ghost rp-btn-sm"
            onClick={onClose}
          >
            {copy.close}
          </button>
        </div>
      </header>

      {readOnly ? (
        <div className="wb-readonly-banner" role="status" data-wb-readonly="true">
          {copy.readOnlyBanner}
        </div>
      ) : (
        <div className="wb-template-bar" role="group" aria-label={copy.templatesLabel}>
          <span className="wb-template-label">{copy.templatesLabel}</span>
          {templates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="wb-template-chip"
              title={tpl.subtitle}
              onClick={() => handleInsertTemplate(tpl.id)}
            >
              + {tpl.title}
            </button>
          ))}
        </div>
      )}

      <div className="wb-stage">
        <Excalidraw
          excalidrawAPI={(nextApi) => setApi(nextApi)}
          theme={theme}
          langCode={locale === 'en-US' ? 'en' : 'zh-CN'}
          viewModeEnabled={readOnly}
          isCollaborating={collabStatus === 'connected' || activePeers.length > 1}
          onChange={(els) => handleSceneChange(els as unknown as WhiteboardSyncElement[])}
          onPointerUpdate={(payload) => handlePointerUpdate(payload)}
          UIOptions={{
            canvasActions: {
              loadScene: false,
              saveToActiveFile: false,
              export: { saveFileToDisk: true },
              toggleTheme: false,
            },
          }}
        />
      </div>
    </div>
  );
}
