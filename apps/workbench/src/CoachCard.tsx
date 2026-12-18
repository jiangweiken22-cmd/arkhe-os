import type { CoachNote } from '@arkhe/shared-contracts';
import { CloseIcon } from './icons';
import { useAppPrefs } from './i18n';

export interface CoachCardProps {
  note: CoachNote;
  dismissing?: boolean;
  onDismiss(): void;
}

export function CoachCard({ note, dismissing = false, onDismiss }: CoachCardProps) {
  const { t } = useAppPrefs();
  const paragraphs = note.body
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <aside className="coach-card" data-coach-private="true" aria-label={t('只给你自己看', 'Only visible to you')}>
      <div className="coach-head">
        <div className="coach-head-text">
          <span className="coach-title">{t('只给你自己看', 'Only visible to you')}</span>
          <span className="coach-sub">
            {t('这条别人看不到，包括同场的同事', 'Private — hidden from teammates, guests, and exports')}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn coach-close"
          aria-label={t('关掉这条私密提示', 'Dismiss private note')}
          title={t('关掉这条私密提示', 'Dismiss private note')}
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
