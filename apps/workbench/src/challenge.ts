import type { SeatId, SeatUtterance } from '@arkhe/shared-contracts';
import type { ChallengeRecord, DistillPersonaResponse, ExtendedPersonaCard } from './m18Types.js';

const CONCRETE_EVIDENCE_RE =
  /(?:\d+\s*(?:%|元|万|千|家|位|单|天|月|人|倍|折))|(?:合同|定金|预付|发票|回款|实测|流水|复购|留存|订单|签约|数据|报价)/;

/**
 * 纯前端反滑跪规则校验：
 * 仅在服务端未启用 /challenge 或离线时兜底，确保顾问绝不因用户的口头反驳而讨好改口。
 */
export function evaluateLocalChallenge(params: {
  utterance: SeatUtterance<SeatId>;
  question: string;
  newEvidence: string;
  now?: number;
}): ChallengeRecord {
  const { utterance, question, newEvidence } = params;
  const now = params.now ?? Date.now();
  const ev = newEvidence.trim();
  const flip = utterance.flipCondition?.trim() || '拿到可验证的一手付费或合规事实数据';

  if (!ev || ev.length < 6 || !CONCRETE_EVIDENCE_RE.test(ev)) {
    return {
      id: `ch:${utterance.id}:${now}`,
      utteranceId: utterance.id,
      seat: utterance.seat,
      question: question.trim(),
      newEvidence: ev,
      verdict: 'maintained',
      reply: `未提供新的可核验事实证据或未满足我预设的改口条件，我维持原判断。只有满足以下条件时我才会改变看法：${flip}`,
      source: 'local',
      createdAt: now,
    };
  }

  // 检查新证据是否与改口条件有实质词汇交集（至少 2 个中文双字词或数字命中）
  const flipTokens = flip.match(/[\u4e00-\u9fa5]{2,4}/g) ?? [];
  const hits = flipTokens.filter((tok) => tok.length >= 2 && ev.includes(tok));
  const hasVeto = Boolean(utterance.veto);

  if (!hasVeto && hits.length >= 2 && ev.length >= 16) {
    return {
      id: `ch:${utterance.id}:${now}`,
      utteranceId: utterance.id,
      seat: utterance.seat,
      question: question.trim(),
      newEvidence: ev,
      verdict: 'revised',
      revisedStance: 'conditional',
      reply: `你补充的新数据触及了我预设的改口前提（${flip}），我愿意把态度调整为「有条件关注」，但不会直接乐观放行——请把这项新前提填进「换个前提再推一次」让全体顾问重算核对。`,
      source: 'local',
      createdAt: now,
    };
  }

  return {
    id: `ch:${utterance.id}:${now}`,
    utteranceId: utterance.id,
    seat: utterance.seat,
    question: question.trim(),
    newEvidence: ev,
    verdict: 'maintained',
    reply: hasVeto
      ? `我已记下你补充的信息，但一票叫停涉及硬性底线，单条口头补充不能撤销否决。请先对照「${flip}」补齐硬证据后再重新推演。`
      : `我已记下你提供的新情况，但它尚未完全满足我预设的改口条件（${flip}），因此我暂时维持原判断。建议带着这项新数据点下方「换个前提再推一次」做整盘复核。`,
    source: 'local',
    createdAt: now,
  };
}

/**
 * 纯前端结构化提炼：将队友/合伙人的一段平时语录与原则提炼为五层人设卡草稿。
 */
export function distillPersonaLocal(name: string, rawQuotes: string): DistillPersonaResponse {
  const cleanName = name.trim() || '团队自定义顾问';
  const sentences = rawQuotes
    .split(/[\n。！？；;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const pickBy = (re: RegExp, fallback: string): string => {
    const found = sentences.find((s) => re.test(s));
    return (found ?? fallback).slice(0, 140);
  };

  const redLineHit = pickBy(
    /绝不|不能|底线|红线|禁止|最怕|不要|宁可|止损|亏/,
    sentences[1] ?? '拒绝没有真实客户付费验证就提前重资产投入',
  );
  const heuristicHit = pickBy(
    /先|验证|测试|复购|算账|毛利|现金|客户|数据|小步|试/,
    sentences[0] ?? '先拿最小样板找真实客户收定金，用回款速度检验真伪',
  );
  const mentalModel = (sentences[0] ?? '以真实客户付费意愿与现金回流周期作为核心判断锚点').slice(0, 140);
  const tone = /直接|泼冷水|直说|犀利|务实|冷静/.test(rawQuotes)
    ? '直截了当，不绕弯子，优先挑出最容易踩坑的地方'
    : '结合一线实战经验发问，看重具体数字和可执行动作';
  const blindSpots = /保守|稳|慢|现金|止损/.test(rawQuotes)
    ? '对早期高赔率新机会可能偏保守，更强调眼前确定性'
    : '容易基于过往成功经验做类比，需防范跨场景照搬';

  const persona: ExtendedPersonaCard = {
    mentalModel,
    heuristics: heuristicHit,
    redLines: redLineHit,
    tone,
    blindSpots,
    simulatedDisclaimer: true,
    fidelityPct: Math.min(92, 68 + Math.min(sentences.length, 6) * 4),
  };

  return {
    name: cleanName,
    persona,
    fidelityPct: persona.fidelityPct,
    source: 'local',
  };
}
