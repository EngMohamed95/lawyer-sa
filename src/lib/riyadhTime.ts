/**
 * أدوات الوقت المدني للمواعيد في النظام.
 *
 * كل موعد يكتبه المستخدم يُفهم كتوقيت الرياض، بصرف النظر عن المنطقة الزمنية
 * لجهازه. السعودية تعمل على UTC+3 طوال العام ولا تطبق التوقيت الصيفي.
 */

export const RIYADH_TIME_ZONE = "Asia/Riyadh";
const RIYADH_OFFSET_HOURS = 3;

const pad = (n: number) => String(n).padStart(2, "0");

export interface RiyadhParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** أجزاء اللحظة كما تُرى على ساعة الرياض. */
export function riyadhParts(value: Date | string | number): RiyadhParts {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("Invalid date");
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: RIYADH_TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: get("year"), month: get("month"), day: get("day"),
    hour: get("hour"), minute: get("minute"), second: get("second"),
  };
}

/** YYYY-MM-DD في الرياض للحظة معيّنة. */
export function riyadhDayKey(value: Date | string | number): string {
  const p = riyadhParts(value);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** يحوّل تاريخاً ووقتاً مدنيين في الرياض إلى لحظة UTC صحيحة. */
export function fromRiyadhDateTime(date: string, time = "00:00:00"): Date {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!dateMatch || !timeMatch) return new Date(Number.NaN);
  const y = Number(dateMatch[1]);
  const mo = Number(dateMatch[2]);
  const d = Number(dateMatch[3]);
  const h = Number(timeMatch[1]);
  const mi = Number(timeMatch[2]);
  const s = Number(timeMatch[3] ?? 0);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h < 0 || h > 23 || mi < 0 || mi > 59 || s < 0 || s > 59) {
    return new Date(Number.NaN);
  }
  const result = new Date(Date.UTC(y, mo - 1, d, h - RIYADH_OFFSET_HOURS, mi, s, 0));
  const roundTrip = riyadhParts(result);
  if (roundTrip.year !== y || roundTrip.month !== mo || roundTrip.day !== d || roundTrip.hour !== h || roundTrip.minute !== mi) {
    return new Date(Number.NaN);
  }
  return result;
}

/** يضيف أياماً مدنية إلى YYYY-MM-DD بلا الاعتماد على توقيت الجهاز. */
export function addRiyadhDateDays(date: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return "";
  const y = Number(match[1]);
  const mo = Number(match[2]);
  const d = Number(match[3]);
  const next = new Date(Date.UTC(y, mo - 1, d + days, 12));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

export function riyadhWeekday(date: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return 0;
  const y = Number(match[1]);
  const mo = Number(match[2]);
  const d = Number(match[3]);
  return new Date(Date.UTC(y, mo - 1, d, 12)).getUTCDay();
}

export function formatRiyadhTime(value: Date | string | number, locale = "ar-EG"): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(locale, {
    timeZone: RIYADH_TIME_ZONE, hour: "2-digit", minute: "2-digit",
  });
}

export function formatRiyadhDate(
  value: Date | string | number,
  options: Intl.DateTimeFormatOptions,
  locale = "ar-EG",
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { ...options, timeZone: RIYADH_TIME_ZONE });
}
