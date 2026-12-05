/**
 * «الاشتراك والدفع» لمالك المكتب: الباقة الحالية وتاريخ انتهائها، التجديد أو الترقية
 * (دفع إلكتروني عبر ميسر أو طلب يدوي)، وسجل المدفوعات.
 */

import { useEffect, useState } from "react";
import { CreditCard, Loader2, Receipt } from "lucide-react";
import { doc, getDoc } from "@/lib/store";
import { db } from "../lib/firebase";
import PlanPicker, { currencyForCountry, type PendingPlanRequest } from "../components/PlanPicker";
import { BILLING_LABELS, STATUS_META, loadPlans, subscriptionStatus, type SubscriptionPlan } from "../lib/subscriptionPlans";
import { BILLING_STATUS_LABELS, listBillingPayments, type BillingPayment } from "../lib/subscriptionBilling";

interface OfficeDoc {
  name?: string;
  email?: string;
  phone?: string;
  country?: string;
  planId?: string;
  subscriptionBilling?: string;
  subscriptionExpiry?: string;
  pendingPlanRequest?: PendingPlanRequest | null;
}

const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("ar-EG-u-nu-latn", { dateStyle: "long" }) : "—");

export default function OfficeSubscription() {
  const officeId = localStorage.getItem("lawyerId") || "";
  const [office, setOffice] = useState<OfficeDoc | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [payments, setPayments] = useState<BillingPayment[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!officeId) return;
    getDoc(doc(db, "users", officeId))
      .then((s) => setOffice((s.data() as OfficeDoc) || {}))
      .catch(() => setError("تعذّر تحميل بيانات الاشتراك."));
    loadPlans().then(setPlans).catch(() => setPlans([]));
    listBillingPayments().then(setPayments).catch(() => setPayments([]));
  }, [officeId]);

  if (!office) {
    return (
      <div className="flex justify-center py-20 text-gray-400">
        {error ? <p className="text-red-600">{error}</p> : <Loader2 className="animate-spin" />}
      </div>
    );
  }

  const plan = plans.find((p) => p.id === office.planId) ?? null;
  const status = subscriptionStatus(office, plan);
  const meta = STATUS_META[status];

  return (
    <div className="space-y-6 font-['Tajawal']" dir="rtl">
      <div>
        <h1 className="text-2xl font-black text-ink">الاشتراك والدفع</h1>
        <p className="mt-1 text-sm text-gray-500">باقتك الحالية، والتجديد أو الترقية، وسجل المدفوعات.</p>
      </div>

      <div className="flex flex-wrap items-center gap-6 rounded-3xl border border-gray-200 bg-surface p-6">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy/10 text-ink"><CreditCard size={22} /></span>
        <div>
          <p className="text-xs text-gray-500">الباقة الحالية</p>
          <p className="text-lg font-black text-ink">{plan?.name || (office.subscriptionBilling === "trial" ? "الفترة التجريبية" : "—")}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">نوع الاشتراك</p>
          <p className="font-bold text-ink">{BILLING_LABELS[(office.subscriptionBilling as keyof typeof BILLING_LABELS) || "monthly"] || "—"}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">ينتهي في</p>
          <p className="font-bold text-ink">{fmtDate(office.subscriptionExpiry)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${meta.className}`}>{meta.label}</span>
      </div>

      <div>
        <h2 className="mb-1 text-lg font-bold text-ink">التجديد أو الترقية</h2>
        <p className="mb-4 text-xs text-gray-500">
          تجديد نفس باقتك قبل انتهائها يُضاف فوق المدة المتبقية — ما تخسر أي يوم. أما الانتقال لباقة أخرى فيبدأ مدة جديدة من يوم الدفع.
        </p>
        <PlanPicker
          requester={{ uid: officeId, name: office.name || "", email: office.email || "", phone: office.phone || "" }}
          currency={currencyForCountry(office.country)}
          pending={office.pendingPlanRequest ?? null}
        />
      </div>

      <div className="overflow-hidden rounded-3xl border border-gray-200 bg-surface">
        <h2 className="flex items-center gap-2 border-b border-gray-100 p-5 text-lg font-bold text-ink"><Receipt size={18} /> سجل المدفوعات الإلكترونية</h2>
        {payments === null ? (
          <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" /></div>
        ) : payments.length === 0 ? (
          <p className="p-6 text-sm text-gray-400">لا توجد مدفوعات إلكترونية بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>{["التاريخ", "الباقة", "المبلغ", "الحالة", "ساري حتى", "المرجع"].map((h) => <th key={h} className="p-3 text-right">{h}</th>)}</tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.ref} className="border-t border-gray-100">
                    <td className="whitespace-nowrap p-3">{fmtDate(p.createdAt)}</td>
                    <td className="p-3">{p.planName}</td>
                    <td className="whitespace-nowrap p-3 font-bold">{p.amount.toLocaleString("en")} {p.currency === "SAR" ? "ر.س" : p.currency}</td>
                    <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${BILLING_STATUS_LABELS[p.status]?.className || ""}`}>{BILLING_STATUS_LABELS[p.status]?.label || p.status}</span></td>
                    <td className="whitespace-nowrap p-3">{p.status === "applied" ? fmtDate(p.subscriptionExpiry) : "—"}</td>
                    <td className="p-3 font-mono text-xs text-gray-400" dir="ltr">{p.ref.slice(0, 8).toUpperCase()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
