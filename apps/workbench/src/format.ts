/** 金额、时长、日期的显示格式。 */
import type { LocaleCode } from '@arkhe/shared-contracts';

/** ¥20,000 / -¥20,000 */
export function formatCny(amount: number): string {
  const n = Math.round(amount);
  return n < 0 ? `-¥${Math.abs(n).toLocaleString('zh-CN')}` : `¥${n.toLocaleString('zh-CN')}`;
}

/** 2:14（进行中的计时） */
export function formatTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** 4 分 44 秒（结束后的总时长） */
export function formatDuration(ms: number, locale: LocaleCode = 'zh-CN'): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (locale === 'en-US') return m ? `${m}m ${s}s` : `${s}s`;
  if (locale === 'zh-TW') return m ? `${m} 分 ${s} 秒` : `${s} 秒`;
  return m ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

/** 2027-01-12 → 1 月 12 日（按字面日期，不做时区换算） */
export function formatMonthDay(iso: string, locale: LocaleCode = 'zh-CN'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (locale === 'en-US') return `${month}/${day}`;
  return `${month} 月 ${day} 日`;
}

/** 毫秒时间戳 → 1 月 12 日（本机时区） */
export function formatMonthDayOf(ms: number, locale: LocaleCode = 'zh-CN'): string {
  const d = new Date(ms);
  if (locale === 'en-US') return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/** 12.3 秒（单席位耗时，抽屉里用） */
export function formatSeconds(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)} 秒`;
}

/** 32s（过程卡行尾的耗时） */
export function formatSecondsShort(ms: number): string {
  return `${Math.round(ms / 1000)}s`;
}
