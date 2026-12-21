/**
 * 全局语言（zh-CN ↔ en-US）、版本模式（成人决策 executive ↔ 少年思考 spark）与币种偏好管理。
 * 同时供 React 组件（useAppPrefs）与非 React 客户端（api.ts / collabApi.ts / m34Client.ts）读取。
 */
import { createContext, useContext } from 'react';
import {
  BILINGUAL_BUSINESS_TEMPLATES,
  CURRENCIES,
  PLAIN_ADVISOR_NAMES,
  PLAIN_ADVISOR_TAGLINES,
  type CurrencyCode,
  type ExtendedBusinessTemplateId,
  type UiLocale,
} from '@arkhe/i18n-locales';
import { isGuestSeat, seatDisplayName, type Edition, type SeatId, type SeatSpec } from '@arkhe/shared-contracts';
import { getActiveCurrency, loadSavedCurrency, saveCurrency } from './format.js';

export type { CurrencyCode, ExtendedBusinessTemplateId, UiLocale };
export { BILINGUAL_BUSINESS_TEMPLATES, CURRENCIES };

const LOCALE_KEY = 'arkhe.locale.v1';
const EDITION_KEY = 'arkhe.edition.v1';

let activeLocaleCache: UiLocale = 'zh-CN';
let activeEditionCache: Edition = 'executive';

export function loadSavedLocale(): UiLocale {
  try {
    const raw = (globalThis as { localStorage?: Storage }).localStorage?.getItem(LOCALE_KEY);
    if (raw === 'en-US' || raw === 'zh-CN') {
      activeLocaleCache = raw;
      return raw;
    }
  } catch {
    /* ignore */
  }
  return activeLocaleCache;
}

export function saveLocale(locale: UiLocale): void {
  activeLocaleCache = locale;
  try {
    (globalThis as { localStorage?: Storage }).localStorage?.setItem(LOCALE_KEY, locale);
    const doc = (globalThis as { document?: { documentElement?: { lang: string } } }).document;
    if (doc?.documentElement) {
      doc.documentElement.lang = locale;
    }
  } catch {
    /* ignore */
  }
}

export function getActiveLocale(): UiLocale {
  return activeLocaleCache;
}

export function loadSavedEdition(): Edition {
  try {
    const raw = (globalThis as { localStorage?: Storage }).localStorage?.getItem(EDITION_KEY);
    if (raw === 'spark' || raw === 'executive') {
      activeEditionCache = raw;
      return raw;
    }
  } catch {
    /* ignore */
  }
  return activeEditionCache;
}

export function saveEdition(edition: Edition): void {
  activeEditionCache = edition;
  try {
    (globalThis as { localStorage?: Storage }).localStorage?.setItem(EDITION_KEY, edition);
  } catch {
    /* ignore */
  }
}

export function getActiveEdition(): Edition {
  return activeEditionCache;
}

export function getClientHour(): number {
  return new Date().getHours();
}

const BINDING_SEAT_ALIASES: Record<string, SeatId> = {
  chief_of_staff: 'steward',
  ceo_strategist: 'ceo',
  cfo_cpa_auditor: 'cost_analyst',
  cto_lead_eng: 'cto',
  hr_procurement_social_swarm: 'hrd',
};

/** 统一返回纯白话顾问名（严格避开英文缩写与商学院黑话） */
export function plainSeatName(
  seat: SeatId | string,
  seats?: readonly Pick<SeatSpec, 'id' | 'name'>[],
  locale: UiLocale = activeLocaleCache,
  edition: Edition = activeEditionCache,
): string {
  if (seat === 'cfo_cpa_auditor') {
    return locale === 'en-US' ? 'Numbers & Tax' : '管钱和税的人';
  }
  if (seat === 'hr_procurement_social_swarm') {
    return locale === 'en-US' ? 'People & Buyers' : '管人与看买家的人';
  }
  const normalized = BINDING_SEAT_ALIASES[seat] ?? seat;
  const dict = PLAIN_ADVISOR_NAMES[edition]?.[locale] ?? PLAIN_ADVISOR_NAMES.executive['zh-CN'];
  if (dict[normalized]) return dict[normalized];
  if (isGuestSeat(normalized)) {
    const found = seats?.find((s) => s.id === normalized);
    if (found?.name?.trim()) return found.name.trim();
  }
  return seatDisplayName(normalized, locale, edition, seats);
}

/** 获取纯白话一行自我介绍（支持中英文） */
export function plainAdvisorTagline(
  seatId: SeatId | string,
  locale: UiLocale = activeLocaleCache,
): string {
  const map = PLAIN_ADVISOR_TAGLINES[locale] ?? PLAIN_ADVISOR_TAGLINES['zh-CN'];
  return (
    map[seatId] ??
    (locale === 'en-US'
      ? 'Looks from an independent angle to spot gaps you might miss'
      : '从独立角度帮你挑出容易漏掉的问题')
  );
}

export interface AppPrefsValue {
  locale: UiLocale;
  isEn: boolean;
  setLocale(next: UiLocale): void;
  toggleLocale(): void;
  edition: Edition;
  setEdition(next: Edition): void;
  currency: CurrencyCode;
  setCurrency(next: CurrencyCode): void;
  /** 简洁双语文案辅助函数 */
  t(zh: string, en: string): string;
}

export const AppPrefsContext = createContext<AppPrefsValue>({
  locale: 'zh-CN',
  isEn: false,
  setLocale: saveLocale,
  toggleLocale: () => saveLocale(activeLocaleCache === 'zh-CN' ? 'en-US' : 'zh-CN'),
  edition: 'executive',
  setEdition: saveEdition,
  currency: loadSavedCurrency(),
  setCurrency: saveCurrency,
  t: (zh) => zh,
});

export function useAppPrefs(): AppPrefsValue {
  return useContext(AppPrefsContext);
}

export function initClientPrefs(): { locale: UiLocale; edition: Edition; currency: CurrencyCode } {
  const locale = loadSavedLocale();
  const edition = loadSavedEdition();
  const currency = loadSavedCurrency();
  const doc = (globalThis as { document?: { documentElement?: { lang: string } } }).document;
  if (doc?.documentElement) {
    doc.documentElement.lang = locale;
  }
  return { locale, edition, currency };
}

export function getClientPrefHeaders(): Record<string, string> {
  return {
    'x-arkhe-locale': getActiveLocale(),
    'x-arkhe-client-hour': String(getClientHour()),
    'x-arkhe-currency': getActiveCurrency(),
  };
}
