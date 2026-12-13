import type { CaseOption, ClientOption } from "./links";

const MAX_EXPLICIT_MATCHES = 8;
const GENERIC_WORDS = new Set([
  "قضيه", "القضيه", "قضايا", "القضايا", "عميل", "العميل", "عملاء", "العملاء",
  "موعد", "الموعد", "اجتماع", "جلسه", "الجلسه", "ملف", "الملف", "رقم",
  "اليوم", "غدا", "بكره", "هذا", "هذه", "مع", "عن", "في", "من", "الي", "على",
]);

export function normalizeSchedulerSearch(value: string): string {
  return String(value ?? "")
    .toLocaleLowerCase("ar")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const significantTokens = (value: string): string[] =>
  normalizeSchedulerSearch(value).split(" ")
    .filter((token) => token.length >= 3 && !GENERIC_WORDS.has(token));

interface Searchable { id: string; label: string; caseNumber?: string }

function selectExplicitlyReferenced<T extends Searchable>(query: string, options: T[]): T[] {
  const normalizedQuery = normalizeSchedulerSearch(query);
  if (!normalizedQuery) return [];
  const paddedQuery = ` ${normalizedQuery} `;

  const exact = options.filter((option) => {
    const label = normalizeSchedulerSearch(option.label);
    const number = normalizeSchedulerSearch(option.caseNumber ?? "");
    return (label.length >= 4 && paddedQuery.includes(` ${label} `))
      || (number.length >= 3 && paddedQuery.includes(` ${number} `));
  });
  if (exact.length) return exact.slice(0, MAX_EXPLICIT_MATCHES);

  const queryTokens = new Set(significantTokens(normalizedQuery));
  const ranked = options.map((option) => {
    const tokens = [...new Set(significantTokens(`${option.label} ${option.caseNumber ?? ""}`))];
    const overlap = tokens.filter((token) => queryTokens.has(token)).length;
    return { option, overlap, coverage: tokens.length ? overlap / tokens.length : 0 };
  // المطابقة الجزئية قد تكشف قضية لمجرد اشتراكها في اسم عميل؛ لا نقبلها إلا
  // عندما تكون كل الكلمات المميّزة للسجل مذكورة في الطلب.
  }).filter((entry) => entry.overlap > 0 && entry.coverage === 1);

  ranked.sort((a, b) => b.overlap - a.overlap || b.coverage - a.coverage);
  if (!ranked.length) return [];
  const top = ranked[0];
  const tied = ranked.filter((entry) => entry.overlap === top.overlap && entry.coverage === top.coverage);
  return tied.length === 1 ? [top.option] : [];
}

/**
 * المطابقة تتم محلياً قبل الاتصال بالمزوّد. لا تُرسل أي قائمة عند سؤال عام
 * مثل «مواعيد اليوم»، ولا تُرسل إلا السجلات التي ذكرها المستخدم بوضوح.
 */
export function selectSchedulerContext(
  userText: string,
  cases: CaseOption[],
  clients: ClientOption[],
): { cases: CaseOption[]; clients: ClientOption[] } {
  return {
    cases: selectExplicitlyReferenced(userText, cases),
    clients: selectExplicitlyReferenced(userText, clients),
  };
}
