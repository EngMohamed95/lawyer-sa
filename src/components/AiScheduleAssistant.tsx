/**
 * نافذة «مساعد المواعيد الذكي» — تُفتح من أي صفحة (زر في الشريط العلوي والتقويم).
 * يكتب المستخدم أو يتحدث: «ذكرني بكرة الساعة ٦ بمراجعة ملف القضية»، فيقترح المساعد
 * الموعد ويعرضه للتأكيد ثم يحفظه في التقويم. ويعرض المواعيد عند السؤال عنها.
 */

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  Sparkles, X, Send, Mic, MicOff, CalendarDays, CalendarPlus, Bell, Briefcase,
  ShieldCheck, Loader2, Check, AlertTriangle, MessageSquareText, Repeat, Clock,
} from "lucide-react";
import { usePermissions } from "../lib/usePermissions";
import { fetchCaseOptions, fetchClientOptions, type CaseOption, type ClientOption } from "../lib/links";
import {
  APPOINTMENT_TYPE_LABELS_AR, RECURRENCE_LABELS_AR, SOURCE_LABELS_AR, SOURCE_DOT,
  aggregateCalendar, addDays, findConflicts, timeLabel, type CalendarEvent,
} from "../lib/calendar";
import {
  askScheduler, draftEnd, reminderLabel, saveDraft, APPOINTMENTS_CHANGED_EVENT,
  type AppointmentDraft, type ChatTurn,
} from "../lib/aiScheduler";
import { formatRiyadhDate } from "../lib/riyadhTime";

interface Msg {
  id: string;
  role: "user" | "assistant";
  text: string;
  drafts?: { draft: AppointmentDraft; state: "pending" | "saving" | "saved" | "cancelled" }[];
  events?: CalendarEvent[];
  error?: boolean;
}

const QUICK = [
  { icon: CalendarDays, label: "مواعيدي اليوم وغداً", text: "ما هي مواعيدي اليوم وغداً؟", send: true },
  { icon: Bell, label: "ذكرني بعد ساعة بـ…", text: "ذكرني بعد ساعة بـ", send: false },
  { icon: Briefcase, label: "موعد مع عميل…", text: "أضف موعد اجتماع مع العميل ", send: false },
];

const newId = () => Math.random().toString(36).slice(2);

const dateLabel = (d: Date) =>
  formatRiyadhDate(d, { weekday: "long", day: "numeric", month: "long" });

/** التعرّف على الكلام من المتصفح (Chrome/Edge/Safari) — غير متاح في Firefox */
function getRecognition(): any | null {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) return null;
  const r = new SR();
  r.lang = "ar-SA";
  r.interimResults = true;
  r.continuous = false;
  return r;
}

export default function AiScheduleAssistant({ onClose }: { onClose: () => void }) {
  const perms = usePermissions();
  const canCreate = ["FULL", "ASSIGNED"].includes(perms.scopeOf("appointment.manage"));
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const recRef = useRef<any>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const voiceSupported = typeof window !== "undefined" &&
    !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const loadEvents = async () => {
    if (!perms.lawyerId) return;
    const today = new Date();
    try {
      setEvents(await aggregateCalendar(perms.lawyerId, { windowStart: addDays(today, -2), windowEnd: addDays(today, 120) }));
    } catch { /* العرض والتعارض مساعدان فقط */ }
  };

  useEffect(() => {
    if (!perms.lawyerId) return;
    const id = perms.lawyerId;
    void Promise.all([fetchCaseOptions(id), fetchClientOptions(id)])
      .then(([cs, cl]) => { setCases(cs); setClients(cl); })
      .catch(() => { /* المساعد يعمل بدون ربط بالقضايا */ });
    void loadEvents();
    const onChange = () => void loadEvents();
    window.addEventListener(APPOINTMENTS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(APPOINTMENTS_CHANGED_EVENT, onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perms.lawyerId]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); recRef.current?.abort?.(); };
  }, [onClose]);

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || busy) return;
    setInput("");
    const history: ChatTurn[] = messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.text }));
    setMessages((m) => [...m, { id: newId(), role: "user", text }]);
    setBusy(true);
    try {
      const res = await askScheduler(history, text, { cases, clients });
      if (res.action === "create") {
        setMessages((m) => [...m, {
          id: newId(), role: "assistant", text: res.reply,
          drafts: res.drafts.map((draft) => ({ draft, state: "pending" as const })),
        }]);
      } else if (res.action === "list") {
        const from = res.from.getTime(), to = res.to.getTime();
        const inRange = events
          .filter((e) => { const s = new Date(e.start).getTime(); return s >= from && s <= to; })
          .sort((a, b) => a.start.localeCompare(b.start));
        setMessages((m) => [...m, {
          id: newId(), role: "assistant",
          text: res.reply || (inRange.length ? `لديك ${inRange.length} موعد/حدث في هذه الفترة:` : "لا توجد مواعيد في هذه الفترة."),
          events: inRange,
        }]);
      } else {
        setMessages((m) => [...m, { id: newId(), role: "assistant", text: res.reply }]);
      }
    } catch (err) {
      setMessages((m) => [...m, { id: newId(), role: "assistant", text: err instanceof Error ? err.message : "تعذّر الاتصال بالمساعد.", error: true }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const setDraftState = (msgId: string, idx: number, state: "pending" | "saving" | "saved" | "cancelled") =>
    setMessages((all) => all.map((m) => m.id !== msgId || !m.drafts ? m : {
      ...m, drafts: m.drafts.map((d, i) => (i === idx ? { ...d, state } : d)),
    }));

  const confirmDraft = async (msgId: string, idx: number, draft: AppointmentDraft) => {
    if (!perms.lawyerId) return;
    setDraftState(msgId, idx, "saving");
    try {
      await saveDraft(draft, { lawyerId: perms.lawyerId, userId: perms.userId, cases, clients });
      setDraftState(msgId, idx, "saved");
      // إشعارات المتصفح تظهر التذكير حتى لو كان التبويب في الخلفية
      if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
    } catch {
      setDraftState(msgId, idx, "pending");
      setMessages((m) => [...m, { id: newId(), role: "assistant", text: "تعذّر حفظ الموعد. تحقق من الاتصال ثم أعد المحاولة.", error: true }]);
    }
  };

  const toggleVoice = () => {
    if (listening) { recRef.current?.stop(); return; }
    const rec = getRecognition();
    if (!rec) return;
    recRef.current = rec;
    const base = input ? `${input} ` : "";
    rec.onresult = (e: any) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      setInput(base + t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const caseName = (id: string | null) => cases.find((c) => c.id === id);
  const clientName = (id: string | null) => clients.find((c) => c.id === id)?.label;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm font-['Tajawal']" dir="rtl" onClick={onClose}>
      <div className="bg-surface rounded-3xl w-full max-w-3xl h-[92vh] flex flex-col shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* الرأس */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3">
          <div className="w-11 h-11 shrink-0 rounded-full bg-navy text-white flex items-center justify-center"><Sparkles size={20} /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-black text-ink">مساعد المواعيد الذكي</h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-gray-200 text-gray-600 flex items-center gap-1">
                <CalendarDays size={11} /> يدعم التذكيرات والتقويم
              </span>
            </div>
            <p className="text-xs text-gray-500 truncate">جدولة مواعيدك وتذكيراتك بالكتابة أو الصوت</p>
          </div>
          <Link to="/app/calendar" onClick={onClose}
            className="hidden sm:flex items-center gap-1 px-3 py-1.5 rounded-full border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50">
            <CalendarDays size={14} /> فتح التقويم
          </Link>
          <button onClick={onClose} className="p-2 rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="إغلاق"><X size={18} /></button>
        </div>

        <div className="mx-4 mt-3 flex items-start gap-2 rounded-xl bg-blue-50/70 border border-blue-100 px-3 py-2 text-xs text-blue-900">
          <ShieldCheck size={15} className="shrink-0 mt-0.5" />
          <span>اكتب أو تحدّث بطلبك، مثل: «ذكرني بعد دقيقتين باتصال مهم» أو «موعد مع العميل يوم الخميس الساعة ١١». يُعرض الموعد عليك للتأكيد قبل إضافته للتقويم.</span>
        </div>

        {/* المحادثة */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center gap-3">
              <MessageSquareText size={36} className="text-gray-300" />
              <p className="font-bold text-ink">ابدأ محادثة جديدة مع مساعد المواعيد</p>
              <p className="text-xs text-gray-500">اطلب جدولة موعد أو تذكير بالكتابة أو الصوت، أو اسأل عن مواعيدك</p>
              <div className="flex flex-wrap justify-center gap-2 mt-2">
                {QUICK.map((q) => (
                  <button key={q.label} type="button"
                    onClick={() => (q.send ? void send(q.text) : (setInput(q.text), inputRef.current?.focus()))}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 hover:border-gray-300">
                    <q.icon size={14} className="text-ink-2" /> {q.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[88%] space-y-2 ${m.role === "user" ? "" : "w-full sm:w-auto"}`}>
                {m.text && (
                  <div className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === "user" ? "bg-navy text-white rounded-br-sm"
                      : m.error ? "bg-red-50 text-red-700 border border-red-100" : "bg-gray-100 text-ink rounded-bl-sm"}`}>
                    {m.text}
                  </div>
                )}

                {m.drafts?.map(({ draft, state }, i) => {
                  const end = draftEnd(draft);
                  const conflicts = draft.allDay ? [] : findConflicts(events, draft.start.toISOString(), end.toISOString());
                  const kase = caseName(draft.caseId);
                  return (
                    <div key={i} className={`rounded-2xl border p-4 space-y-2 text-sm ${state === "saved" ? "border-green-200 bg-green-50/60" : state === "cancelled" ? "border-gray-200 bg-gray-50 opacity-60" : "border-blue-200 bg-surface shadow-sm"}`}>
                      <div className="flex items-start gap-2">
                        <CalendarPlus size={17} className="text-blue-600 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-ink">{draft.title}</p>
                          <p className="text-[11px] text-gray-500">{APPOINTMENT_TYPE_LABELS_AR[draft.type]}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700">
                        <span className="flex items-center gap-1"><CalendarDays size={13} /> {dateLabel(draft.start)}</span>
                        <span className="flex items-center gap-1"><Clock size={13} />
                          {draft.allDay ? "يوم كامل" : `${timeLabel(draft.start.toISOString())} – ${timeLabel(end.toISOString())}`}
                        </span>
                        {draft.remindMinutesBefore.length > 0 && (
                          <span className="flex items-center gap-1"><Bell size={13} /> {draft.remindMinutesBefore.map(reminderLabel).join("، ")}</span>
                        )}
                        {draft.repeat && (
                          <span className="flex items-center gap-1"><Repeat size={13} /> {RECURRENCE_LABELS_AR[draft.repeat]}{draft.repeatCount ? ` (${draft.repeatCount} مرة)` : ""}</span>
                        )}
                      </div>
                      {(kase || draft.clientId || draft.location || draft.notes) && (
                        <div className="text-xs text-gray-600 space-y-0.5">
                          {kase && <p>القضية: <b>{kase.caseNumber ? `${kase.caseNumber} — ` : ""}{kase.label}</b></p>}
                          {draft.clientId && <p>العميل: <b>{clientName(draft.clientId)}</b></p>}
                          {draft.location && <p>المكان: {draft.location}</p>}
                          {draft.notes && <p>ملاحظات: {draft.notes}</p>}
                        </div>
                      )}
                      {state === "pending" && conflicts.length > 0 && (
                        <p className="flex items-center gap-1 text-[11px] font-bold text-amber-700">
                          <AlertTriangle size={13} /> يتعارض مع: {conflicts.slice(0, 2).map((c) => c.event.title).join("، ")}
                        </p>
                      )}
                      {state === "pending" && draft.start.getTime() < Date.now() - 60_000 && (
                        <p className="flex items-center gap-1 text-[11px] font-bold text-amber-700"><AlertTriangle size={13} /> الوقت المحدد مضى بالفعل.</p>
                      )}

                      {state === "saved" ? (
                        <p className="flex items-center gap-1 text-xs font-bold text-green-700"><Check size={14} /> أُضيف إلى التقويم</p>
                      ) : state === "cancelled" ? (
                        <p className="text-xs text-gray-500">أُلغي</p>
                      ) : canCreate ? (
                        <div className="flex gap-2 pt-1">
                          <button type="button" disabled={state === "saving"} onClick={() => void confirmDraft(m.id, i, draft)}
                            className="flex items-center gap-1 px-4 py-1.5 rounded-lg bg-navy text-white text-xs font-bold hover:bg-navy/90 disabled:opacity-60">
                            {state === "saving" ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} إضافة للتقويم
                          </button>
                          <button type="button" disabled={state === "saving"} onClick={() => setDraftState(m.id, i, "cancelled")}
                            className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50">
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-red-600">لا تملك صلاحية إضافة المواعيد — راجع مدير المكتب.</p>
                      )}
                    </div>
                  );
                })}

                {m.events && m.events.length > 0 && (
                  <div className="rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
                    {m.events.slice(0, 30).map((e) => (
                      <div key={`${e.id}-${e.start}`} className="flex items-center gap-3 px-3 py-2 text-xs bg-surface">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${SOURCE_DOT[e.source]}`} />
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-ink truncate">{e.title}</p>
                          <p className="text-gray-500">{SOURCE_LABELS_AR[e.source]}{e.subtitle ? ` · ${e.subtitle}` : ""}</p>
                        </div>
                        <div className="text-left text-gray-600 shrink-0">
                          <p>{formatRiyadhDate(e.start, { weekday: "short", day: "numeric", month: "short" })}</p>
                          <p>{e.allDay ? "يوم كامل" : timeLabel(e.start)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {busy && (
            <div className="flex justify-end">
              <div className="px-4 py-2.5 rounded-2xl bg-gray-100 text-sm text-gray-500 flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" /> جارٍ التفكير…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* الإدخال */}
        <form className="p-4 border-t border-gray-100 space-y-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <div className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 focus-within:border-edge-2">
            <textarea
              ref={inputRef}
              autoFocus
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
              placeholder={listening ? "أنا أسمعك… تحدّث الآن" : "اكتب طلبك أو تحدث بالصوت… مثال: «ذكرني غداً الساعة ٦ مساءً بـ…»"}
              className="flex-1 resize-none bg-transparent text-sm focus:outline-none py-1"
            />
            {voiceSupported && (
              <button type="button" onClick={toggleVoice} title={listening ? "إيقاف التسجيل" : "تحدّث بالصوت"}
                className={`p-2 rounded-full shrink-0 ${listening ? "bg-red-500 text-white animate-pulse" : "text-gray-500 hover:bg-gray-200"}`}>
                {listening ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
            )}
          </div>
          <button type="submit" disabled={busy || !input.trim()}
            className="flex items-center gap-2 px-5 py-2 rounded-full bg-navy text-white text-sm font-bold hover:bg-navy/90 disabled:opacity-50">
            <Send size={15} /> إرسال
          </button>
        </form>
      </div>
    </div>
  );
}
