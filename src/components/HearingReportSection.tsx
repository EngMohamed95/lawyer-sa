/**
 * تقرير الجلسة — بنفس فكرة كتابة المذكرة: عنوان، مختصر المطلوب، مرفقات،
 * صفحة محرر بترويسة المكتب، ولوحة المساعد الذكي بجوارها.
 * التقارير تُحفظ في سجل الجلسة (hearing.aiReports) وتُنزَّل Word أو PDF.
 */

import { useState } from "react";
import { Download, FileText, Info, Loader2, Paperclip, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import RichTextEditor, { type LetterheadVisibility } from "./RichTextEditor";
import MemoAiPanel, { MemoAttachmentsField, addAttachmentFiles, type AiAttachment } from "./MemoAiPanel";
import { downloadWordDoc } from "../lib/wordExport";
import { ensureHtml2pdf, stripUnsupportedColorsOnClone } from "../lib/reportUtils";
import { renderMemoLetterheadFooter, renderMemoLetterheadHeader } from "../lib/letterhead";
import { useOfficeSettings } from "../lib/officeSettings";

interface AiReport {
  id: string;
  title: string;
  html: string;
  /** مختصر ما طلبه المحامي — يعود عند تعديل التقرير */
  brief?: string;
  createdAt: string;
  /** false = يُطبع على ورق أبيض بدون ترويسة وتذييل المكتب */
  letterhead?: LetterheadVisibility;
}

interface MinutesFile {
  id: string;
  url: string;
  name: string;
}

interface HearingReportSectionProps {
  caseData: any;
  hearing: any;
  onUpdated: (patch: Partial<{ aiReports: AiReport[] }>) => Promise<void>;
}

const REPORT_LABEL = "تقرير الجلسة";

/** نوع الملف من امتداده — الملفات المرفوعة قد تعود بنوع عام لا يميّزه المساعد */
const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain",
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export default function HearingReportSection({ caseData, hearing, onUpdated }: HearingReportSectionProps) {
  const office = useOfficeSettings();
  const reports: AiReport[] = hearing.aiReports || [];
  const minutesFiles: MinutesFile[] = hearing.minutesFiles || [];
  const defaultTitle = `تقرير جلسة ${hearing.hearingDate || ""}`.trim();

  // null = لا تحرير، "new" = تقرير جديد، وإلا معرّف التقرير قيد التعديل
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [html, setHtml] = useState("");
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const [loadingMinutesId, setLoadingMinutesId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [letterhead, setLetterhead] = useState<LetterheadVisibility>({ header: true, footer: true });

  // بيانات القضية كما يقرؤها المساعد الذكي — مكمّلة ببيانات الجلسة
  const aiCaseData = {
    ...caseData,
    courtName: hearing.court || caseData?.courtName,
    courtCircle: hearing.circuit || caseData?.courtCircle,
    plaintiffName: hearing.plaintiffName || caseData?.plaintiffName,
    defendantName: hearing.defendantName || caseData?.defendantName,
  };

  const startEditing = (report: AiReport | null) => {
    setEditingId(report ? report.id : "new");
    setTitle(report?.title || defaultTitle);
    setBrief(report?.brief || "");
    setHtml(report?.html || "");
    setLetterhead({ header: true, footer: true, ...report?.letterhead });
    setAttachments([]);
    setError(null);
  };

  const stopEditing = () => {
    setEditingId(null);
    setTitle("");
    setBrief("");
    setHtml("");
    setAttachments([]);
  };

  /** يضيف محضر ضبط مرفوعاً سابقاً لمرفقات المساعد */
  const addMinutesFile = async (mf: MinutesFile) => {
    setLoadingMinutesId(mf.id);
    setError(null);
    try {
      const blob = await (await fetch(mf.url)).blob();
      const ext = mf.name.split(".").pop()?.toLowerCase() || "";
      const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : MIME_BY_EXT[ext] || blob.type;
      const { next, error } = await addAttachmentFiles(attachments, [new window.File([blob], mf.name, { type })]);
      setAttachments(next);
      if (error) setError(error);
    } catch (err) {
      console.error("تعذّر قراءة ملف محضر مرفوع سابقاً:", mf.name, err);
      setError(`تعذّر تحميل «${mf.name}».`);
    } finally {
      setLoadingMinutesId(null);
    }
  };

  const buildDraftPrompt = () => {
    const traineeNames: string[] = hearing.traineeNames || [];
    return `أنت محامٍ خبير تُعِدّ تقرير جلسة رسمياً وموثّقاً بلغة عربية فصحى قانونية، بصيغة HTML منسقة (فقرات <p>، عناوين <h3>، قوائم <ul><li>، نصوص عريضة <strong>) بدون كود هيكلي كامل <html> أو <body> — فقط المحتوى الداخلي المنسق.

بيانات القضية والجلسة:
- عنوان القضية: ${caseData?.title || "غير محدد"}
- رقم القضية: ${caseData?.caseNumber || "غير محدد"}
- المحكمة: ${hearing.court || "غير محدد"}
- الدائرة: ${hearing.circuit || "غير محدد"}
- تاريخ الجلسة: ${hearing.hearingDate || "غير محدد"}
- المدعي: ${hearing.plaintiffName || "غير محدد"}
- المدعى عليه: ${hearing.defendantName || "غير محدد"}
- المحامي المسؤول: ${hearing.assignedLawyerName || "غير محدد"}
- المستشار: ${hearing.assignedConsultantName || "لا يوجد"}
- المتدرب: ${traineeNames.length > 0 ? traineeNames.join("، ") : "لا يوجد"}

ملخص الجلسة: ${hearing.requiredActions || "غير مذكور"}
قرار الجلسة (النتيجة): ${hearing.result || "غير مذكور"}
نص محضر الضبط المكتوب: ${hearing.minutesText || "لا يوجد"}
${brief.trim() ? `\nمختصر ما يريده المحامي من هذا التقرير (التزم به): ${brief.trim()}\n` : ""}
ملاحظة: عنوان التقرير وجدول (رقم القضية، تاريخ الجلسة، المحكمة، المدعي، المدعى عليه) يُطبعان تلقائياً أعلى الصفحة — لا تكررهما.

المطلوب: اكتب "تقرير الجلسة" الكامل، يشمل: فقرة «الأطراف» تذكر المدعي والمدعى عليه بالاسم وصفة موكّلنا منهما ومن حضر عن كل طرف، ملخص فريق العمل، سرد ما دار في الجلسة استناداً لكل ما سبق وللمرفقات، القرار الصادر أو المآل، وأخيراً التوصيات أو الخطوات القادمة المقترحة.`;
  };

  const handleSave = async () => {
    if (!html.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const finalTitle = title.trim() || defaultTitle;
      const extra = brief.trim() ? { brief: brief.trim() } : {};
      if (editingId && editingId !== "new") {
        const updated = reports.map((r) => {
          if (r.id !== editingId) return r;
          const { brief: _old, ...rest } = r;
          return { ...rest, title: finalTitle, html, letterhead, ...extra };
        });
        await onUpdated({ aiReports: updated });
      } else {
        const newReport: AiReport = { id: crypto.randomUUID(), title: finalTitle, html, letterhead, ...extra, createdAt: new Date().toISOString() };
        await onUpdated({ aiReports: [...reports, newReport] });
      }
      stopEditing();
    } catch (err: any) {
      console.error(err);
      setError("تعذّر حفظ التقرير: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /** عنوان التقرير وبيانات القضية والأطراف — يظهر أعلى صفحة المحرر وفي ملفات Word/PDF بنفس الشكل */
  const reportInfoHtml = (reportTitle: string) => {
    const cell = "padding:6px 10px;border:1px solid #e5e7eb;";
    const head = `${cell}background:#f3f4f6;font-weight:bold;color:#192a56;width:22%;`;
    const v = (s?: string) => escapeHtml(s || "---");
    const court = [hearing.court, hearing.circuit].filter(Boolean).join(" — ");
    return `
      <div style="padding: 20px 40px 0; direction: rtl; text-align: right; font-family: 'Tajawal', 'Traditional Arabic', sans-serif;">
        <h1 style="text-align: center; color: #192a56; border-bottom: 2px solid #273c75; padding-bottom: 10px; font-size: 20pt; margin: 0 0 14px;">${escapeHtml(reportTitle)}</h1>
        <table style="width:100%;border-collapse:collapse;font-size:11pt;margin-bottom:8px;">
          <tr><td style="${head}">رقم القضية</td><td style="${cell}">${v(caseData?.caseNumber)}</td>
              <td style="${head}">تاريخ الجلسة</td><td style="${cell}">${v(hearing.hearingDate)}</td></tr>
          <tr><td style="${head}">المحكمة</td><td style="${cell}" colspan="3">${v(court)}</td></tr>
          <tr><td style="${head}">المدعي</td><td style="${cell}" colspan="3">${v(aiCaseData.plaintiffName)}</td></tr>
          <tr><td style="${head}">المدعى عليه</td><td style="${cell}" colspan="3">${v(aiCaseData.defendantName)}</td></tr>
        </table>
      </div>`;
  };

  /** صفحة التقرير الكاملة: ترويسة المكتب + العنوان + بيانات القضية والأطراف + المحتوى + التذييل */
  const documentHtml = (reportTitle: string, body: string, lh: LetterheadVisibility = { header: true, footer: true }) => `
    <div style="font-family: 'Tajawal', 'Traditional Arabic', sans-serif; line-height: 1.8; direction: rtl; text-align: right; background:#fff;">
      ${lh.header ? renderMemoLetterheadHeader(office.officeProfile) : ""}
      ${reportInfoHtml(reportTitle)}
      <div style="padding: 16px 40px 30px;">
        <div style="font-size: 13pt; text-align: justify;">${body}</div>
      </div>
      ${lh.footer ? renderMemoLetterheadFooter(office.officeProfile) : ""}
    </div>`;

  const exportWord = (reportTitle: string, body: string, lh?: LetterheadVisibility) =>
    downloadWordDoc(documentHtml(reportTitle, body, lh), reportTitle);

  const exportPdf = async (key: string, reportTitle: string, body: string, lh?: LetterheadVisibility) => {
    setExporting(key);
    setError(null);
    const element = document.createElement("div");
    try {
      await ensureHtml2pdf();
      element.innerHTML = documentHtml(reportTitle, body, lh);
      document.body.appendChild(element);
      await (window as any).html2pdf().from(element).set({
        margin: 10,
        filename: `${reportTitle}.pdf`,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, onclone: stripUnsupportedColorsOnClone },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["css", "legacy"] },
      }).save();
    } catch (err) {
      console.error("PDF export error:", err);
      setError("تعذّر إنشاء ملف PDF. تحقق من الاتصال ثم أعد المحاولة.");
    } finally {
      element.remove();
      setExporting(null);
    }
  };

  // ───────────── وضع الكتابة: نفس تخطيط كتابة المذكرة ─────────────
  if (editingId) {
    const currentTitle = title.trim() || defaultTitle;
    return (
      <div className="space-y-6" dir="rtl">
        {/* يمين: بيانات التقرير والمرفقات والمساعد الذكي — يسار: صفحة المحرر بترويسة المكتب (على الجوال المحرر أولاً) */}
        <div className="grid grid-cols-1 lg:grid-cols-[22rem_minmax(0,1fr)] gap-5 items-start lg:items-stretch">
          <div className="rounded-2xl bg-gray-100 border border-gray-200 p-3 sm:p-6 lg:order-last lg:flex lg:flex-col">
            {!office.officeProfile.name && (
              <div className="mx-auto max-w-[850px] mb-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <Info size={14} className="shrink-0" />
                الترويسة تعرض بيانات افتراضية — أكمل اسم المكتب وشعاره وهواتفه من الإعدادات ← مطبوعات المكتب.
              </div>
            )}
            <div className="w-full bg-surface shadow-md">
              <RichTextEditor
                value={html}
                onChange={setHtml}
                placeholder="اكتب التقرير هنا أو اطلب صياغته من المساعد الذكي..."
                headerHtml={renderMemoLetterheadHeader(office.officeProfile)}
                infoHtml={reportInfoHtml(currentTitle)}
                footerHtml={renderMemoLetterheadFooter(office.officeProfile)}
                letterhead={letterhead}
                onLetterheadChange={setLetterhead}
                a4
              />
            </div>
          </div>
          <div className="space-y-4">
          <div className="rounded-2xl border border-gray-200 bg-surface p-4 space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-bold text-ink">عنوان التقرير</label>
              <Input className="bg-gray-50" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={defaultTitle} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-ink">مختصر المطلوب</label>
              <textarea
                rows={3}
                placeholder="اكتب باختصار ما تريده من التقرير، مثل: التركيز على طلبات الخصم وموعد الجلسة القادمة..."
                className="w-full resize-y rounded-md border border-input bg-gray-50 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
              />
              <p className="text-[11px] text-gray-400">يعتمد عليه المساعد الذكي عند الصياغة.</p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-ink">المرفقات</label>
              <MemoAttachmentsField
                attachments={attachments}
                onChange={setAttachments}
                extra={minutesFiles.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold text-gray-500">أو أضف من محاضر الضبط المرفوعة:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {minutesFiles.map((mf) => {
                        const added = attachments.some((a) => a.name === mf.name);
                        return (
                          <button key={mf.id} type="button" disabled={added || loadingMinutesId !== null} onClick={() => addMinutesFile(mf)}
                            className="flex items-center gap-1 rounded-full border border-gray-200 bg-surface px-2.5 py-1 text-[11px] text-gray-700 hover:border-purple-300 disabled:opacity-50">
                            {loadingMinutesId === mf.id ? <Loader2 size={11} className="animate-spin" /> : <Paperclip size={11} />}
                            <span className="max-w-[10rem] truncate">{mf.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              />
            </div>
          </div>
          <MemoAiPanel
            caseData={aiCaseData}
            memoTypeLabel={REPORT_LABEL}
            editorHtml={html}
            brief={brief}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            buildDraftPrompt={buildDraftPrompt}
            onInsert={(part) => setHtml((prev) => (prev ? `${prev}\n${part}` : part))}
            onReplace={(part) => {
              if (html && !confirm("سيُستبدل محتوى المحرر بالكامل بهذا النص. متابعة؟")) return;
              setHtml(part);
            }}
          />
          </div>
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2 pt-4 border-t border-gray-100">
          <Button type="button" variant="outline" onClick={stopEditing}>إلغاء</Button>
          <Button type="button" variant="outline" disabled={!html.trim()} onClick={() => exportWord(currentTitle, html, letterhead)} className="border-gray-200 text-gray-700">
            <Download className="ml-2 h-4 w-4" /> تنزيل Word
          </Button>
          <Button type="button" variant="outline" disabled={!html.trim() || exporting !== null} onClick={() => exportPdf("editor", currentTitle, html, letterhead)} className="border-gray-200 text-gray-700">
            {exporting === "editor" ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : <Download className="ml-2 h-4 w-4" />} تنزيل PDF
          </Button>
          <Button type="button" disabled={saving || !html.trim()} onClick={handleSave} className="bg-navy hover:bg-navy/90 text-white font-bold">
            {saving ? <Loader2 className="ml-2 h-4 w-4 animate-spin" /> : <Save className="ml-2 h-4 w-4" />}
            حفظ في سجل الجلسة
          </Button>
        </div>
      </div>
    );
  }

  // ───────────── سجل التقارير المحفوظة ─────────────
  return (
    <div className="space-y-4" dir="rtl">
      {reports.length > 0 ? (
        <div className="space-y-2">
          {reports.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-gray-100 bg-gray-50/60">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 text-purple-500 shrink-0" />
                <span className="text-sm text-ink font-medium truncate">{r.title}</span>
                <span className="text-[10px] text-gray-400 shrink-0">{new Date(r.createdAt).toLocaleDateString("ar-EG")}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px] text-blue-700" onClick={() => startEditing(r)}>
                  تعديل
                </Button>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px] text-gray-700" onClick={() => exportWord(r.title, r.html, r.letterhead)}>
                  <Download className="h-3.5 w-3.5 ml-1" /> Word
                </Button>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px] text-gray-700" disabled={exporting !== null} onClick={() => exportPdf(r.id, r.title, r.html, r.letterhead)}>
                  {exporting === r.id ? <Loader2 className="h-3.5 w-3.5 ml-1 animate-spin" /> : <Download className="h-3.5 w-3.5 ml-1" />} PDF
                </Button>
                <button type="button" onClick={() => onUpdated({ aiReports: reports.filter((x) => x.id !== r.id) })}
                  className="text-gray-400 hover:text-red-600 p-1" title="حذف">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-400">لا توجد تقارير محفوظة لهذه الجلسة بعد.</p>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}

      <Button type="button" onClick={() => startEditing(null)} className="bg-purple-600 hover:bg-purple-700 text-white font-bold">
        <Plus className="ml-2 h-4 w-4" /> كتابة تقرير جلسة جديد
      </Button>
    </div>
  );
}
