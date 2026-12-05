/**
 * الرجوع من صفحة الدفع عند ميسر (/billing/return?ref=...).
 * ما نثق بأي شيء في الرابط: نسأل السيرفر، والسيرفر يتأكد من ميسر مباشرة ثم يفعّل الاشتراك.
 * خارج /app عمداً — المكتب اللي انتهت تجربته (الدخول مقفل) يرجع هنا بعد الدفع.
 */

import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { verifyPayment, type BillingPayment } from "../lib/subscriptionBilling";
import { refreshOfficeSubscription } from "../lib/session";

const MAX_TRIES = 15; // ~40 ثانية — ميسر قد يتأخر لحظات في تأكيد الدفع

export default function BillingReturn() {
  const [params] = useSearchParams();
  const ref = params.get("ref") || "";
  const navigate = useNavigate();
  const [payment, setPayment] = useState<BillingPayment | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!/^[a-f0-9]{32}$/.test(ref)) return;
    let cancelled = false;
    const check = async (attempt: number) => {
      try {
        const p = await verifyPayment(ref);
        if (cancelled) return;
        setPayment(p);
        setTries(attempt);
        if (p.status === "applied") {
          await refreshOfficeSubscription().catch(() => false);
          return;
        }
        if (p.status === "initiated" && attempt < MAX_TRIES) timer.current = window.setTimeout(() => void check(attempt + 1), 2500);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "تعذّر التحقق من الدفع.");
      }
    };
    void check(1);
    return () => { cancelled = true; window.clearTimeout(timer.current); };
  }, [ref]);

  if (localStorage.getItem("isAuthenticated") !== "true") return <Navigate to="/login" replace />;

  const done = payment?.status === "applied";
  const waiting = !error && (!payment || (payment.status === "initiated" && tries < MAX_TRIES) || payment.status === "paid");
  const failed = !!error || (payment && ["failed", "expired", "canceled", "voided", "refunded"].includes(payment.status));

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-4 font-['Tajawal'] text-ink" dir="rtl">
      <div className="w-full max-w-md rounded-3xl border border-gray-200 bg-surface p-8 text-center shadow-xl">
        {!/^[a-f0-9]{32}$/.test(ref) ? (
          <>
            <XCircle className="mx-auto mb-4 h-14 w-14 text-red-500" />
            <h1 className="text-xl font-black">رابط غير صالح</h1>
            <Link to="/app/subscription" className="mt-6 inline-block text-sm font-bold text-blue-700 hover:underline">العودة لصفحة الاشتراك</Link>
          </>
        ) : done ? (
          <>
            <CheckCircle2 className="mx-auto mb-4 h-16 w-16 text-emerald-600" />
            <h1 className="text-2xl font-black">تم الدفع وتفعيل اشتراكك</h1>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">
              {payment?.planName} — {payment?.amount.toLocaleString("en")} {payment?.currency === "SAR" ? "ر.س" : payment?.currency}
              {payment?.subscriptionExpiry && <><br />ساري حتى {new Date(payment.subscriptionExpiry).toLocaleDateString("ar-EG-u-nu-latn", { dateStyle: "long" })}</>}
            </p>
            <button type="button" onClick={() => navigate("/app/dashboard", { replace: true })}
              className="mt-6 w-full rounded-2xl bg-navy py-3 text-sm font-bold text-white hover:bg-navy/90">
              الذهاب للوحة التحكم
            </button>
          </>
        ) : failed ? (
          <>
            <XCircle className="mx-auto mb-4 h-14 w-14 text-red-500" />
            <h1 className="text-xl font-black">لم يكتمل الدفع</h1>
            <p className="mt-3 text-sm text-gray-600">{error || "انتهت صلاحية صفحة الدفع أو أُلغيت. لم يُخصم أي مبلغ لهذه العملية."}</p>
            <Link to="/app/subscription" className="mt-6 inline-block rounded-2xl bg-navy px-6 py-3 text-sm font-bold text-white hover:bg-navy/90">المحاولة مرة أخرى</Link>
          </>
        ) : waiting ? (
          <>
            <Loader2 className="mx-auto mb-4 h-12 w-12 animate-spin text-navy-2" />
            <h1 className="text-xl font-black">جاري تأكيد الدفع…</h1>
            <p className="mt-3 text-sm text-gray-600">نتأكد من ميسر مباشرة. لا تغلق الصفحة.</p>
          </>
        ) : (
          <>
            <Clock className="mx-auto mb-4 h-14 w-14 text-amber-500" />
            <h1 className="text-xl font-black">لم يصلنا تأكيد الدفع بعد</h1>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">
              لو أكملت الدفع، سيتفعّل اشتراكك تلقائياً خلال دقائق حين يصلنا الإشعار من ميسر. ولو لم تكمله، لم يُخصم شيء.
            </p>
            <button type="button" onClick={() => window.location.reload()}
              className="mt-6 w-full rounded-2xl bg-navy py-3 text-sm font-bold text-white hover:bg-navy/90">تحقق مرة أخرى</button>
            <Link to="/app/subscription" className="mt-3 inline-block text-sm text-gray-500 hover:underline">العودة لصفحة الاشتراك</Link>
          </>
        )}
      </div>
    </div>
  );
}
