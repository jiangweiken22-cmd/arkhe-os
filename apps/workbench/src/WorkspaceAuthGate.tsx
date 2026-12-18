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
  const [workspaceCode, setWorkspaceCode] = useState('');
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
      const ok = await authenticateWorkspace(clean, workspaceCode.trim() || undefined);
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
            '多团队共用一台远程主机时，填写你的工作区编号与口令即可进入独立空间；若直接持有主访问令牌，留空编号直接粘贴令牌即可。',
            'Enter your workspace code and passcode to open your isolated space, or leave the code blank to paste a host access token directly.',
          )}
        </p>
        <form className="auth-gate-form" onSubmit={(e) => void handleSubmit(e)}>
          <input
            type="text"
            className="rp-input"
            value={workspaceCode}
            placeholder={t('工作区编号（可选，如 team-alpha）', 'Workspace code (optional, e.g. team-alpha)')}
            aria-label={t('工作区编号', 'Workspace code')}
            onChange={(e) => setWorkspaceCode(e.target.value)}
          />
          <input
            type="password"
            className="rp-input"
            autoFocus
            value={passphrase}
            placeholder={t('请输入工作区口令或访问令牌', 'Workspace passcode or access token')}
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
