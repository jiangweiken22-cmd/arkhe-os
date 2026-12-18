import { useState, type FormEvent } from 'react';
import { authenticateWorkspace } from './api';
import { useAppPrefs } from './i18n';

export interface WorkspaceAuthGateProps {
  onAuthenticated(): void;
}

/**
 * Lightweight remote workspace passphrase / access-token gate.
 * Only shown when a remote server requires workspace authentication (HTTP 401).
 * Localhost `#t=` sessions bypass this automatically with zero interruption.
 */
export function WorkspaceAuthGate({ onAuthenticated }: WorkspaceAuthGateProps) {
  const { locale, toggleLocale, t } = useAppPrefs();
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = passphrase.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await authenticateWorkspace(clean);
      if (!ok) {
        setError(t('口令不对或已过期，请核对后再试', 'Passphrase or token was rejected. Please try again.'));
        return;
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-gate-page">
      <div className="auth-gate-card" role="dialog" aria-modal="true" aria-label={t('进入远程工作区', 'Unlock workspace')}>
        <div className="auth-gate-top">
          <span className="brand">{t('源策', 'ArkheOS')}</span>
          <button type="button" className="lang-pill" onClick={toggleLocale}>
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </button>
        </div>
        <h2>{t('输入工作区访问口令', 'Enter workspace passphrase')}</h2>
        <p className="meta">
          {t(
            '当前连接的是需要口令保护的远程工作区。输入房主或管理员给你的口令后即可进入，本机直连无需此步骤。',
            'This remote workspace is protected. Enter the passphrase or access token from the host to continue.',
          )}
        </p>
        <form className="auth-gate-form" onSubmit={(e) => void handleSubmit(e)}>
          <input
            type="password"
            className="rp-input"
            autoFocus
            value={passphrase}
            placeholder={t('请输入工作区口令或访问令牌', 'Workspace passphrase or token')}
            aria-label={t('工作区口令', 'Workspace passphrase')}
            onChange={(e) => setPassphrase(e.target.value)}
          />
          {error && (
            <div className="m34-error-box" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn primary" disabled={busy || !passphrase.trim()}>
            {busy ? t('正在验证…', 'Checking…') : t('进入工作区', 'Unlock workspace')}
          </button>
        </form>
      </div>
    </div>
  );
}
