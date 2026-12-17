import type { CoachNote } from '@arkhe/shared-contracts';
import { CloseIcon } from './icons';

export interface CoachCardProps {
  note: CoachNote;
  dismissing?: boolean;
  onDismiss(): void;
}

/**
 * M3.2 主理人私密心智锦囊（Opus §五 5.3）：
 * - 中栏内联呈现，不弹窗、不发通知、不抢焦点
 * - 左侧 2px 竖线 + 标题「只给你自己看」+ 小字「这条别人看不到，包括同场的同事」
 * - 右上角 × 永久关闭本会话锦囊并记住偏好
 */
export function CoachCard({ note, dismissing = false, onDismiss }: CoachCardProps) {
  const paragraphs = note.body
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <aside className="coach-card" data-coach-private="true" aria-label="只给你自己看">
      <div className="coach-head">
        <div className="coach-head-text">
          <span className="coach-title">只给你自己看</span>
          <span className="coach-sub">这条别人看不到，包括同场的同事</span>
        </div>
        <button
          type="button"
          className="icon-btn coach-close"
          aria-label="关掉这条私密提示"
          title="关掉这条私密提示"
          disabled={dismissing}
          onClick={onDismiss}
        >
          <CloseIcon width={13} height={13} />
        </button>
      </div>
      <div className="coach-body">
        {paragraphs.map((p, idx) => (
          <p key={idx}>{p}</p>
        ))}
      </div>
    </aside>
  );
}
