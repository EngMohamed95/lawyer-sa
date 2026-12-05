/**
 * الدفع الإلكتروني للاشتراكات عبر ميسر — public/api/_lib/routes_billing.php.
 * السعر يُحسب على السيرفر من الباقة، والتفعيل يحصل بعد ما يتأكد السيرفر من ميسر مباشرة.
 */

import { apiRequest } from "./authApi";

export interface BillingConfig {
  enabled: boolean;
  mode: "test" | "live" | null;
  currency: "SAR";
  provider: "moyasar";
}

export type BillingStatus = "initiated" | "paid" | "applied" | "failed" | "expired" | "canceled" | "voided" | "refunded";

export interface BillingPayment {
  ref: string;
  planId: string;
  planName: string;
  billing: string;
  amount: number;
  currency: string;
  status: BillingStatus;
  subscriptionExpiry: string | null;
  createdAt: string;
  paidAt: string | null;
  office?: { id: string; name: string | null; email: string | null };
}

let configPromise: Promise<BillingConfig> | null = null;

/** هل الدفع الإلكتروني مفعّل؟ (يُسأل مرة واحدة لكل تحميل للصفحة) */
export function getBillingConfig(): Promise<BillingConfig> {
  configPromise ??= apiRequest<BillingConfig>("GET", "billing/config").catch(() => {
    configPromise = null;
    return { enabled: false, mode: null, currency: "SAR", provider: "moyasar" } as BillingConfig;
  });
  return configPromise;
}

/** يبدأ الدفع لباقة وينقل المتصفح لصفحة الدفع عند ميسر */
export async function startCheckout(planId: string): Promise<void> {
  const { url } = await apiRequest<{ url: string; ref: string }>("POST", "billing/checkout", { planId });
  window.location.assign(url);
}

export async function verifyPayment(ref: string): Promise<BillingPayment> {
  return (await apiRequest<{ payment: BillingPayment }>("POST", "billing/verify", { ref })).payment;
}

export async function listBillingPayments(): Promise<BillingPayment[]> {
  return (await apiRequest<{ payments: BillingPayment[] }>("GET", "billing/payments")).payments;
}

export const BILLING_STATUS_LABELS: Record<BillingStatus, { label: string; className: string }> = {
  applied: { label: "مدفوع ومفعّل", className: "bg-emerald-100 text-emerald-700" },
  paid: { label: "مدفوع — بانتظار التفعيل", className: "bg-amber-100 text-amber-700" },
  initiated: { label: "لم يكتمل الدفع", className: "bg-slate-100 text-slate-600" },
  failed: { label: "فشل", className: "bg-red-100 text-red-600" },
  expired: { label: "انتهت صلاحية الفاتورة", className: "bg-slate-100 text-slate-500" },
  canceled: { label: "ملغاة", className: "bg-slate-100 text-slate-500" },
  voided: { label: "ملغاة", className: "bg-slate-100 text-slate-500" },
  refunded: { label: "مستردّة", className: "bg-purple-100 text-purple-700" },
};
