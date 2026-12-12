/**
 * منبّه التذكيرات اللحظي — يعرض نافذة صغيرة (وإشعار المتصفح إن سُمح) لحظة حلول
 * تذكير موعد أنشأه المستخدم نفسه، مثل «ذكرني بعد دقيقتين…».
 *
 * محرك التنبيهات العام يفحص كل نصف ساعة فلا يصلح للتذكيرات القريبة؛ هذا المكوّن
 * يقرأ مواعيد المستخدم القادمة كل ٥ دقائق (وفور إضافة موعد) ويفحص محلياً كل ١٥ ثانية.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { BellRing, X, AlarmClock } from "lucide-react";
import { collection, getDocs, query, where } from "@/lib/store";
import { db } from "../lib/firebase";
import { expandRecurrence, type Appointment } from "../lib/calendar";
import { APPOINTMENTS_CHANGED_EVENT, reminderLabel } from "../lib/aiScheduler";

interface Due { key: string; title: string; start: string; minutesBefore: number }

const FIRED_KEY = "mz_fired_reminders";
const SNOOZE_MIN = 10;
/** تذكير «في وقته» يظل صالحاً للعرض ١٥ دقيقة بعد موعده (لو كان الجهاز نائماً) */
const GRACE_MS = 15 * 60_000;

function readFired(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(FIRED_KEY) || "{}"); } catch { return {}; }
}
function markFired(key: string, until = Date.now()): void {
  const all = readFired();
  all[key] = until;
  // تنظيف ما مضى عليه أكثر من يومين
  const cutoff = Date.now() - 2 * 86_400_000;
  for (const k of Object.keys(all)) if (all[k] < cutoff) delete all[k];
  try { localStorage.setItem(FIRED_KEY, JSON.stringify(all)); } catch { /* ممتلئ — لا يضر */ }
}

function beep(): void {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* المتصفح منع الصوت قبل أي تفاعل — النافذة تكفي */ }
}

export default function ReminderAlerts() {
  const lawyerId = localStorage.getItem("lawyerId");
  const userId = localStorage.getItem("userId");
  const appts = useRef<Appointment[]>([]);
  const [due, setDue] = useState<Due[]>([]);

  const load = useCallback(async () => {
    if (!lawyerId || !userId) return;
    try {
      const snap = await getDocs(query(collection(db, "appointments"),
        where("lawyerId", "==", lawyerId), where("organizerId", "==", userId)));
      appts.current = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Appointment))
        .filter((a) => !(a as any).deletedAt && !["CANCELLED", "COMPLETED"].includes(String(a.status)));
    } catch { /* التذكيرات مساعدة — فشل القراءة لا يعطّل الواجهة */ }
  }, [lawyerId, userId]);

  const check = useCallback(() => {
    const now = Date.now();
    const fired = readFired();
    const found: Due[] = [];
    const winStart = new Date(now - 2 * 86_400_000);
    const winEnd = new Date(now + 31 * 86_400_000);
    for (const a of appts.current) {
      const reminders = (a.reminders as { minutesBefore: number }[] | undefined) ?? [];
      if (!reminders.length) continue;
      for (const ev of expandRecurrence(a, winStart, winEnd)) {
        const startMs = new Date(ev.start).getTime();
        for (const r of reminders) {
          const m = Number(r?.minutesBefore) || 0;
          const fireAt = startMs - m * 60_000;
          const key = `${ev.id}|${ev.start}|${m}`;
          const expires = m === 0 ? startMs + GRACE_MS : startMs;
          // كل تذكير يُعرض مرة واحدة فقط (المفتاح يُسجَّل لحظة العرض)
          if (now >= fireAt && now < expires && !fired[key]) {
            found.push({ key, title: ev.title, start: ev.start, minutesBefore: m });
          }
        }
      }
    }
    if (!found.length) return;
    setDue((prev) => {
      const fresh = found.filter((f) => !prev.some((p) => p.key === f.key));
      if (!fresh.length) return prev;
      beep();
      for (const f of fresh) {
        markFired(f.key); // يُعتبر «معروضاً» فلا يتكرر بعد إعادة التحميل
        if ("Notification" in window && Notification.permission === "granted") {
          try { new Notification(`⏰ ${f.title}`, { body: reminderLabel(f.minutesBefore), tag: f.key }); } catch { /* */ }
        }
      }
      return [...prev, ...fresh];
    });
  }, []);

  useEffect(() => {
    void load().then(check);
    const reload = setInterval(() => void load().then(check), 5 * 60_000);
    const tick = setInterval(check, 15_000);
    const onChange = () => void load().then(check);
    window.addEventListener(APPOINTMENTS_CHANGED_EVENT, onChange);
    return () => { clearInterval(reload); clearInterval(tick); window.removeEventListener(APPOINTMENTS_CHANGED_EVENT, onChange); };
  }, [load, check]);

  const dismiss = (key: string) => setDue((d) => d.filter((x) => x.key !== key));

  /** غفوة: يُخفى الآن ويعود بعد ١٠ دقائق كتذكير «في وقته» جديد */
  const snooze = (item: Due) => {
    const again = Date.now() + SNOOZE_MIN * 60_000;
    setDue((d) => d.filter((x) => x.key !== item.key));
    setTimeout(() => {
      beep();
      setDue((d) => [...d, { ...item, key: `${item.key}|snooze${again}`, minutesBefore: 0 }]);
    }, SNOOZE_MIN * 60_000);
  };

  if (!due.length) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[120] flex flex-col gap-3 w-[min(92vw,22rem)] font-['Tajawal']" dir="rtl">
      {due.map((d) => (
        <div key={d.key} role="alert" className="rounded-2xl border border-amber-300 bg-surface shadow-2xl p-4 animate-in slide-in-from-bottom-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <BellRing size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-amber-700">تذكير · {reminderLabel(d.minutesBefore)}</p>
              <p className="font-bold text-ink leading-snug mt-0.5">{d.title}</p>
              <p className="text-xs text-gray-500 mt-1">
                {new Date(d.start).toLocaleString("ar-EG", { weekday: "long", hour: "2-digit", minute: "2-digit" })}
              </p>
            </div>
            <button onClick={() => dismiss(d.key)} className="p-1 text-gray-400 hover:text-gray-700" title="إغلاق"><X size={16} /></button>
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={() => dismiss(d.key)} className="flex-1 py-1.5 rounded-lg bg-navy text-white text-xs font-bold hover:bg-navy/90">تم</button>
            <button onClick={() => snooze(d)} className="flex-1 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 flex items-center justify-center gap-1">
              <AlarmClock size={13} /> بعد {SNOOZE_MIN} دقائق
            </button>
            <Link to="/app/calendar" onClick={() => dismiss(d.key)} className="py-1.5 px-3 rounded-lg text-xs font-bold text-ink-2 hover:underline">التقويم</Link>
          </div>
        </div>
      ))}
    </div>
  );
}
