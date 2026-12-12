import { BrowserRouter as Router, Routes, Route, Outlet, Link, useLocation, Navigate, useNavigate } from "react-router";
import { LayoutDashboard, Users, Briefcase, Calendar, CheckSquare, Settings, Bell, Menu, Calculator, GraduationCap, BarChart, LogOut, Shield, CreditCard, Loader2, BookOpen, Sparkles, ChevronDown, ScrollText, Trash2, FileSignature, ReceiptText, Handshake, Timer, CalendarDays, Gavel, Headset, Lightbulb, Lock, Tag, Layers, UserCog, Sun, Moon } from "lucide-react";
import { useState, lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { collection, getDocs, query, where, collectionGroup } from "@/lib/store";
import { db } from "./lib/firebase";
import { usePermissions } from "./lib/usePermissions";
import { generateNotifications, loadPreferences, shouldAutoScan } from "./lib/notifications";
import { clearLocalSession, useAuthSession } from "./lib/useAuthSession";
import { loadOfficeSettings, useOfficeSettings } from "./lib/officeSettings";
import { loadOfficeLookups } from "./lib/officeLookups";
import { loadPlatformAiSettings } from "./lib/platformSettings";
import { roleLabel } from "./lib/roles";
import { isActiveTrial, isTrialLocked, logout, readOfficeSubscription, trialDaysLeft } from "./lib/session";
import { useTheme } from "./lib/theme";
import { motion, AnimatePresence } from "framer-motion";
import ReminderAlerts from "./components/ReminderAlerts";
const AiScheduleAssistant = lazy(() => import("./components/AiScheduleAssistant"));

// Standard Import for Critical Pages (Faster initial load)
import LandingPage from "./pages/LandingPage";
import Login from "./pages/Login";
import CreateAdmin from "./pages/CreateAdmin";

// أمان: مسار إنشاء المدير العام معطّل افتراضياً.
// كان مفتوحاً للجميع، فكان بإمكان أي زائر إنشاء حساب SUPER_ADMIN لنفسه.
// لتفعيله مؤقتاً: ضع VITE_ENABLE_CREATE_ADMIN=true في .env ثم أعده إلى false فوراً بعد الاستخدام.
const CREATE_ADMIN_ENABLED = import.meta.env.VITE_ENABLE_CREATE_ADMIN === "true";

/** عنصر في القائمة الجانبية — قد يحتوي قائمة فرعية */
interface NavItem {
  name: string;
  path: string;
  icon: ReactNode;
  hidden?: boolean;
  children?: NavItem[];
}

// Lazy Loading for Dashboard & App Pages
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Clients = lazy(() => import("./pages/Clients"));
const Cases = lazy(() => import("./pages/Cases"));
const CaseDetails = lazy(() => import("./pages/CaseDetails"));
const MemoWriter = lazy(() => import("./pages/MemoWriter"));
const Hearings = lazy(() => import("./pages/Hearings"));
const HearingDetails = lazy(() => import("./pages/HearingDetails"));
const Tasks = lazy(() => import("./pages/Tasks"));
const Documents = lazy(() => import("./pages/Documents"));
const Accounting = lazy(() => import("./pages/Accounting"));
const Trainees = lazy(() => import("./pages/Trainees"));
const Reports = lazy(() => import("./pages/Reports"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const Lawyers = lazy(() => import("./pages/Lawyers"));
const SubscriptionRequests = lazy(() => import("./pages/SubscriptionRequests"));
const SubscriptionPlans = lazy(() => import("./pages/SubscriptionPlans"));
const OfficeSubscriptions = lazy(() => import("./pages/OfficeSubscriptions"));
const PlatformAdmins = lazy(() => import("./pages/PlatformAdmins"));
const PlatformAiStatusBanner = lazy(() => import("./components/PlatformAiStatusBanner"));
const Signup = lazy(() => import("./pages/Signup"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
// كل المبالغ في النظام بالريال السعودي — يستبدل أي عملة قديمة محفوظة في المتصفح (حتى قبل تسجيل الدخول من جديد)
try { localStorage.setItem("sys_currency", "SAR"); } catch { /* تخزين المتصفح غير متاح */ }

const TrialExpired = lazy(() => import("./pages/TrialExpired"));
const BillingReturn = lazy(() => import("./pages/BillingReturn"));
const OfficeSubscription = lazy(() => import("./pages/OfficeSubscription"));
const LegalLibrary = lazy(() => import("./pages/LegalLibrary"));
const OfficeLawyers = lazy(() => import("./pages/OfficeLawyers"));
const Consultants = lazy(() => import("./pages/Consultants"));
const Team = lazy(() => import("./pages/Team"));
const AuditLog = lazy(() => import("./pages/AuditLog"));
const RecycleBin = lazy(() => import("./pages/RecycleBin"));
const Contracts = lazy(() => import("./pages/Contracts"));
const Invoices = lazy(() => import("./pages/Invoices"));
const FeeAgreements = lazy(() => import("./pages/FeeAgreements"));
const CalendarPage = lazy(() => import("./pages/Calendar"));
const NotificationsPage = lazy(() => import("./pages/Notifications"));
const TimeEntries = lazy(() => import("./pages/TimeEntries"));
const AiChat = lazy(() => import("./pages/AiChat"));
const SupportTickets = lazy(() => import("./pages/SupportTickets"));
const Suggestions = lazy(() => import("./pages/Suggestions"));

/** صفحات إدارة المنصة لمدير المنصة وحده — وقواعد Firestore تحميها على الخادم أيضاً */
function PlatformOnly({ children }: { children: ReactNode }) {
  return localStorage.getItem("userRole") === "SUPER_ADMIN" ? <>{children}</> : <Navigate to="/app/dashboard" replace />;
}

function Sidebar({ isOpen, onClose }: { isOpen: boolean, onClose: () => void }) {
  const location = useLocation();
  const perms = usePermissions();

  // بوابة الباقة منفصلة تماماً عن بوابة الدور: الدور يحدد "هل يحق له"،
  // والباقة تحدد "هل اشترك فيها". الشرطان يبقيان كما كانا بالضبط.
  const plan = localStorage.getItem("userPlan");
  const fullTrialAccess = isActiveTrial();
  const isBasic = plan === "BASIC" && !fullTrialAccess;
  const isPremium = plan === "PREMIUM" || fullTrialAccess;

  // حجب باقة BASIC للمهام والمستندات كان — ولا يزال — مقصوراً على LAWYER
  // و OFFICE_LAWYER دون المتدرب. سلوك قائم نحافظ عليه حرفياً.
  const paidRoleOnBasic = isBasic && (perms.role === "LAWYER" || perms.role === "OFFICE_LAWYER");

  // التقارير: صفحة التقارير الحالية تعرض أرقام المكتب كاملة (قضايا + أداء
  // محامين + مالية) بلا أي تصفية. فحتى تُنفَّذ نطاقات OWN و FINANCIAL في
  // الميزة 013، نقصرها على من يملك "كامل" فقط.
  // هذا يطابق سلوك النظام اليوم، ويمنع المحاسب من رؤية بيانات القضايا
  // (فصل الصلاحيات المالية عن القانونية — الوثيقة §خامساً).
  const canSeeFullReports = perms.scopeOf("report.view") === "FULL";

  // العقود والفواتير والأتعاب والساعات لصاحب المكتب (LAWYER) وحده
  const isOfficeOwner = perms.role === "LAWYER";

  const navItems: NavItem[] = [
    { name: "لوحة التحكم", path: "/app/dashboard", icon: <LayoutDashboard size={20} /> },
    { name: "المحامين", path: "/app/lawyers", icon: <Shield size={20} />, hidden: !perms.can("platform.manage") },
    // ── إدارة المنصة: الباقات واشتراكات المكاتب والمدفوعات وفريق الإدارة ──
    {
      name: "إدارة الاشتراكات",
      path: "/app/subscription-plans",
      icon: <Tag size={20} />,
      hidden: !perms.can("platform.manage"),
      children: [
        { name: "باقات الاشتراك والأسعار", path: "/app/subscription-plans", icon: <Layers size={18} />, hidden: !perms.can("platform.manage") },
        { name: "اشتراكات وكوتات المحامين", path: "/app/office-subscriptions", icon: <Users size={18} />, hidden: !perms.can("platform.manage") },
      ],
    },
    { name: "سجل المدفوعات والعمليات", path: "/app/subscriptions", icon: <CreditCard size={20} />, hidden: !perms.can("platform.manage") },
    { name: "فريق مديري المنصة", path: "/app/platform-admins", icon: <UserCog size={20} />, hidden: !perms.can("platform.manage") },

    // ── العمل القضائي ──
    { name: "القضايا", path: "/app/cases", icon: <Briefcase size={20} />, hidden: !perms.can("case.update") },
    { name: "الجلسات", path: "/app/hearings", icon: <Calendar size={20} />, hidden: !perms.can("hearing.manage") },
    { name: "المواعيد والتقويم", path: "/app/calendar", icon: <CalendarDays size={20} />, hidden: !perms.can("appointment.manage") },
    { name: "المهام", path: "/app/tasks", icon: <CheckSquare size={20} />, hidden: !perms.can("task.manage") || paidRoleOnBasic },

    // التنفيذ قسم مستقل بمساره /app/execution — قائمته وتفاصيله لا تمر بالقضايا.
    // بياناته ما زالت في مجموعة cases (type: "تنفيذ").
    { name: "التنفيذ", path: "/app/execution", icon: <Gavel size={20} />, hidden: !perms.can("case.update") },

    // نفس نموذج المذكرات في صفحة القضية، مع اختيار القضية التي تُحفظ تبعها
    { name: "كتابة مذكرة", path: "/app/memo-writer", icon: <FileSignature size={20} />, hidden: !perms.canCreate("memo.manage") },

    // المستندات أُزيلت من القائمة الجانبية — مسار /app/documents ما زال يعمل

    { name: "العقود", path: "/app/contracts", icon: <FileSignature size={20} />, hidden: !perms.can("contract.manage") || !isOfficeOwner },

    // ── المالية: الحسابات هي الجذر، وتحتها الفوترة والأتعاب والساعات ──
    {
      name: "الحسابات",
      path: "/app/accounting",
      icon: <Calculator size={20} />,
      hidden: !perms.can("finance.manage") || isBasic,
      children: [
        { name: "الفواتير", path: "/app/invoices", icon: <ReceiptText size={18} />, hidden: !perms.can("invoice.manage") || !isOfficeOwner },
        { name: "اتفاقيات الأتعاب", path: "/app/fee-agreements", icon: <Handshake size={18} />, hidden: !perms.can("invoice.manage") || !isOfficeOwner },
        { name: "تسجيل الساعات", path: "/app/time-entries", icon: <Timer size={18} />, hidden: !perms.can("invoice.manage") || !isOfficeOwner },
      ],
    },

    // ── فريق المكتب ──
    {
      name: "فريق المكتب",
      path: "/app/team",
      icon: <Users size={20} />,
      hidden: !perms.can("users.manage"),
      children: [
        { name: "المتدربين", path: "/app/trainees", icon: <GraduationCap size={18} />, hidden: !perms.can("trainee.manage") || isBasic },
        { name: "محامو المكتب", path: "/app/office-lawyers", icon: <Shield size={18} />, hidden: !perms.can("officelawyer.manage") || isBasic },
        { name: "المستشارون", path: "/app/consultants", icon: <Shield size={18} />, hidden: !perms.can("consultant.manage") || isBasic },
      ],
    },

    // ── التقارير والأدوات ──
    { name: "التقارير", path: "/app/reports", icon: <BarChart size={20} />, hidden: !canSeeFullReports || !isPremium },
    {
      name: "العملاء",
      path: "/app/clients",
      icon: <Users size={20} />,
      hidden: !perms.can("client.manage"),
    },
    { name: "المساعد الذكي", path: "/app/ai-chat", icon: <Sparkles size={20} />, hidden: !perms.can("ai.use") || !isPremium },
    { name: "المكتبة القانونية", path: "/app/library", icon: <BookOpen size={20} />, hidden: !perms.can("library.view") },
    { name: "المقترحات والتطوير", path: "/app/suggestions", icon: <Lightbulb size={20} /> },
    { name: "الدعم الفني والمساعدة", path: "/app/support/tickets", icon: <Headset size={20} /> },

    // ── إدارة النظام ──
    // سجل التدقيق وسلة المحذوفات انتقلا إلى تبويبين داخل الإعدادات لتخفيف
    // ازدحام القائمة. مساراهما /app/audit-log و /app/recycle-bin ما زالا
    // يعملان، فأي رابط محفوظ أو انتقال برمجي لا ينكسر.
    // الإعدادات لمدير المكتب ومدير المنصة، ولمن منحه المدير «مطبوعات المكتب»
    // (تغيير كلمة المرور للكل من قائمة الاسم أعلى الصفحة)
    // باقة المكتب وتجديدها والدفع الإلكتروني (ميسر) — لمالك المكتب
    { name: "الاشتراك والدفع", path: "/app/subscription", icon: <CreditCard size={20} />, hidden: !isOfficeOwner },
    { name: "الإعدادات", path: "/app/settings", icon: <Settings size={20} />, hidden: !canOpenSettings(perms) },
  ];

  // لو كان عنصر الأب مخفياً وله أبناء ظاهرون، نرفع الأبناء للمستوى الأعلى
  // حتى لا يفقد أي دور وصولاً كان يملكه (الشريك مثلاً يرى المتدربين
  // ومحامي المكتب لكنه لا يملك إدارة المستخدمين).
  const visibleNavItems = navItems.flatMap((item) => {
    const kids = (item.children ?? []).filter((c) => !c.hidden);
    if (item.hidden) return kids.map((c) => ({ ...c, children: undefined }));
    return [{ ...item, children: kids }];
  });

  const [openGroups, setOpenGroups] = useState<string[]>([]);

  // تُفتح المجموعة تلقائياً عند الدخول لأحد أبنائها، ويبقى للمستخدم حق طيّها
  useEffect(() => {
    const parent = navItems.find((i) => (i.children ?? []).some((c) => c.path === location.pathname));
    if (parent) setOpenGroups((g) => (g.includes(parent.path) ? g : [...g, parent.path]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const toggleGroup = (path: string) =>
    setOpenGroups((g) => (g.includes(path) ? g.filter((p) => p !== path) : [...g, path]));

  const isGroupOpen = (path: string) => openGroups.includes(path);

  return (
    <>
      {/* Mobile Overlay */}
      <div 
        className={`fixed inset-0 bg-black/50 z-40 transition-opacity md:hidden ${isOpen ? "opacity-100 visible" : "opacity-0 invisible"}`}
        onClick={onClose}
      />
      
      <aside className={`fixed md:sticky top-0 right-0 h-screen w-64 bg-navy text-white flex flex-col shadow-2xl transition-transform duration-300 z-50 md:translate-x-0 ${isOpen ? "translate-x-0" : "translate-x-full md:translate-x-0"}`}>
        <div className="p-8 flex flex-col items-center border-b border-white/10 relative">
          <button onClick={onClose} className="md:hidden absolute top-4 left-4 text-white/70 hover:text-white">
            <Menu size={24} />
          </button>
          <Link to="/" onClick={onClose}>
              <img src="/logo-light.png" alt="موازين" className="w-44 h-auto object-contain" />
          </Link>
        </div>
        <nav className="flex-1 py-4 overflow-y-auto">
          <ul className="space-y-1">
            {visibleNavItems.map((item) => {
              const kids = (item.children ?? []).filter(c => !c.hidden);
              // بعض العناصر (مثل "التنفيذ") تحمل معامل بحث ضمن مسارها؛ المقارنة
              // بالمسار الكامل (pathname + search) تُبقي التمييز صحيحاً للجميع.
              const fullPath = location.pathname + location.search;
              // صفحات التفاصيل تُبقي قسمها مضيئاً: /app/execution/:id ← التنفيذ، /app/cases/:id ← القضايا
              const isActive = fullPath === item.path || location.pathname.startsWith(`${item.path}/`);

              // لا قائمة فرعية ← عنصر عادي كما كان تماماً
              if (kids.length === 0) {
                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      onClick={onClose}
                      className={`flex items-center gap-3 px-6 py-3 transition-all duration-200 ${
                        isActive
                          ? "bg-navy-2/20 text-ink-2 border-r-4 border-edge-2 font-bold"
                          : "hover:bg-white/5 text-gray-300 hover:text-white"
                      }`}
                    >
                      {item.icon}
                      <span className="font-medium">{item.name}</span>
                    </Link>
                  </li>
                );
              }

              const expanded = isGroupOpen(item.path);
              return (
                <li key={item.path}>
                  <div
                    className={`flex items-center transition-all duration-200 ${
                      isActive
                        ? "bg-navy-2/20 text-ink-2 border-r-4 border-edge-2 font-bold"
                        : "hover:bg-white/5 text-gray-300 hover:text-white"
                    }`}
                  >
                    <Link to={item.path} onClick={onClose} className="flex items-center gap-3 px-6 py-3 flex-1 min-w-0">
                      {item.icon}
                      <span className="font-medium truncate">{item.name}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => toggleGroup(item.path)}
                      aria-expanded={expanded}
                      aria-label={expanded ? `طيّ ${item.name}` : `توسيع ${item.name}`}
                      className="px-4 py-3 text-current opacity-70 hover:opacity-100 shrink-0"
                    >
                      <ChevronDown size={16} className={`transition-transform ${expanded ? "" : "rotate-90"}`} />
                    </button>
                  </div>

                  {expanded && (
                    <ul className="bg-black/15">
                      {kids.map((child) => (
                        <li key={child.path}>
                          <Link
                            to={child.path}
                            onClick={onClose}
                            className={`flex items-center gap-3 pr-12 pl-6 py-2.5 text-sm transition-all duration-200 ${
                              location.pathname === child.path
                                ? "text-ink-2 border-r-4 border-edge-2 font-bold bg-navy-2/10"
                                : "hover:bg-white/5 text-gray-400 hover:text-white"
                            }`}
                          >
                            {child.icon}
                            <span className="font-medium">{child.name}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
    </>
  );
}

/** مفتاح الوضع الداكن — بجانب التنبيهات */
function ThemeSwitch() {
  const { resolved, setPref } = useTheme();
  const dark = resolved === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="الوضع الداكن"
      title={dark ? "التبديل إلى الوضع الفاتح" : "التبديل إلى الوضع الداكن"}
      onClick={() => setPref(dark ? "light" : "dark")}
      className={`relative h-8 w-[3.75rem] shrink-0 rounded-full ring-1 transition-colors duration-300 ${
        dark ? "bg-navy-2 ring-white/10" : "bg-gray-100 ring-gray-200 hover:bg-gray-200/70"
      }`}
    >
      <Sun size={14} className={`absolute right-2 top-1/2 -translate-y-1/2 transition-opacity ${dark ? "opacity-40 text-white" : "opacity-0"}`} />
      <Moon size={14} className={`absolute left-2 top-1/2 -translate-y-1/2 transition-opacity ${dark ? "opacity-0" : "opacity-50 text-gray-500"}`} />
      <span
        className={`absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-full shadow-sm transition-transform duration-300 ${
          dark ? "-translate-x-7 bg-surface text-amber-300" : "translate-x-0 bg-white text-amber-500"
        }`}
      >
        {dark ? <Moon size={14} /> : <Sun size={14} />}
      </span>
    </button>
  );
}

/** صفحة الإعدادات (بتبويباتها) — لمدير المكتب ومدير المنصة، ولمن منحه المدير «مطبوعات المكتب» */
function canOpenSettings(perms: ReturnType<typeof usePermissions>): boolean {
  return perms.role === "LAWYER" || perms.role === "SUPER_ADMIN" || (perms.can("print.manage") && perms.role !== "CLIENT");
}

/** اسم المستخدم وصورته — لكل المستخدمين: تغيير كلمة المرور وتسجيل الخروج فقط (الإعدادات في الشريط الجانبي) */
function UserMenu({ userName, roleName }: { userName: string; roleName: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const handleLogout = async () => {
    // يُنهي الجلسة على السيرفر أيضاً (كانت تُمسح من المتصفح فقط وتظل صالحة) — والمظهر يبقى
    setOpen(false);
    await logout();
    navigate("/login");
  };

  return (
    <div className="relative border-l border-gray-200 pl-2 md:pl-4">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex items-center gap-2 rounded-xl px-1.5 py-1 transition-colors md:gap-3 ${open ? "bg-gray-100" : "hover:bg-gray-50"}`}
      >
        <div className="hidden text-right sm:block">
          <p className="text-sm font-semibold text-ink">{userName}</p>
          <p className="text-xs text-gray-500">{roleName}</p>
        </div>
        <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border-2 border-white/20 bg-navy-2 text-lg font-bold shadow-sm md:h-10 md:w-10">
          <img src="/logo-mark-light.png" alt="" className="h-full w-full object-contain p-1" />
        </div>
        <ChevronDown size={16} className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <motion.div
              role="menu"
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.15 }}
              className="absolute left-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-gray-200 bg-surface shadow-2xl"
              dir="rtl"
            >
              <div className="border-b border-gray-100 px-4 py-3">
                <p className="truncate text-sm font-bold text-ink">{userName}</p>
                <p className="text-xs text-gray-500">{roleName}</p>
              </div>
              <div className="p-1.5">
                <Link
                  to="/app/settings?tab=security"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-ink"
                >
                  <Lock size={18} />
                  تغيير كلمة المرور
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
                >
                  <LogOut size={18} />
                  تسجيل الخروج
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function Header({ onMenuOpen }: { onMenuOpen: () => void }) {
  const userName = localStorage.getItem("userName") || "مستخدم";
  const userRole = localStorage.getItem("userRole");
  const headerPerms = usePermissions();
  // مساعد المواعيد الذكي متاح من أي صفحة لمن يملك صلاحية المواعيد
  const canSchedule = userRole !== "SUPER_ADMIN" && headerPerms.can("appointment.manage");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const lawyerId = localStorage.getItem("lawyerId");
  const userId = localStorage.getItem("userId");
  // كان يعرض "متدرب" لأي دور غير الثلاثة المعروفة — وهو خطأ مع الأدوار الجديدة
  const roleName = roleLabel(userRole);
  // شعار المكتب في منتصف الشريط العلوي — من إعدادات المكتب المحمّلة في Layout
  const { officeProfile } = useOfficeSettings();

  interface NotificationAlert {
    id: string;
    type: "HEARING" | "TASK";
    title: string;
    description: string;
    date: string;
    badge: string;
    badgeColor: string;
    link: string;
  }

  const [notifications, setNotifications] = useState<NotificationAlert[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const prevIdsRef = useRef<string[]>([]);

  const playNotificationSound = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      
      const playNote = (freq: number, start: number, duration: number) => {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        
        gainNode.gain.setValueAtTime(0.12, start);
        gainNode.gain.exponentialRampToValueAtTime(0.001, start + duration - 0.02);
        
        osc.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        
        osc.start(start);
        osc.stop(start + duration);
      };

      const now = audioCtx.currentTime;
      // High premium dual-tone bell chime
      playNote(1046.50, now, 0.4); // C6
      playNote(1318.51, now + 0.10, 0.5); // E6
    } catch (err) {
      console.error("Audio chime error:", err);
    }
  };

  const fetchNotifications = async () => {
    if (!lawyerId && userRole !== "SUPER_ADMIN") return;
    setLoadingNotifications(true);

    try {
      // 1. Fetch Tasks
      let tasksQ = collection(db, "tasks");
      if (userRole !== "SUPER_ADMIN") {
        tasksQ = query(collection(db, "tasks"), where("lawyerId", "==", lawyerId)) as any;
      }
      const tasksSnap = await getDocs(tasksQ);
      let tasksList = tasksSnap.docs.map(doc => ({ id: doc.id, ...doc.data() as any }));

      if (userRole === "TRAINEE" || userRole === "OFFICE_LAWYER") {
        tasksList = tasksList.filter(t => t.assignedTo === userId);
      }

      // 2. Fetch Hearings
      let hearingsList: any[] = [];
      if (userRole === "SUPER_ADMIN") {
        const snap = await getDocs(collectionGroup(db, "hearings"));
        hearingsList = snap.docs.map(doc => ({
          id: doc.id,
          ...doc.data() as any,
          caseId: doc.data().caseId || doc.ref.parent.parent?.id,
        }));
      } else {
        // كل جلسات المكتب باستعلام واحد (كان: أول 100 قضية ثم طلب لكل قضية)
        const snap = await getDocs(query(collectionGroup(db, "hearings"), where("lawyerId", "==", lawyerId || "")));
        hearingsList = snap.docs.map(doc => ({
          id: doc.id,
          ...doc.data() as any,
          caseId: doc.ref.parent.parent?.id || doc.data().caseId,
        }));
      }

      // 3. Process alerts
      const alerts: NotificationAlert[] = [];
      const todayDate = new Date();
      todayDate.setHours(0, 0, 0, 0);

      // Hearings
      hearingsList.forEach(h => {
        if (!h.hearingDate) return;
        const hearingDate = new Date(h.hearingDate);
        hearingDate.setHours(0, 0, 0, 0);

        const diffTime = hearingDate.getTime() - todayDate.getTime();
        const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays === 0) {
          alerts.push({
            id: `hearing-${h.id}`,
            type: "HEARING",
            title: `جلسة اليوم: ${h.caseTitle || "قضية"}`,
            description: `المحكمة: ${h.court || "غير محددة"} | طلبات: ${h.requiredActions || "لا يوجد"}`,
            date: h.hearingDate,
            badge: "اليوم",
            badgeColor: "bg-red-500 text-white",
            link: "/app/hearings"
          });
        } else if (diffDays === 1) {
          alerts.push({
            id: `hearing-${h.id}`,
            type: "HEARING",
            title: `جلسة غداً: ${h.caseTitle || "قضية"}`,
            description: `المحكمة: ${h.court || "غير محددة"}`,
            date: h.hearingDate,
            badge: "غداً",
            badgeColor: "bg-orange-500 text-white",
            link: "/app/hearings"
          });
        } else if (diffDays > 1 && diffDays <= 3) {
          alerts.push({
            id: `hearing-${h.id}`,
            type: "HEARING",
            title: `جلسة قريبة: ${h.caseTitle || "قضية"}`,
            description: `المحكمة: ${h.court || "غير محددة"} بعد ${diffDays} أيام`,
            date: h.hearingDate,
            badge: `خلال ${diffDays} أيام`,
            badgeColor: "bg-blue-500 text-white",
            link: "/app/hearings"
          });
        }
      });

      // Tasks
      tasksList.forEach(t => {
        if (t.status === "COMPLETED" || !t.dueDate) return;
        
        const dueDate = new Date(t.dueDate);
        dueDate.setHours(0, 0, 0, 0);

        const diffTime = dueDate.getTime() - todayDate.getTime();
        const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays < 0) {
          alerts.push({
            id: `task-${t.id}`,
            type: "TASK",
            title: `مهمة متأخرة: ${t.title}`,
            description: t.description || "تجاوزت هذه المهمة موعد استحقاقها المخطط.",
            date: t.dueDate,
            badge: "متأخرة",
            badgeColor: "bg-rose-600 text-white animate-pulse",
            link: "/app/tasks"
          });
        } else if (diffDays === 0) {
          alerts.push({
            id: `task-${t.id}`,
            type: "TASK",
            title: `مهمة تستحق اليوم: ${t.title}`,
            description: t.description || "يجب تسليم وإكمال هذه المهمة اليوم.",
            date: t.dueDate,
            badge: "اليوم",
            badgeColor: "bg-amber-500 text-[#451a03]",
            link: "/app/tasks"
          });
        } else if (diffDays <= 2) {
          alerts.push({
            id: `task-${t.id}`,
            type: "TASK",
            title: `مهمة تقترب: ${t.title}`,
            description: t.description || `باقي ${diffDays} أيام على التسليم.`,
            date: t.dueDate,
            badge: `خلال ${diffDays} يوم`,
            badgeColor: "bg-amber-400 text-ink",
            link: "/app/tasks"
          });
        }
      });

      alerts.sort((a, b) => {
        const isAUrgent = a.badge === "متأخرة" || a.badge === "اليوم";
        const isBUrgent = b.badge === "متأخرة" || b.badge === "اليوم";
        if (isAUrgent && !isBUrgent) return -1;
        if (!isAUrgent && isBUrgent) return 1;
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      });

      const newIds = alerts.map(a => a.id);
      if (prevIdsRef.current.length > 0) {
        const hasNewAlert = newIds.some(id => !prevIdsRef.current.includes(id));
        if (hasNewAlert) {
          playNotificationSound();
        }
      }
      prevIdsRef.current = newIds;

      setNotifications(alerts);
    } catch (e) {
      console.error("Error setting notification alerts:", e);
    } finally {
      setLoadingNotifications(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [lawyerId, userRole]);

  // يملأ كولكشن notifications ليعمل مركز التنبيهات وتفضيلات القنوات.
  // منفصل عن حساب الجرس أعلاه فلا يغيّر سلوكه، ومنعُ التكرار يجعل
  // إعادة التشغيل آمنة مهما تكررت.
  //
  // مُقيَّد بحدّين: فحص واحد كل نصف ساعة، ومؤجَّل بعد تحميل الصفحة —
  // الفحص يقرأ خمس مجموعات وجلسات كل قضية، وتشغيله مع باقي استعلامات
  // اللوحة في اللحظة نفسها كان يُحمّل الاتصال بلا داعٍ.
  useEffect(() => {
    const uid = localStorage.getItem("userId");
    if (!lawyerId || !uid) return;
    if (!shouldAutoScan(uid)) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const prefs = await loadPreferences(uid);
          if (!cancelled) await generateNotifications(lawyerId, uid, prefs);
        } catch {
          // التنبيهات مساعدة — فشلها لا يُعطّل الواجهة
        }
      })();
    }, 6000);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [lawyerId]);

  return (
    <header className="relative h-16 bg-surface border-b border-gray-200 flex items-center justify-between px-4 md:px-6 sticky top-0 z-30 shadow-sm">
      <div className="flex items-center gap-4">
        <button onClick={onMenuOpen} className="md:hidden text-ink hover:text-gray-700 p-1">
          <Menu size={24} />
        </button>
      </div>
      {userRole !== "SUPER_ADMIN" && (officeProfile.logoUrl || officeProfile.name) && (
        <Link
          to="/app/dashboard"
          title={officeProfile.name || "الرئيسية"}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center max-w-[38vw] md:max-w-xs"
        >
          {officeProfile.logoUrl ? (
            <img src={officeProfile.logoUrl} alt={officeProfile.name || "شعار المكتب"} className="h-10 md:h-11 w-auto max-w-full object-contain" />
          ) : (
            <span className="truncate font-bold text-ink text-sm md:text-base">{officeProfile.name}</span>
          )}
        </Link>
      )}
      <div className="flex items-center gap-2 md:gap-4">
        {canSchedule && (
          <button
            type="button"
            onClick={() => setScheduleOpen(true)}
            title="جدولة موعد أو تذكير بالذكاء الاصطناعي"
            className="flex items-center gap-1.5 h-9 px-2.5 md:px-3 rounded-full border border-blue-200 bg-blue-50/60 text-blue-800 text-xs font-bold hover:bg-blue-100 transition"
          >
            <Sparkles size={16} />
            <span className="hidden lg:inline">جدولة بالذكاء الاصطناعي</span>
          </button>
        )}
        {scheduleOpen && (
          <Suspense fallback={null}><AiScheduleAssistant onClose={() => setScheduleOpen(false)} /></Suspense>
        )}
        <ThemeSwitch />
        <div className="relative">
          <button 
            onClick={() => setShowDropdown(!showDropdown)}
            className={`relative p-2 text-gray-500 hover:text-gray-700 transition-colors rounded-full ${showDropdown ? "bg-gray-100" : "hover:bg-gray-50"}`}
            title="التنبيهات"
          >
            <Bell size={20} />
            {notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-surface">
                {notifications.length}
              </span>
            )}
          </button>

          <AnimatePresence>
            {showDropdown && (
              <>
                <div 
                  className="fixed inset-0 z-40" 
                  onClick={() => setShowDropdown(false)} 
                />
                
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  className="absolute left-0 mt-2 w-80 sm:w-96 bg-surface border border-gray-200 shadow-2xl rounded-2xl overflow-hidden z-50 font-['Tajawal'] text-right"
                  dir="rtl"
                >
                  <div className="bg-navy p-4 text-white flex items-center justify-between">
                    <span className="font-bold text-sm">التنبيهات والإشعارات ({notifications.length})</span>
                    <button 
                      onClick={fetchNotifications}
                      className="text-xs text-ink-2 hover:underline flex items-center gap-1"
                      disabled={loadingNotifications}
                    >
                      {loadingNotifications ? "جاري التحديث..." : "تحديث"}
                    </button>
                  </div>
                  
                  <div className="max-h-[350px] overflow-y-auto divide-y divide-gray-100">
                    {loadingNotifications && notifications.length === 0 ? (
                      <div className="p-8 text-center text-gray-500 text-sm flex flex-col items-center gap-2">
                        <Loader2 className="animate-spin text-ink" size={20} />
                        <span>جاري تحميل التنبيهات...</span>
                      </div>
                    ) : notifications.length === 0 ? (
                      <div className="p-8 text-center text-gray-400 text-sm flex flex-col items-center gap-3">
                        <div className="w-12 h-12 bg-gray-50 rounded-full flex items-center justify-center text-gray-300">
                          <Bell size={24} />
                        </div>
                        <p className="font-medium text-gray-500">لا توجد تنبيهات عاجلة حالياً</p>
                        <p className="text-xs text-gray-400">ستظهر هنا إشعارات الجلسات القريبة والمهام المتأخرة.</p>
                      </div>
                    ) : (
                      notifications.map(n => (
                        <Link
                          key={n.id}
                          to={n.link}
                          onClick={() => setShowDropdown(false)}
                          className="p-4 flex gap-3 hover:bg-gray-50 transition-colors block text-right"
                        >
                          <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center ${n.type === "HEARING" ? "bg-amber-50 text-ink-2" : "bg-blue-50 text-blue-600"}`}>
                            {n.type === "HEARING" ? <Calendar size={16} /> : <CheckSquare size={16} />}
                          </div>
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-bold text-xs text-ink truncate">{n.title}</p>
                              <span className={`shrink-0 text-[9px] font-bold px-2 py-0.5 rounded-full ${n.badgeColor}`}>
                                {n.badge}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-500 line-clamp-2 leading-relaxed">{n.description}</p>
                            <p className="text-[9px] text-gray-400 font-mono" dir="ltr">{n.date}</p>
                          </div>
                        </Link>
                      ))
                    )}
                  </div>

                  {/* رابط مركز التنبيهات الكامل */}
                  <Link
                    to="/app/notifications"
                    onClick={() => setShowDropdown(false)}
                    className="block border-t bg-gray-50/70 px-4 py-2.5 text-center text-xs font-bold text-ink hover:bg-gray-100 transition"
                  >
                    عرض كل التنبيهات
                  </Link>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>

        <UserMenu userName={userName} roleName={roleName} />
      </div>
    </header>
  );
}

import { AiAssistant } from "./components/AiAssistant";

function SubscriptionBanner() {
  const role   = localStorage.getItem("userRole");
  const expiry = localStorage.getItem("subscriptionExpiry");
  if (role !== "LAWYER" || !expiry) return null;

  // الفترة التجريبية: تذكير دائم بالأيام المتبقية مع رابط اختيار الباقة
  const trialLeft = trialDaysLeft(readOfficeSubscription());
  if (trialLeft !== null) {
    return (
      <div className={`${trialLeft <= 3 ? "bg-orange-500" : "bg-navy-2"} text-white text-sm font-bold px-4 py-2.5 flex items-center justify-between gap-4`} dir="rtl">
        <span>
          {trialLeft === 0
            ? "⏳ تنتهي فترتك التجريبية اليوم — اختر باقتك لمتابعة العمل دون انقطاع."
            : `⏳ أنت في الفترة التجريبية — متبقٍ ${trialLeft} ${trialLeft === 1 ? "يوم" : trialLeft <= 10 ? "أيام" : "يوماً"}.`}
        </span>
        <Link to="/onboarding?step=plans" className="shrink-0 bg-white/20 hover:bg-white/30 px-4 py-1 rounded-full text-xs transition">
          اختر باقتك
        </Link>
      </div>
    );
  }

  const days = Math.ceil((new Date(expiry).getTime() - Date.now()) / 86400000);
  if (days > 14) return null;

  const isExpired = days <= 0;
  const bg  = isExpired ? "bg-red-600" : days <= 7 ? "bg-orange-500" : "bg-yellow-500";
  const msg = isExpired
    ? "⚠️ انتهى اشتراكك — بعض المميزات معطلة. جدد الآن لاستعادة كل الخدمات."
    : `⏳ اشتراكك ينتهي خلال ${days} ${days === 1 ? "يوم" : "أيام"} — جدد الآن لتجنب انقطاع الخدمة.`;

  return (
    <div className={`${bg} text-white text-sm font-bold px-4 py-2.5 flex items-center justify-between gap-4`} dir="rtl">
      <span>{msg}</span>
      <a
        href={`https://wa.me/201094040671?text=${encodeURIComponent("أريد تجديد اشتراكي في موازين")}`}
        target="_blank"
        rel="noreferrer"
        className="shrink-0 bg-white/20 hover:bg-white/30 px-4 py-1 rounded-full text-xs transition"
      >
        تجديد الاشتراك
      </a>
    </div>
  );
}

/**
 * تُعرض حين ينتهي توكن Firebase بينما التخزين المحلي ما زال يدّعي الدخول.
 * كل قراءة من قاعدة البيانات في هذه الحالة تُرفض بـ permission-denied،
 * فالأصدق أن نقولها صراحةً بدل عرض أصفار وأخطاء غامضة.
 */
function SessionExpired({ email }: { email: string | null }) {
  const goLogin = () => {
    clearLocalSession();
    window.location.href = "/login";
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-page p-6 font-['Tajawal']" dir="rtl">
      <div className="bg-surface rounded-3xl shadow-xl max-w-md w-full p-8 text-center space-y-4 border border-gray-100">
        <div className="w-16 h-16 mx-auto rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
          <Shield size={30} />
        </div>
        <h1 className="text-2xl font-bold text-ink">انتهت جلستك</h1>
        <p className="text-sm text-gray-600 leading-relaxed">
          انتهت صلاحية تسجيل دخولك، ولهذا ظهرت البيانات فارغة.
          سجّل الدخول مرة أخرى لمتابعة العمل — لم يُفقد أي شيء من بياناتك.
        </p>
        {email && (
          <p className="text-xs text-gray-400 font-mono" dir="ltr">{email}</p>
        )}
        <button
          onClick={goLogin}
          className="w-full py-3.5 rounded-2xl bg-navy text-ink-2 font-bold hover:bg-navy/90 transition"
        >
          تسجيل الدخول من جديد
        </button>
      </div>
    </div>
  );
}

function Layout() {
  const isAuthenticated = localStorage.getItem("isAuthenticated") === "true";
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const lawyerId = localStorage.getItem("lawyerId");
  // مصدر الحقيقة لحالة الدخول هو Firebase لا localStorage
  const session = useAuthSession();

  // تجاوزات الصلاحيات محفوظة في Firestore على مستوى المكتب — تُحمّل مرة واحدة
  useEffect(() => {
    void loadOfficeSettings(lawyerId);
    void loadOfficeLookups(lawyerId);
    // إعدادات الذكاء الاصطناعي على مستوى المنصة كلها — مشتركة بين كل المكاتب
    void loadPlatformAiSettings();
  }, [lawyerId]);

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // انتهت التجربة المجانية بلا اشتراك — الدخول مقفل حتى التفعيل (البيانات محفوظة)
  if (isTrialLocked()) {
    return <Navigate to="/subscription-expired" replace />;
  }

  // انتهت جلسة Firebase بينما التخزين المحلي يدّعي أننا داخل:
  // نُعلم المستخدم بدل تركه يرى أصفاراً وأخطاء صلاحيات لا يفهمها.
  if (session.state === "expired") {
    return <SessionExpired email={session.email} />;
  }

  return (
    <div className="flex min-h-screen bg-page text-ink font-['Tajawal']" dir="rtl">
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header onMenuOpen={() => setIsSidebarOpen(true)} />
        <SubscriptionBanner />
        <main className="flex-1 overflow-x-hidden overflow-y-auto p-4 md:p-6">
          {/* القراءة لمدير المنصة وحده (platform_status في firestore.rules) */}
          {localStorage.getItem("userRole") === "SUPER_ADMIN" && (
            <Suspense fallback={null}><PlatformAiStatusBanner /></Suspense>
          )}
          <Outlet />
        </main>
      </div>
      {/* تذكيرات المواعيد لحظة حلولها (مثل «ذكرني بعد دقيقتين») */}
      {localStorage.getItem("userRole") !== "SUPER_ADMIN" && <ReminderAlerts />}
    </div>
  );
}

function LoadingFallback() {
    return (
        <div className="flex items-center justify-center min-h-[50vh]">
            <div className="flex flex-col items-center gap-4">
                <div className="w-10 h-10 border-4 border-edge border-t-transparent rounded-full animate-spin"></div>
                <p className="text-ink font-bold">جاري التحميل...</p>
            </div>
        </div>
    );
}

/** صفحات لصاحب المكتب فقط — غيره يُعاد للوحة التحكم حتى لو كتب الرابط يدوياً */
function OfficeOwnerOnly({ children }: { children: React.ReactNode }) {
  const perms = usePermissions();
  if (perms.role !== "LAWYER") return <Navigate to="/app/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Router>
      <Suspense fallback={<LoadingFallback />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          {/* الاشتراك صار من داخل التطبيق بعد إنشاء حساب تجريبي */}
          <Route path="/subscribe" element={<Navigate to="/signup" replace />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/subscription-expired" element={<TrialExpired />} />
          {/* الرجوع من صفحة الدفع عند ميسر — خارج /app لأن المكتب المنتهية تجربته مقفل عنه */}
          <Route path="/billing/return" element={<BillingReturn />} />
          <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/support/tickets" element={<Navigate to="/app/support/tickets" replace />} />
          <Route
            path="/create-admin"
            element={CREATE_ADMIN_ENABLED ? <CreateAdmin /> : <Navigate to="/login" replace />}
          />
          <Route path="/app" element={<Layout />}>
            <Route index element={<Navigate to="/app/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="support/tickets" element={<SupportTickets />} />
            <Route path="support/tickets/:ticketId" element={<SupportTickets />} />
            <Route path="suggestions" element={<Suggestions />} />
            <Route path="lawyers" element={<PlatformOnly><Lawyers /></PlatformOnly>} />
            <Route path="clients" element={<Clients />} />
            <Route path="cases" element={<Cases key="cases" />} />
            <Route path="cases/:id" element={<CaseDetails />} />
            <Route path="execution" element={<Cases key="execution" section="execution" />} />
            <Route path="execution/:id" element={<CaseDetails />} />
            <Route path="memo-writer" element={<MemoWriter />} />
            <Route path="hearings" element={<Hearings />} />
            <Route path="hearings/:caseId/:hearingId" element={<HearingDetails />} />
            <Route path="tasks" element={<Tasks />} />
            <Route path="documents" element={<Documents />} />
            <Route path="accounting" element={<Accounting />} />
            <Route path="trainees" element={<Trainees />} />
            <Route path="office-lawyers" element={<OfficeLawyers />} />
            <Route path="consultants" element={<Consultants />} />
            <Route path="team" element={<Team />} />
            <Route path="audit-log" element={<AuditLog />} />
            <Route path="recycle-bin" element={<RecycleBin />} />
            <Route path="subscription" element={<OfficeOwnerOnly><OfficeSubscription /></OfficeOwnerOnly>} />
            <Route path="contracts" element={<OfficeOwnerOnly><Contracts /></OfficeOwnerOnly>} />
            <Route path="invoices" element={<OfficeOwnerOnly><Invoices /></OfficeOwnerOnly>} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="fee-agreements" element={<OfficeOwnerOnly><FeeAgreements /></OfficeOwnerOnly>} />
            <Route path="time-entries" element={<OfficeOwnerOnly><TimeEntries /></OfficeOwnerOnly>} />
            <Route path="ai-chat" element={<AiChat />} />
            <Route path="reports" element={<Reports />} />
            <Route path="library" element={<LegalLibrary />} />
            <Route path="subscriptions" element={<PlatformOnly><SubscriptionRequests /></PlatformOnly>} />
            <Route path="subscription-plans" element={<PlatformOnly><SubscriptionPlans /></PlatformOnly>} />
            <Route path="office-subscriptions" element={<PlatformOnly><OfficeSubscriptions /></PlatformOnly>} />
            <Route path="platform-admins" element={<PlatformOnly><PlatformAdmins /></PlatformOnly>} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </Suspense>
    </Router>
  );
}
