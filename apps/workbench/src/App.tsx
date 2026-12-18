import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Edition } from '@arkhe/shared-contracts';
import type { CurrencyCode, UiLocale } from '@arkhe/i18n-locales';
import { GuestJoinCard } from './InvitePanel';
import { MobileSurveyCard } from './PartnerDistillPanel';
import { RedactedShareView } from './RedactedShareView';
import { Shell } from './Shell';
import { WorkspaceAuthGate } from './WorkspaceAuthGate';
import { useWorkbench } from './useWorkbench';
import {
  AppPrefsContext,
  initClientPrefs,
  saveEdition,
  saveLocale,
  type AppPrefsValue,
} from './i18n';
import { saveCurrency } from './format';

type PublicHashRoute =
  | { kind: 'shell' }
  | { kind: 'join'; inviteToken: string }
  | { kind: 'survey'; surveyToken: string }
  | { kind: 'brief'; encodedBrief: string }
  | { kind: 'share'; shareToken: string };

function parsePublicHashRoute(): PublicHashRoute {
  const params = new URLSearchParams(location.hash.slice(1));
  const joinToken = params.get('join') ?? params.get('j');
  if (joinToken && joinToken.trim()) {
    return { kind: 'join', inviteToken: joinToken.trim() };
  }
  const surveyToken = params.get('survey');
  if (surveyToken && surveyToken.trim()) {
    return { kind: 'survey', surveyToken: surveyToken.trim() };
  }
  const brief = params.get('brief');
  if (brief && brief.trim()) {
    return { kind: 'brief', encodedBrief: brief.trim() };
  }
  const share = params.get('share');
  if (share && share.trim()) {
    return { kind: 'share', shareToken: share.trim() };
  }
  return { kind: 'shell' };
}

function WorkbenchShell() {
  const wb = useWorkbench();
  if (wb.authRequired) {
    return <WorkspaceAuthGate onAuthenticated={() => void wb.retryAfterAuth()} />;
  }
  return <Shell wb={wb} />;
}

export function App() {
  const initial = useMemo(() => initClientPrefs(), []);
  const [locale, setLocaleState] = useState<UiLocale>(initial.locale);
  const [edition, setEditionState] = useState<Edition>(initial.edition);
  const [currency, setCurrencyState] = useState<CurrencyCode>(initial.currency);
  const [route, setRoute] = useState<PublicHashRoute>(parsePublicHashRoute);

  const setLocale = useCallback((next: UiLocale) => {
    setLocaleState(next);
    saveLocale(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: UiLocale = prev === 'zh-CN' ? 'en-US' : 'zh-CN';
      saveLocale(next);
      return next;
    });
  }, []);

  const setEdition = useCallback((next: Edition) => {
    setEditionState(next);
    saveEdition(next);
  }, []);

  const setCurrency = useCallback((next: CurrencyCode) => {
    setCurrencyState(next);
    saveCurrency(next);
  }, []);

  const prefsValue = useMemo<AppPrefsValue>(
    () => ({
      locale,
      isEn: locale === 'en-US',
      setLocale,
      toggleLocale,
      edition,
      setEdition,
      currency,
      setCurrency,
      t: (zh: string, en: string) => (locale === 'en-US' ? en : zh),
    }),
    [locale, setLocale, toggleLocale, edition, setEdition, currency, setCurrency],
  );

  useEffect(() => {
    const onHash = () => setRoute(parsePublicHashRoute());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  let content: JSX.Element;
  if (route.kind === 'join') {
    content = (
      <GuestJoinCard
        inviteToken={route.inviteToken}
        onJoined={({ sessionId }) => {
          const next = new URLSearchParams();
          next.set('s', sessionId);
          history.replaceState(null, '', `${location.pathname}${location.search}#${next.toString()}`);
          setRoute({ kind: 'shell' });
        }}
      />
    );
  } else if (route.kind === 'survey') {
    content = <MobileSurveyCard surveyToken={route.surveyToken} />;
  } else if (route.kind === 'brief') {
    content = <RedactedShareView encodedBrief={route.encodedBrief} />;
  } else if (route.kind === 'share') {
    content = <RedactedShareView shareToken={route.shareToken} />;
  } else {
    content = <WorkbenchShell />;
  }

  return <AppPrefsContext.Provider value={prefsValue}>{content}</AppPrefsContext.Provider>;
}
