/** 金额、多币种、时长、日期的显示格式（支持 zh-CN / en-US 与 5 种常用币种）。 */
import { getCurrencySpec, type CurrencyCode, type UiLocale } from '@arkhe/i18n-locales';
import type { LocaleCode } from '@arkhe/shared-contracts';

export type { CurrencyCode };

const CURRENCY_KEY = 'arkhe.currency.v1';

let activeCurrencyCache: CurrencyCode = 'CNY';

export function loadSavedCurrency(): CurrencyCode {
  try {
    const raw = (globalThis as { localStorage?: Storage }).localStorage?.getItem(CURRENCY_KEY);
    if (raw === 'CNY' || raw === 'USD' || raw === 'EUR' || raw === 'GBP' || raw === 'SGD') {
      activeCurrencyCache = raw;
      return raw;
    }
  } catch {
    /* ignore */
  }
  return activeCurrencyCache;
}

export function saveCurrency(code: CurrencyCode): void {
  activeCurrencyCache = code;
  try {
    (globalThis as { localStorage?: Storage }).localStorage?.setItem(CURRENCY_KEY, code);
  } catch {
    /* ignore */
  }
}

export function getActiveCurrency(): CurrencyCode {
  return activeCurrencyCache;
}

/** 按币种与语言格式化金额，例如 ¥20,000 / -$12,500 / S$8,000 */
export function formatMoney(
  amount: number,
  currency: CurrencyCode = activeCurrencyCache,
  locale: UiLocale | LocaleCode = 'zh-CN',
): string {
  const n = Math.round(amount);
  const spec = getCurrencySpec(currency);
  const loc = locale === 'en-US' ? 'en-US' : 'zh-CN';
  const abs = Math.abs(n).toLocaleString(loc);
  return n < 0 ? `-${spec.symbol}${abs}` : `${spec.symbol}${abs}`;
}

/** 保持兼容：旧测试直接调用 formatCny 时始终输出人民币 ¥ 格式 */
export function formatCny(amount: number): string {
  return formatMoney(amount, 'CNY', 'zh-CN');
}

/** 坐标轴紧凑金额刻度（中英文 + 多币种） */
export function formatAxisMoney(
  value: number,
  currency: CurrencyCode = activeCurrencyCache,
  locale: UiLocale | LocaleCode = 'zh-CN',
): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const sym = currency === 'CNY' && locale !== 'en-US' ? '' : getCurrencySpec(currency).symbol;
  if (locale === 'en-US') {
    if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(0)}k`;
    return `${sign}${sym}${Math.round(abs)}`;
  }
  if (abs >= 1e8) return `${sign}${sym}${(abs / 1e8).toFixed(1).replace(/\.0$/, '')}亿`;
  if (abs >= 1e4) return `${sign}${sym}${(abs / 1e4).toFixed(1).replace(/\.0$/, '')}万`;
  if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(0)}k`;
  return `${sign}${sym}${Math.round(abs)}`;
}

/** 2:14（进行中的计时） */
export function formatTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** 4 分 44 秒 / 4m 44s */
export function formatDuration(ms: number, locale: LocaleCode = 'zh-CN'): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (locale === 'en-US') return m ? `${m}m ${s}s` : `${s}s`;
  if (locale === 'zh-TW') return m ? `${m} 分 ${s} 秒` : `${s} 秒`;
  return m ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

/** 2027-01-12 → 1 月 12 日 / 1/12（按字面日期，不做时区换算） */
export function formatMonthDay(iso: string, locale: LocaleCode = 'zh-CN'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (locale === 'en-US') return `${month}/${day}`;
  return `${month} 月 ${day} 日`;
}

/** 毫秒时间戳 → 1 月 12 日 / 1/12（本机时区） */
export function formatMonthDayOf(ms: number, locale: LocaleCode = 'zh-CN'): string {
  const d = new Date(ms);
  if (locale === 'en-US') return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/** 毫秒时间戳 → 14:25 */
export function formatClockTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 12.3 秒 / 12.3s（单顾问耗时，抽屉里用） */
export function formatSeconds(ms: number, locale: LocaleCode = 'zh-CN'): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return locale === 'en-US' ? `${(ms / 1000).toFixed(1)}s` : `${(ms / 1000).toFixed(1)} 秒`;
}

/** 32s（过程卡行尾的耗时） */
export function formatSecondsShort(ms: number): string {
  return `${Math.round(ms / 1000)}s`;
}
