import { useEffect, useState } from 'react';
import { GuestJoinCard } from './InvitePanel';
import { MobileSurveyCard } from './PartnerDistillPanel';
import { Shell } from './Shell';
import { useWorkbench } from './useWorkbench';

type PublicHashRoute =
  | { kind: 'shell' }
  | { kind: 'join'; inviteToken: string }
  | { kind: 'survey'; surveyToken: string };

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
  return { kind: 'shell' };
}

function WorkbenchShell() {
  return <Shell wb={useWorkbench()} />;
}

/**
 * 对话式外壳入口：
 * - 普通入口直接渲染主工作台 Shell；
 * - 局域网受邀短链（#join= / #j=）直接打开来宾入房卡片，核销后自动进入对应房间；
 * - 3 分钟手机二选一问卷短链（#survey=）直接打开合伙人问卷卡片。
 */
export function App() {
  const [route, setRoute] = useState<PublicHashRoute>(parsePublicHashRoute);

  useEffect(() => {
    const onHash = () => setRoute(parsePublicHashRoute());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  if (route.kind === 'join') {
    return (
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
  }

  if (route.kind === 'survey') {
    return <MobileSurveyCard surveyToken={route.surveyToken} />;
  }

  return <WorkbenchShell />;
}
