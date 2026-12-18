/**
 * 席位模型设置：白名单和默认值都来自仓库现有定义（@arkhe/shared-contracts、@arkhe/core-engine），
 * 这里只负责本地记忆和换算成服务端要的 seatModels。
 */
import { DEFAULT_ROLE_QUOTA_BINDINGS, validateSeatModelBinding } from '@arkhe/core-engine';
import type { EffortLevel, ModelChannelBinding, SeatModelId, SeatRole } from '@arkhe/shared-contracts';

const KEY = 'arkhe.seatBindings.v1';

export interface SeatModelChoice {
  primaryModel: SeatModelId;
  fallbackModel: SeatModelId;
  effort: EffortLevel;
}

/** 席位面板 seatId → 服务端 SeatRole；legal_ip / industry_compliance / intl_trade_legal 不传，由服务端默认处理。 */
const SEAT_MAP: Array<[string, SeatRole[]]> = [
  ['chief_of_staff', ['steward']],
  ['ceo_strategist', ['ceo']],
  ['cfo_cpa_auditor', ['cost_analyst', 'cpa']],
  ['cto_lead_eng', ['cto']],
  ['hr_procurement_social_swarm', ['hrd']],
];

/** 读本地保存的席位设置；坏数据或白名单外的模型一律回退到默认值。 */
export function loadSeatBindings(): ModelChannelBinding[] {
  try {
    const saved: ModelChannelBinding[] = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return DEFAULT_ROLE_QUOTA_BINDINGS.map((d) => {
      const s = saved.find((x) => x?.seatId === d.seatId);
      if (!s) return d;
      const merged = { ...d, primaryModel: s.primaryModel, fallbackModel: s.fallbackModel, effort: s.effort };
      return validateSeatModelBinding(merged).length === 0 ? merged : d;
    });
  } catch {
    return DEFAULT_ROLE_QUOTA_BINDINGS;
  }
}

/** 改一个席位的主模型 / 备用模型 / 档位；不合法就原样返回，不写本地。 */
export function updateSeatBinding(
  bindings: readonly ModelChannelBinding[],
  seatId: string,
  patch: Partial<SeatModelChoice>,
): ModelChannelBinding[] {
  const next = bindings.map((b) => (b.seatId === seatId ? { ...b, ...patch } : b));
  if (next.some((b) => validateSeatModelBinding(b).length > 0)) return [...bindings];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 写不进去只影响下次加载的记忆 */
  }
  return next;
}

export function resetSeatBindings(): ModelChannelBinding[] {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 同上 */
  }
  return DEFAULT_ROLE_QUOTA_BINDINGS;
}

const ROLE_TO_BINDING_SEAT: Record<string, string> = {
  steward: 'chief_of_staff',
  chief_of_staff: 'chief_of_staff',
  ceo: 'ceo_strategist',
  ceo_strategist: 'ceo_strategist',
  cost_analyst: 'cfo_cpa_auditor',
  cpa: 'cfo_cpa_auditor',
  cfo_cpa_auditor: 'cfo_cpa_auditor',
  cto: 'cto_lead_eng',
  cto_lead_eng: 'cto_lead_eng',
  hrd: 'hr_procurement_social_swarm',
  hr_procurement_social_swarm: 'hr_procurement_social_swarm',
};

/** 消费 localRadar.recommendedSeatBindings，一键按专长自动分配本机帮手。 */
export function applyRecommendedSeatBindings(
  bindings: readonly ModelChannelBinding[],
  recommended: Record<string, { primaryModel: string; fallbackModel: string; reason: string }>,
): { next: ModelChannelBinding[]; appliedCount: number } {
  const bySeatId = new Map<string, { primaryModel: string; fallbackModel: string }>();
  for (const [key, rec] of Object.entries(recommended)) {
    const mapped = ROLE_TO_BINDING_SEAT[key] ?? key;
    if (rec?.primaryModel) {
      bySeatId.set(mapped, {
        primaryModel: rec.primaryModel,
        fallbackModel: rec.fallbackModel || rec.primaryModel,
      });
    }
  }
  let appliedCount = 0;
  const next = bindings.map((b) => {
    const rec = bySeatId.get(b.seatId);
    if (!rec) return b;
    const candidate: ModelChannelBinding = {
      ...b,
      primaryModel: rec.primaryModel as SeatModelId,
      fallbackModel: rec.fallbackModel as SeatModelId,
    };
    if (validateSeatModelBinding(candidate).length === 0) {
      appliedCount += 1;
      return candidate;
    }
    return b;
  });
  if (appliedCount > 0) {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return { next, appliedCount };
}

export function toServerSeatModels(bindings: readonly ModelChannelBinding[]): Partial<Record<SeatRole, SeatModelChoice>> {
  const out: Partial<Record<SeatRole, SeatModelChoice>> = {};
  for (const [seatId, roles] of SEAT_MAP) {
    const b = bindings.find((x) => x.seatId === seatId);
    if (!b) continue;
    for (const role of roles) out[role] = { primaryModel: b.primaryModel, fallbackModel: b.fallbackModel, effort: b.effort };
  }
  return out;
}
