/**
 * ترويسة وتذييل موحّدان لكل مستند مطبوع أو مُصدَّر (تقارير، مذكرات، PDF، Word).
 *
 * كل مكتب (tenant) له شعاره واسمه وعنوانه ورقمه الخاص المحفوظ في
 * OfficeProfile — هذا ما يظهر في الترويسة. شعار موازين يظهر كعلامة
 * "صادر عبر" صغيرة، فلا يُنافس هوية المكتب لكنه يبقى حاضراً كمصدر النظام.
 *
 * نسختان لكل عنصر:
 *  - renderLetterheadHeader/Footer: تعتمد Flexbox — للطباعة عبر المتصفح
 *    ولتوليد PDF عبر html2canvas (يدعمها هذا المستودع فعلاً في تقرير القضية).
 *  - ...WordSafe: تعتمد الجداول فقط — Word لا يفهم Flexbox.
 */

import type { OfficeProfile } from "./officeSettings";

/** رمز الشعار المربّع — نسخة فاتحة للخلفيات الكحلية ونسخة داكنة للخلفيات البيضاء */
const PLATFORM_MARK_LIGHT_URL = "/logo-mark-light.png";
const PLATFORM_MARK_URL = "/logo-mark.png";
const BRAND_DARK = "#192a56";
const BRAND_DARK_2 = "#273c75";
const BRAND_GOLD = "#273c75";

export interface LetterheadHeaderOptions {
  /** نص صغير أعلى يمين الترويسة (مثال: "نسخة العميل") */
  kicker?: string;
  /** عنوان المستند يُعرض كبيراً وسط الترويسة (اختياري — بعض المستندات تعرض عنوانها بنفسها أسفل الترويسة) */
  documentLabel?: string;
}

export interface LetterheadFooterOptions {
  /** رابط ختم المكتب الرسمي — يُطبع أعلى يسار التذييل إن وُجد */
  stampUrl?: string | null;
  /** ملاحظة صغيرة إضافية أسفل التذييل (مثال: تنويه سرية المستند) */
  note?: string;
}

function contactLine(profile: OfficeProfile): string {
  return [profile.address, profile.phone].filter(Boolean).join(" · ");
}

function initial(profile: OfficeProfile): string {
  return (profile.name || "مكتب").trim().charAt(0) || "م";
}

/** ترويسة احترافية بتدرّج كحلي داكن + شعار المكتب — للطباعة المباشرة و PDF */
export function renderLetterheadHeader(profile: OfficeProfile, opts: LetterheadHeaderOptions = {}): string {
  const officeLogo = profile.logoUrl
    ? `<img src="${profile.logoUrl}" alt="شعار المكتب" style="width:54px; height:54px; object-fit:contain; background:#fff; border-radius:12px; padding:5px;" />`
    : `<div style="width:54px; height:54px; border-radius:12px; background:rgba(255,255,255,0.14); display:flex; align-items:center; justify-content:center; font-size:20pt; font-weight:bold; color:#fff;">${initial(profile)}</div>`;

  const contact = contactLine(profile);

  return `
    <div style="font-family:'Tajawal',sans-serif; direction:rtl;">
      <div style="background:linear-gradient(135deg, ${BRAND_DARK} 0%, ${BRAND_DARK_2} 100%); padding:24px 40px; color:#fff;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:16px;">
          <div style="display:flex; align-items:center; gap:14px; min-width:0;">
            ${officeLogo}
            <div style="min-width:0;">
              <div style="font-size:15pt; font-weight:bold; white-space:nowrap;">${profile.name || "مكتب المحاماة"}</div>
              ${contact ? `<div style="font-size:9pt; color:rgba(255,255,255,0.8); margin-top:2px;">${contact}</div>` : ""}
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="text-align:left; font-size:8.5pt; color:#e5e5e5; white-space:nowrap;">
              ${opts.kicker ? `<div style="font-weight:bold; color:#fff;">${opts.kicker}</div>` : ""}
              <div>${new Date().toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" })}</div>
              ${profile.crNumber ? `<div>س.ت: ${profile.crNumber}</div>` : ""}
            </div>
            <img src="${PLATFORM_MARK_LIGHT_URL}" alt="موازين" style="width:32px; height:32px; object-fit:contain; opacity:0.85;" />
          </div>
        </div>
        ${opts.documentLabel ? `<div style="margin-top:14px; text-align:center; font-size:14pt; font-weight:bold;">${opts.documentLabel}</div>` : ""}
      </div>
      <div style="height:4px; background:linear-gradient(90deg, ${BRAND_GOLD} 0%, #8b9bc9 50%, ${BRAND_GOLD} 100%);"></div>
    </div>
  `;
}

/** تذييل احترافي: ختم اختياري، خط ذهبي فاصل، بيانات تواصل المكتب، وعلامة موازين صغيرة */
export function renderLetterheadFooter(profile: OfficeProfile, opts: LetterheadFooterOptions = {}): string {
  const parts = [profile.name, profile.address, profile.phone].filter(Boolean);

  return `
    <div style="font-family:'Tajawal',sans-serif; direction:rtl;">
      ${opts.stampUrl ? `
        <div style="padding:20px 40px 0; display:flex; justify-content:flex-start;">
          <img src="${opts.stampUrl}" alt="ختم المكتب" style="width:100px; opacity:0.92;" />
        </div>
      ` : ""}
      <div style="height:2px; background:${BRAND_GOLD}; opacity:0.45; margin:18px 40px 0;"></div>
      <div style="padding:12px 40px 24px; display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:8pt; color:#8a8a8a;">
        <div>${parts.join("  —  ")}</div>
        <div style="display:flex; align-items:center; gap:6px;">
          <span>صادر إلكترونياً عبر</span>
          <img src="${PLATFORM_MARK_URL}" alt="موازين" style="width:15px; height:15px; object-fit:contain; opacity:0.7;" />
          <span style="font-weight:bold; color:${BRAND_DARK};">موازين</span>
        </div>
      </div>
      ${opts.note ? `<div style="padding:0 40px 20px; font-size:7.5pt; color:#aaa; text-align:center;">${opts.note}</div>` : ""}
    </div>
  `;
}

/* ────────────────────────── ترويسة المذكرات الرسمية ────────────────────────── */

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export interface MemoLetterheadOptions {
  /** معاينة الإعدادات: كل قيمة عنصر قابل للكتابة يحمل اسم حقله في data-field */
  editable?: boolean;
}

export type EditableField = Exclude<keyof OfficeProfile, "logoUrl">;

function memoField(profile: OfficeProfile, key: EditableField, edit: boolean, placeholder: string): string {
  const v = escapeHtml(profile[key] || "");
  return edit
    ? `<span data-field="${key}" data-placeholder="${escapeHtml(placeholder)}" contenteditable="plaintext-only" spellcheck="false">${v}</span>`
    : v;
}

/**
 * ترويسة رسمية للمذكرات والصحف المقدَّمة للمحاكم: خلفية بيضاء، الاسم العربي يميناً،
 * الشعار في الوسط، الاسم الإنجليزي ووسائل التواصل يساراً، وخط مزدوج ذهبي/أخضر.
 * جداول فقط — فتظهر متطابقة في المحرر والطباعة و PDF و Word.
 */
export function renderMemoLetterheadHeader(profile: OfficeProfile, opts: MemoLetterheadOptions = {}): string {
  const edit = !!opts.editable;
  const f = (key: EditableField, placeholder: string) => memoField(profile, key, edit, placeholder);
  const name = edit ? f("name", "اسم المكتب") : escapeHtml(profile.name || "مكتب المحاماة");
  const logoInner = profile.logoUrl
    ? `<img src="${escapeHtml(profile.logoUrl)}" alt="شعار المكتب" width="80" height="80" style="width:80px; height:80px; object-fit:contain; display:block; margin:0 auto;" />`
    : `<div style="width:68px; height:68px; line-height:64px; margin:0 auto; border:2px solid ${BRAND_GOLD}; border-radius:50%; text-align:center; font-size:26pt; font-weight:bold; color:${BRAND_DARK}; font-family:'Amiri',serif;">${escapeHtml(initial(profile))}</div>`;
  const logo = edit ? `<div data-field="logo" title="اضغط لتغيير الشعار" style="cursor:pointer;">${logoInner}</div>` : logoInner;

  // في وضع التحرير تظهر كل السطور حتى الفارغة، ليُكتب فيها مباشرة
  const arLines = [
    (edit || profile.licenseNumber) && `ترخيص مزاولة المحاماة رقم: ${f("licenseNumber", "رقم الترخيص")}`,
    (edit || profile.crNumber) && `السجل التجاري: ${f("crNumber", "رقم السجل")}`,
  ].filter(Boolean);
  const enLines = [
    (edit || profile.phone) && `Tel: ${f("phone", "phone")}`,
    (edit || profile.phone2) && `Tel: ${f("phone2", "another phone")}`,
    (edit || profile.email) && f("email", "email@example.com"),
  ].filter(Boolean);

  return `
    <div style="font-family:'Tajawal',sans-serif; direction:rtl; padding:26px 36px 0; background:#fff;">
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr>
          <td style="width:40%; vertical-align:middle; text-align:right;">
            <div style="font-size:17pt; font-weight:bold; color:${BRAND_DARK}; line-height:1.3;">${name}</div>
            ${arLines.map((l) => `<div style="font-size:8.5pt; color:#666; margin-top:2px;">${l}</div>`).join("")}
          </td>
          <td style="width:20%; vertical-align:middle; text-align:center;">${logo}</td>
          <td style="width:40%; vertical-align:middle; text-align:left; direction:ltr;">
            ${edit || profile.nameEn ? `<div style="font-size:13pt; font-weight:bold; color:${BRAND_DARK}; font-family:Georgia,'Times New Roman',serif; letter-spacing:0.5px; line-height:1.3;">${f("nameEn", "Office name in English")}</div>` : ""}
            ${enLines.map((l) => `<div style="font-size:8.5pt; color:#666; margin-top:2px; font-family:Arial,sans-serif;">${l}</div>`).join("")}
          </td>
        </tr>
      </table>
      <div style="height:3px; background:${BRAND_GOLD}; margin-top:16px;"></div>
      <div style="height:1px; background:${BRAND_DARK}; margin-top:2px;"></div>
    </div>
  `;
}

/** تذييل رسمي للمذكرات: خط مزدوج، ثم العنوان والهواتف والبريد والسجل في سطر واحد، وختم اختياري */
export function renderMemoLetterheadFooter(profile: OfficeProfile, opts: { stampUrl?: string | null } & MemoLetterheadOptions = {}): string {
  const edit = !!opts.editable;
  const f = (key: EditableField, placeholder: string) => memoField(profile, key, edit, placeholder);
  // الأرقام في كتلة واحدة باتجاه LTR — وإلا عكس اتجاه RTL ترتيبها حول الفاصل
  const phones = edit
    ? [f("phone", "phone"), f("phone2", "another phone")]
    : [profile.phone, profile.phone2].filter(Boolean).map((p) => escapeHtml(p));
  const parts = [
    (edit || profile.address) && f("address", "عنوان المكتب"),
    phones.length && `هاتف: <span dir="ltr" style="unicode-bidi:isolate;">${phones.join(" / ")}</span>`,
    (edit || profile.email) && `<span dir="ltr">${f("email", "email@example.com")}</span>`,
    (edit || profile.crNumber) && `س.ت: ${f("crNumber", "رقم السجل")}`,
  ].filter(Boolean);

  return `
    <div style="font-family:'Tajawal',sans-serif; direction:rtl; padding:0 36px 22px; background:#fff;">
      ${opts.stampUrl ? `<div style="text-align:left; padding-bottom:8px;"><img src="${escapeHtml(opts.stampUrl)}" alt="ختم المكتب" width="100" style="width:100px; opacity:0.92;" /></div>` : ""}
      <div style="height:1px; background:${BRAND_DARK};"></div>
      <div style="height:3px; background:${BRAND_GOLD}; margin-top:2px;"></div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr>
          <td style="text-align:center; font-size:8.5pt; color:#555; padding-top:9px; line-height:1.7;">
            ${parts.length ? parts.join(`<span style="color:${BRAND_GOLD}; padding:0 8px;">|</span>`) : escapeHtml(profile.name || "")}
          </td>
        </tr>
      </table>
    </div>
  `;
}

/**
 * طباعة مذكرة بترويسة المكتب وتذييله على كل صفحة.
 * الترويسة والتذييل fixed فيتكرران في كل صفحة مطبوعة، وفراغات thead/tfoot بنفس
 * ارتفاعهما تمنع تداخلهما مع النص. @page بلا هوامش يخفي تاريخ المتصفح وعنوانه،
 * و print-color-adjust يطبع خطوط الترويسة الملونة (خلفيات) كما تظهر.
 */
export function printMemoDocument(opts: {
  title: string;
  meta?: string;
  contentHtml: string;
  profile: OfficeProfile;
  stampUrl?: string | null;
  /** false = ورقة بدون ترويسة/تذييل (هامش عادي مكانهما). الافتراضي: يظهران */
  header?: boolean;
  footer?: boolean;
  /** نافذة فُتحت مسبقاً داخل نقرة المستخدم (قبل أي await) كي لا يحجبها مانع النوافذ المنبثقة */
  win?: Window | null;
}): boolean {
  const showHeader = opts.header !== false;
  const showFooter = opts.footer !== false;
  const w = opts.win && !opts.win.closed ? opts.win : window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(`<!doctype html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(opts.title || "ورقة مروّسة")}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700&display=swap" />
<style>
  @page { size: A4; margin: 0; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: 'Tajawal', serif; line-height: 1.8; color: #111; }
  .lh-header { position: fixed; top: 0; left: 0; right: 0; }
  .lh-footer { position: fixed; bottom: 0; left: 0; right: 0; }
  table.lh-page { width: 100%; border-collapse: collapse; }
  table.lh-page > tbody > tr > td { padding: 18px 50px; }
  h1.lh-title { text-align: center; color: #192a56; border-bottom: 2px solid #273c75; padding-bottom: 10px; margin: 0 0 12px; font-size: 20pt; }
  .lh-meta { color: #666; margin-bottom: 24px; border-bottom: 1px solid #eee; padding-bottom: 10px; font-size: 10pt; }
  .lh-content { font-size: 14pt; text-align: justify; }
  .lh-content img { max-width: 100%; }
  @media screen { body { max-width: 210mm; margin: 0 auto; box-shadow: 0 0 12px rgba(0,0,0,.15); } }
</style>
</head>
<body>
  ${showHeader ? `<div class="lh-header">${renderMemoLetterheadHeader(opts.profile)}</div>` : ""}
  ${showFooter ? `<div class="lh-footer">${renderMemoLetterheadFooter(opts.profile, { stampUrl: opts.stampUrl ?? null })}</div>` : ""}
  <table class="lh-page">
    <thead><tr><td><div id="lh-head-space"></div></td></tr></thead>
    <tfoot><tr><td><div id="lh-foot-space"></div></td></tr></tfoot>
    <tbody><tr><td>
      ${opts.title ? `<h1 class="lh-title">${escapeHtml(opts.title)}</h1>` : ""}
      ${opts.meta ? `<div class="lh-meta">${escapeHtml(opts.meta)}</div>` : ""}
      <div class="lh-content">${opts.contentHtml}</div>
    </td></tr></tbody>
  </table>
  <script>
    window.onload = function () {
      var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      ready.then(function () {
        // بدون ترويسة/تذييل: هامش 15mm مكانهما (الصفحة بلا هوامش @page)
        var h = document.querySelector('.lh-header'), f = document.querySelector('.lh-footer');
        document.getElementById('lh-head-space').style.height = h ? h.offsetHeight + 'px' : '15mm';
        document.getElementById('lh-foot-space').style.height = f ? f.offsetHeight + 'px' : '15mm';
        setTimeout(function () { window.print(); window.close(); }, 150);
      });
    };
  </script>
</body>
</html>`);
  w.document.close();
  return true;
}

/**
 * تُستدعى مباشرةً داخل حدث النقر (قبل أي await): تفتح نافذة الطباعة فوراً برسالة انتظار،
 * لأن المتصفحات (خاصة Safari والجوال) تحجب window.open إن جاء بعد عملية حفظ غير متزامنة.
 */
export function openPrintWindow(): Window | null {
  const w = window.open("", "_blank");
  if (w) {
    w.document.write('<!doctype html><html dir="rtl"><body style="font-family:Tahoma,sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;color:#555">جارٍ تجهيز المذكرة للطباعة…</body></html>');
  }
  return w;
}

/** نسخة متوافقة مع Word (جداول فقط، بلا Flexbox) — لتصدير .doc حصراً */
export function renderLetterheadHeaderWordSafe(profile: OfficeProfile, opts: LetterheadHeaderOptions = {}): string {
  const logoCell = profile.logoUrl
    ? `<img src="${profile.logoUrl}" alt="شعار المكتب" width="54" height="54" style="object-fit:contain;" />`
    : "";
  const contact = contactLine(profile);

  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; background:${BRAND_DARK}; color:#fff; font-family:'Tajawal',sans-serif;">
      <tr>
        <td style="padding:16px 20px 16px 0; width:70px;">${logoCell}</td>
        <td style="padding:16px 0; text-align:right;">
          <div style="font-size:16pt; font-weight:bold;">${profile.name || "مكتب المحاماة"}</div>
          ${contact ? `<div style="font-size:10pt; color:rgba(255,255,255,0.8);">${contact}</div>` : ""}
        </td>
        <td style="padding:16px 20px; text-align:left; font-size:9pt; color:#e5e5e5; white-space:nowrap;">
          ${new Date().toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" })}
        </td>
      </tr>
    </table>
    <div style="height:4px; background:${BRAND_GOLD};"></div>
    ${opts.documentLabel ? `<h1 style="text-align:center; color:${BRAND_DARK}; font-size:16pt; margin:20px 0 4px;">${opts.documentLabel}</h1>` : ""}
  `;
}

/** نسخة متوافقة مع Word للتذييل */
export function renderLetterheadFooterWordSafe(profile: OfficeProfile, opts: LetterheadFooterOptions = {}): string {
  const parts = [profile.name, profile.address, profile.phone].filter(Boolean);

  return `
    <div style="margin-top:40px; font-family:'Tajawal',sans-serif;">
      ${opts.stampUrl ? `<div><img src="${opts.stampUrl}" alt="ختم المكتب" width="100" style="opacity:0.92;" /></div>` : ""}
      <hr style="border:none; border-top:2px solid ${BRAND_GOLD}; opacity:0.5; margin:16px 0;" />
      <table width="100%" style="font-size:8pt; color:#888;">
        <tr>
          <td style="text-align:right;">${parts.join(" — ")}</td>
          <td style="text-align:left;">صادر إلكترونياً عبر موازين</td>
        </tr>
      </table>
    </div>
  `;
}
