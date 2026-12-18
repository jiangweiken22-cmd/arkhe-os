/**
 * M4.0 多人协同白板壳层：严格通过 React.lazy 异步加载核心白板分包，首屏空态零加载。
 */
import { Suspense, lazy } from 'react';
import { BILINGUAL_COLLAB_M40 } from '@arkhe/i18n-locales';
import type { CollabConnectionStatus, CollabPeerPresence, CollabWsClient } from './collabWsClient';
import { useAppPrefs } from './i18n';

const CollabWhiteboardInner = lazy(() => import('./CollabWhiteboardInner'));

export interface CollabWhiteboardPanelProps {
  open: boolean;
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

export function CollabWhiteboardPanel({
  open,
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
}: CollabWhiteboardPanelProps) {
  const { locale } = useAppPrefs();
  const copy = BILINGUAL_COLLAB_M40[locale]?.whiteboard ?? BILINGUAL_COLLAB_M40['zh-CN'].whiteboard;

  if (!open) return null;

  return (
    <section
      className={`wb-shell${wide ? ' is-wide' : ''}`}
      aria-label={copy.title}
      data-whiteboard-open="true"
    >
      <Suspense
        fallback={
          <div className="wb-loading" role="status">
            <span className="wb-loading-dot" aria-hidden="true" />
            <span>{copy.loading}</span>
          </div>
        }
      >
        <CollabWhiteboardInner
          sessionId={sessionId}
          collabClient={collabClient}
          collabStatus={collabStatus}
          peers={peers}
          readOnly={readOnly}
          theme={theme}
          wide={wide}
          onToggleWide={onToggleWide}
          onClose={onClose}
          onAnalyzed={onAnalyzed}
          onFallbackDiscuss={onFallbackDiscuss}
          onNotify={onNotify}
        />
      </Suspense>
    </section>
  );
}
