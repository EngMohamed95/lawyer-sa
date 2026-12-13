/**
 * مساعد الجدولة الذكي — يحوّل طلباً بالعربية («ذكرني بكرة الساعة ٦ بجلسة…»)
 * إلى مواعيد/تذكيرات في التقويم.
 *
 * المبدأ: الذكاء الاصطناعي يقترح فقط (JSON منظّم)، والمستخدم يؤكد قبل الحفظ،
 * والحفظ بنفس بنية مستند الموعد في AddAppointmentModal فيظهر في التقويم والتنبيهات.
 */

import { addDoc, collection } from "@/lib/store";
import { db } from "./firebase";
import { callGemini, callGroq, readAiSettings } from "./aiProxy";
import { writeAudit } from "./audit";
import {
  APPOINTMENT_TYPE_LABELS_AR,
  type AppointmentType, type RecurrenceFreq,
} from "./calendar";
import type { CaseOption, ClientOption } from "./links";
import { selectSchedulerContext } from "./aiSchedulerPrivacy";
import {
  addRiyadhDateDays, formatRiyadhTime, fromRiyadhDateTime,
  riyadhDayKey, riyadhParts, riyadhWeekday,
} from "./riyadhTime";

/** يُطلق بعد إضافة موعد — التقويم ومنبّه التذكيرات يعيدان التحميل */
export const APPOINTMENTS_CHANGED_EVENT = "mz:appointments-changed";

const TYPES = Object.keys(APPOINTMENT_TYPE_LABELS_AR) as AppointmentType[];
const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

/** موعد مقترح من المساعد — يُراجَع ويؤكَّد قبل الحفظ */
export interface AppointmentDraft {
  title: string;
  type: AppointmentType;
  /** لحظة بداية الموعد؛ الأوقات المدنية تُفسَّر دائماً بتوقيت الرياض */
  start: Date;
  durationMinutes: number;
  allDay: boolean;
  clientId: string | null;
  caseId: string | null;
  location: string | null;
  notes: string | null;
  /** دقائق قبل الموعد؛ 0 = لحظة الموعد نفسها */
  remindMinutesBefore: number[];
  repeat: RecurrenceFreq | null;
  repeatCount: number | null;
}

export type AssistantResult =
  | { action: "create"; reply: string; drafts: AppointmentDraft[] }
  | { action: "list"; reply: string; from: Date; to: Date }
  | { action: "clarify" | "none"; reply: string };

export interface ChatTurn { role: "user" | "assistant"; content: string }

const pad = (n: number) => String(n).padStart(2, "0");

/** جدول الأيام القادمة يمنع النموذج من الخطأ في «الخميس الجاي» */
function calendarContext(now: Date): string {
  const days: string[] = [];
  const today = riyadhDayKey(now);
  for (let i = 0; i < 14; i++) {
    const date = addRiyadhDateDays(today, i);
    days.push(`${date} ${WEEKDAYS[riyadhWeekday(date)]}${i === 0 ? " (اليوم)" : i === 1 ? " (غداً)" : ""}`);
  }
  return days.join("\n");
}

function buildSystemPrompt(now: Date, cases: CaseOption[], clients: ClientOption[]): string {
  const current = riyadhParts(now);
  const today = riyadhDayKey(now);
  const caseLines = cases
    .map((c) => `${c.id} | ${c.caseNumber ? `رقم ${c.caseNumber} — ` : ""}${c.label}`).join("\n");
  const clientLines = clients.map((c) => `${c.id} | ${c.label}`).join("\n");
  return `أنت مساعد جدولة داخل نظام لإدارة مكتب محاماة. مهمتك فقط: إضافة مواعيد وتذكيرات للتقويم، أو عرض المواعيد في فترة.
كل التواريخ والأوقات في الطلب والرد بتوقيت الرياض (Asia/Riyadh).
الوقت الحالي في الرياض: ${today} ${WEEKDAYS[riyadhWeekday(today)]} الساعة ${pad(current.hour)}:${pad(current.minute)}.
الأيام القادمة:
${calendarContext(now)}

أنواع المواعيد المسموحة (type): ${TYPES.map((t) => `${t}=${APPOINTMENT_TYPE_LABELS_AR[t]}`).join("، ")}.
- «ذكرني…» بدون اجتماع = REMINDER وتذكيره [0] (لحظة الموعد).
- الاجتماع أو الموعد العادي: تذكيره الافتراضي [1440, 60] ما لم يحدد المستخدم غير ذلك.
- المدة الافتراضية 60 دقيقة، والتذكير REMINDER مدته 15.
- الوقت النسبي («بعد ساعة»، «بعد ربع ساعة») ضعه في inMinutes واترك date وtime فارغين.
- «الصبح» بلا ساعة = 09:00، «الظهر» = 12:00، «العصر» = 16:00، «المغرب» = 18:00، «بالليل» = 20:00.
- اربط القضية/العميل فقط عند تطابق واضح مع القوائم أدناه (استخدم المعرّف قبل |)، وإلا null.
- إن نقص شيء جوهري (لا يوجد يوم ولا وقت ولا مدة نسبية) فاسأل سؤالاً واحداً قصيراً بـ action "clarify".
- أي طلب خارج المواعيد والتذكيرات: action "none" واعتذر بجملة واحدة.
- مع create: الـ reply يلخّص المقترح ويطلب التأكيد (مثل «جهّزت تذكيراً… راجعه واضغط إضافة»)، ولا تقل أبداً إنه أُضيف أو حُفظ — المستخدم هو من يؤكد.

القضايا:
${caseLines || "لا يوجد"}

العملاء:
${clientLines || "لا يوجد"}

أجب بـ JSON فقط بلا أي نص آخر وبلا \`\`\`، بهذا الشكل:
{"action":"create|list|clarify|none","reply":"جملة قصيرة بالعربية للمستخدم",
 "items":[{"title":"","type":"REMINDER","date":"YYYY-MM-DD أو null","time":"HH:MM أو null","inMinutes":null,"durationMinutes":60,"allDay":false,"clientId":null,"caseId":null,"location":null,"notes":null,"remindMinutesBefore":[0],"repeat":null,"repeatCount":null}],
 "range":{"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}}
items فقط مع create (يمكن أكثر من موعد)، وrange فقط مع list.`;
}

/** يستخرج أول كائن JSON من رد النموذج (قد يلفّه بنص أو ```) */
function extractJson(text: string): any {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("bad-json");
  return JSON.parse(cleaned.slice(start, end + 1));
}

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s: unknown): s is string => typeof s === "string" && /^\d{1,2}:\d{2}$/.test(s);

const parseDay = (s: string): Date => fromRiyadhDateTime(s, "00:00:00");

/** يحوّل عنصراً من رد النموذج إلى مسودة صالحة، أو null إن كان ناقصاً */
function toDraft(raw: any, now: Date, cases: CaseOption[], clients: ClientOption[]): AppointmentDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 200) : "";
  if (!title) return null;
  const type: AppointmentType = TYPES.includes(raw.type) ? raw.type : "OTHER";
  const allDay = raw.allDay === true;

  let start: Date | null = null;
  const inMinutes = Number(raw.inMinutes);
  if (Number.isFinite(inMinutes) && inMinutes > 0 && inMinutes <= 60 * 24 * 366) {
    start = new Date(now.getTime() + Math.round(inMinutes) * 60_000);
  } else if (isDate(raw.date)) {
    start = fromRiyadhDateTime(raw.date, allDay ? "00:00:00" : (isTime(raw.time) ? raw.time : "09:00"));
  }
  if (!start || Number.isNaN(start.getTime())) return null;

  const duration = Number(raw.durationMinutes);
  const reminders = Array.isArray(raw.remindMinutesBefore)
    ? [...new Set(raw.remindMinutesBefore.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0 && n <= 60 * 24 * 30))] as number[]
    : type === "REMINDER" ? [0] : [1440, 60];
  const repeat = ["DAILY", "WEEKLY", "MONTHLY"].includes(raw.repeat) ? raw.repeat as RecurrenceFreq : null;
  const repeatCount = Number(raw.repeatCount);

  return {
    title,
    type,
    start,
    durationMinutes: Number.isFinite(duration) && duration >= 5 && duration <= 24 * 60
      ? Math.round(duration) : type === "REMINDER" ? 15 : 60,
    allDay,
    // المعرّفات تُقبل فقط إن كانت من قوائم المكتب فعلاً — لا ربط بمعرّف مختلَق
    caseId: cases.some((c) => c.id === raw.caseId) ? raw.caseId : null,
    clientId: clients.some((c) => c.id === raw.clientId) ? raw.clientId : null,
    location: typeof raw.location === "string" && raw.location.trim() ? raw.location.trim().slice(0, 200) : null,
    notes: typeof raw.notes === "string" && raw.notes.trim() ? raw.notes.trim().slice(0, 1000) : null,
    remindMinutesBefore: reminders.slice(0, 4),
    repeat,
    repeatCount: repeat && Number.isFinite(repeatCount) && repeatCount >= 1 ? Math.min(Math.round(repeatCount), 100) : null,
  };
}

/** يسأل الذكاء الاصطناعي ويعيد نتيجة منظّمة */
export async function askScheduler(
  history: ChatTurn[],
  message: string,
  ctx: { cases: CaseOption[]; clients: ClientOption[] },
): Promise<AssistantResult> {
  const now = new Date();
  const recent = history.slice(-8);
  const referenced = selectSchedulerContext(
    [...recent.filter((turn) => turn.role === "user").map((turn) => turn.content), message].join("\n"),
    ctx.cases,
    ctx.clients,
  );
  const system = buildSystemPrompt(now, referenced.cases, referenced.clients);
  const { provider, model } = readAiSettings();

  const text = provider === "GEMINI"
    ? await callGemini(
        [
          { role: "user", parts: [{ text: system }] },
          ...recent.map((t) => ({ role: t.role === "assistant" ? "model" as const : "user" as const, parts: [{ text: t.content }] })),
          { role: "user", parts: [{ text: message }] },
        ],
        { temperature: 0.1, maxOutputTokens: 1024 },
        { provider: "GEMINI", model },
      )
    : await callGroq(
        [{ role: "system", content: system }, ...recent, { role: "user", content: message }],
        { provider: "GROQ", model },
        0.1,
      );

  return parseSchedulerReply(text || "", now, ctx);
}

/** يحوّل نص رد النموذج إلى نتيجة منظّمة ومُتحقَّق منها (دالة نقية قابلة للاختبار) */
export function parseSchedulerReply(
  text: string,
  now: Date,
  ctx: { cases: CaseOption[]; clients: ClientOption[] },
): AssistantResult {
  let data: any;
  try {
    data = extractJson(text);
  } catch {
    return { action: "clarify", reply: "لم أفهم الطلب جيداً. اكتب مثلاً: «ذكرني بكرة الساعة ٦ المغرب بمراجعة ملف القضية»." };
  }
  const reply = typeof data.reply === "string" ? data.reply : "";

  if (data.action === "create") {
    const drafts = (Array.isArray(data.items) ? data.items : [])
      .map((i: any) => toDraft(i, now, ctx.cases, ctx.clients))
      .filter(Boolean)
      .slice(0, 10) as AppointmentDraft[];
    if (drafts.length === 0) {
      return { action: "clarify", reply: reply || "حدّد اليوم والوقت من فضلك (مثال: الخميس الساعة ١٠ الصبح)." };
    }
    return { action: "create", reply: reply || "راجع الموعد ثم اضغط «إضافة للتقويم».", drafts };
  }
  if (data.action === "list") {
    const from = isDate(data.range?.from) ? parseDay(data.range.from) : parseDay(riyadhDayKey(now));
    const toDay = isDate(data.range?.to) ? parseDay(data.range.to) : from;
    const to = fromRiyadhDateTime(riyadhDayKey(toDay), "23:59:59");
    return { action: "list", reply, from, to: to < from ? new Date(from.getTime() + 86_399_000) : to };
  }
  return { action: data.action === "none" ? "none" : "clarify", reply: reply || "وضّح طلبك من فضلك." };
}

export function draftEnd(d: AppointmentDraft): Date {
  if (d.allDay) {
    return fromRiyadhDateTime(riyadhDayKey(d.start), "23:59:59");
  }
  return new Date(d.start.getTime() + d.durationMinutes * 60_000);
}

/** نص التذكير للعرض: «لحظة الموعد، قبل ساعة…» */
export function reminderLabel(m: number): string {
  if (m === 0) return "في وقته";
  if (m % 1440 === 0) return m === 1440 ? "قبل يوم" : `قبل ${m / 1440} أيام`;
  if (m % 60 === 0) return m === 60 ? "قبل ساعة" : `قبل ${m / 60} ساعات`;
  return `قبل ${m} دقيقة`;
}

/** يحفظ المسودة كموعد بنفس بنية نموذج «موعد جديد» */
export async function saveDraft(
  d: AppointmentDraft,
  ctx: { lawyerId: string; userId: string | null; cases: CaseOption[]; clients: ClientOption[] },
): Promise<void> {
  const client = ctx.clients.find((c) => c.id === d.clientId);
  const linkedCase = ctx.cases.find((c) => c.id === d.caseId);
  const start = d.start;
  const now = new Date().toISOString();

  await addDoc(collection(db, "appointments"), {
    lawyerId: ctx.lawyerId,
    title: d.title,
    description: d.notes,
    type: d.type,
    startAt: start.toISOString(),
    endAt: draftEnd(d).toISOString(),
    allDay: d.allDay,
    timezone: "Asia/Riyadh",
    location: d.location,
    isOnline: false,
    meetingUrl: null,
    clientId: client ? client.id : null,
    clientName: client?.label ?? null,
    caseId: linkedCase ? linkedCase.id : null,
    caseTitle: linkedCase?.label ?? null,
    caseNumber: linkedCase?.caseNumber || null,
    organizerId: ctx.userId,
    organizerName: localStorage.getItem("userName") ?? null,
    attendees: [],
    reminders: d.remindMinutesBefore.map((m) => ({ minutesBefore: m, channels: ["IN_APP"] })),
    recurrence: d.repeat ? { freq: d.repeat, interval: 1, count: d.repeatCount, until: null } : null,
    recurrenceParentId: null,
    status: "SCHEDULED",
    outcome: null,
    color: null,
    source: "AI_ASSISTANT",
    createdAt: now,
    createdBy: ctx.userId,
    updatedAt: now,
    deletedAt: null,
  });

  await writeAudit({
    action: "CREATE", entity: "appointment", entityId: null,
    entityLabel: `${d.title} — ${riyadhDayKey(start)}`,
    after: {
      النوع: APPOINTMENT_TYPE_LABELS_AR[d.type],
      الوقت: d.allDay ? "يوم كامل" : formatRiyadhTime(start),
      العميل: client?.label ?? "—",
      القضية: linkedCase?.label ?? "غير مرتبط",
      المصدر: "المساعد الذكي",
    },
  });

  if (typeof window !== "undefined") window.dispatchEvent(new Event(APPOINTMENTS_CHANGED_EVENT));
}
