<?php
/**
 * الدفع الإلكتروني للاشتراكات عبر ميسر (Moyasar) — فواتير مستضافة (Invoices API).
 *
 * المسار:
 *  1. مالك المكتب يختار باقة ← POST billing/checkout: السيرفر يحسب المبلغ من الباقة نفسها
 *     (subscriptionPlans — يديرها مدير المنصة)، وينشئ فاتورة عند ميسر، ويرجع رابط صفحة الدفع.
 *  2. بعد الدفع ميسر يرجّع المستخدم لـ /billing/return?ref=... ويرسل إشعاراً لـ billing/notify?ref=...
 *  3. الاثنان «تنبيه» فقط: السيرفر يجلب الفاتورة من ميسر بالمفتاح السري، ويتأكد إن حالتها paid
 *     وبنفس المبلغ والعملة، ثم يفعّل الاشتراك مرة واحدة (قفل على الصف + applied_at).
 *     فما نثق بأي بيانات تجي من المتصفح أو من جسم الإشعار.
 *
 * المفتاح السري في الإعداد 'moyasar_secret_key' (من GitHub Secrets) — بدونه الدفع الإلكتروني مطفأ
 * ويظل طلب الاشتراك اليدوي كما هو.
 */

declare(strict_types=1);

require_once __DIR__ . '/routes_data.php';

const MOYASAR_API = 'https://api.moyasar.com/v1';
const BILLING_CURRENCY = 'SAR';
const BILLING_MAX_CHECKOUTS_PER_HOUR = 10;

function billing_secret(): string {
    $key = trim((string) (app_config()['moyasar_secret_key'] ?? ''));
    return preg_match('/^sk_(test|live)_[A-Za-z0-9]+$/', $key) ? $key : '';
}

function billing_enabled(): bool {
    return billing_secret() !== '';
}

/** عنوان API ميسر — يتغير فقط في وضع الاختبار (خادم PHP المدمج) لخادم ميسر وهمي */
function billing_api_base(): string {
    $override = (string) (app_config()['moyasar_api_base'] ?? '');
    return PHP_SAPI === 'cli-server' && $override !== '' ? rtrim($override, '/') : MOYASAR_API;
}

/** طلب لـ API ميسر بالمفتاح السري (Basic: المفتاح اسم مستخدم بلا كلمة مرور). يرجع [الحالة, JSON] */
function moyasar_call(string $method, string $path, ?array $body = null): array {
    $headers = [
        'Authorization: Basic ' . base64_encode(billing_secret() . ':'),
        'Accept: application/json',
    ];
    if ($body !== null) $headers[] = 'Content-Type: application/json';
    [$status, $resp] = http_request($method, billing_api_base() . $path, $headers,
        $body !== null ? json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null);
    $json = json_decode($resp, true);
    return [$status, is_array($json) ? $json : []];
}

function billing_base_url(): string {
    return rtrim((string) (app_config()['app_url'] ?? ''), '/');
}

/** الباقة من subscriptionPlans (مصدر السعر الوحيد) */
function billing_plan(string $id): ?array {
    if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id)) return null;
    $row = q_one("SELECT data FROM docs WHERE collection = 'subscriptionPlans' AND parent_path = '' AND id = ?", [$id]);
    return $row !== null ? (json_decode((string) $row['data'], true) ?: null) : null;
}

/** المبلغ بالهللة لو الباقة قابلة للدفع الإلكتروني، وإلا null */
function billing_plan_amount(array $plan): ?int {
    if (($plan['active'] ?? true) === false || ($plan['onlinePayment'] ?? true) === false) return null;
    if (!in_array($plan['billing'] ?? '', ['monthly', 'annual'], true)) return null;
    $price = $plan['prices'][BILLING_CURRENCY] ?? 0;
    if (!is_numeric($price)) return null;
    $amount = (int) round(((float) $price) * 100);
    return $amount >= 100 ? $amount : null; // أقل مبلغ عند ميسر 1.00 ر.س
}

function billing_duration_days(array $plan): int {
    $d = (int) ($plan['durationDays'] ?? 0);
    if ($d > 0 && $d <= 3660) return $d;
    return ($plan['billing'] ?? '') === 'annual' ? 365 : 30;
}

/* ───────────────────────────── المسارات ───────────────────────────── */

/** هل الدفع الإلكتروني مفعّل؟ (بدون أي مفتاح) */
function route_billing_config(): void {
    require_user();
    $key = billing_secret();
    respond(200, ['enabled' => $key !== '', 'mode' => str_starts_with($key, 'sk_live_') ? 'live' : ($key !== '' ? 'test' : null),
        'currency' => BILLING_CURRENCY, 'provider' => 'moyasar']);
}

/** POST {planId} ← رابط صفحة الدفع عند ميسر (لمالك المكتب) */
function route_billing_checkout(): void {
    $u = require_fresh_member();
    if (!is_office_owner($u)) fail(403, 'الاشتراك والدفع لمالك المكتب.', 'FORBIDDEN');
    if (!billing_enabled()) fail(503, 'الدفع الإلكتروني غير مفعّل حالياً. اطلب الباقة وسنتواصل معك.', 'BILLING_DISABLED');
    $planId = (string) (json_body()['planId'] ?? '');
    $plan = billing_plan($planId);
    $amount = $plan !== null ? billing_plan_amount($plan) : null;
    if ($plan === null || $amount === null) fail(422, 'هذه الباقة غير متاحة للدفع الإلكتروني.', 'PLAN_NOT_PAYABLE');
    $tenant = tenant_of($u);
    $recent = (int) q('SELECT COUNT(*) FROM billing_payments WHERE tenant = ? AND created_at > ?', [$tenant, utc_now(-3600)])->fetchColumn();
    if ($recent >= BILLING_MAX_CHECKOUTS_PER_HOUR) fail(429, 'محاولات دفع كثيرة. حاول بعد قليل.', 'RATE_LIMIT', ['retryAfter' => 600]);

    $ref = bin2hex(random_bytes(16));
    $snapshot = ['id' => $planId, 'name' => (string) ($plan['name'] ?? $planId), 'tier' => (string) ($plan['tier'] ?? 'BASIC'),
        'billing' => (string) $plan['billing'], 'durationDays' => billing_duration_days($plan), 'price' => $amount / 100];
    q('INSERT INTO billing_payments (id, tenant, user_id, plan_id, plan, amount, currency) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$ref, $tenant, (string) $u['id'], $planId, json_encode($snapshot, JSON_UNESCAPED_UNICODE), $amount, BILLING_CURRENCY]);

    $base = billing_base_url();
    [$st, $inv] = moyasar_call('POST', '/invoices', [
        'amount' => $amount,
        'currency' => BILLING_CURRENCY,
        'description' => usubstr('اشتراك موازين — ' . $snapshot['name'] . ($snapshot['billing'] === 'annual' ? ' (سنوي)' : ' (شهري)'), 250),
        'callback_url' => "$base/api/v1/billing/notify?ref=$ref",
        'success_url' => "$base/billing/return?ref=$ref",
        'back_url' => "$base/app/subscription",
        'expired_at' => gmdate('Y-m-d\TH:i:s\Z', time() + 86400),
        'metadata' => ['ref' => $ref, 'tenant' => $tenant, 'plan_id' => $planId],
    ]);
    $invoiceId = (string) ($inv['id'] ?? '');
    $url = (string) ($inv['url'] ?? '');
    if (!in_array($st, [200, 201], true) || $invoiceId === '' || !str_starts_with($url, 'https://')
        || (int) ($inv['amount'] ?? -1) !== $amount || strtoupper((string) ($inv['currency'] ?? '')) !== BILLING_CURRENCY) {
        error_log("billing: إنشاء فاتورة ميسر فشل ($st): " . substr(json_encode($inv, JSON_UNESCAPED_UNICODE) ?: '', 0, 500));
        q("UPDATE billing_payments SET status = 'failed' WHERE id = ?", [$ref]);
        fail(502, 'تعذّر إنشاء صفحة الدفع. حاول بعد قليل.', 'PAYMENT_PROVIDER');
    }
    q('UPDATE billing_payments SET invoice_id = ?, invoice_url = ? WHERE id = ?', [$invoiceId, usubstr($url, 500), $ref]);
    respond(200, ['url' => $url, 'ref' => $ref]);
}

/**
 * يتحقق من الفاتورة عند ميسر ويفعّل الاشتراك لو مدفوعة. آمن للتكرار والتزامن.
 * يرجع صف الدفع بعد التحديث (أو null لو المرجع غير موجود).
 */
function billing_sync(string $ref): ?array {
    $row = q_one('SELECT * FROM billing_payments WHERE id = ?', [$ref]);
    if ($row === null || $row['applied_at'] !== null || $row['invoice_id'] === null || !billing_enabled()) return $row;
    // حالة نهائية، أو فاتورة أقدم من يومين (صلاحيتها يوم) ← ما نسأل ميسر مرة ثانية
    if (in_array($row['status'], ['expired', 'canceled', 'voided', 'refunded', 'failed'], true)
        || strtotime($row['created_at'] . ' UTC') < time() - 2 * 86400) return $row;
    // سؤال واحد لميسر كل 3 ثوانٍ لنفس الدفعة — حجز ذرّي (الطلبات المتوازية ما تتجاوزه)
    $claimed = q('UPDATE billing_payments SET checked_at = ? WHERE id = ? AND (checked_at IS NULL OR checked_at < ?)',
        [utc_now(), $ref, utc_now(-3)])->rowCount();
    if ($claimed !== 1) return $row;

    [$st, $inv] = moyasar_call('GET', '/invoices/' . rawurlencode((string) $row['invoice_id']));
    if ($st !== 200) { error_log("billing: جلب الفاتورة {$row['invoice_id']} فشل ($st)"); return $row; }
    if ((string) ($inv['id'] ?? '') !== $row['invoice_id'] || (int) ($inv['amount'] ?? -1) !== (int) $row['amount']
        || strtoupper((string) ($inv['currency'] ?? '')) !== $row['currency']) {
        error_log("billing: فاتورة {$row['invoice_id']} ما تطابق الدفعة $ref (المبلغ/العملة)");
        return $row;
    }
    $status = (string) ($inv['status'] ?? '');
    if ($status === 'paid') {
        // ولازم عملية دفع فعلية «paid» بنفس المبلغ داخل الفاتورة (لو ميسر رجّع قائمة المدفوعات)
        $paymentId = null;
        foreach ((array) ($inv['payments'] ?? []) as $p) {
            if (is_array($p) && ($p['status'] ?? '') === 'paid' && (int) ($p['amount'] ?? -1) === (int) $row['amount']) { $paymentId = (string) ($p['id'] ?? ''); break; }
        }
        if ($paymentId === null && is_array($inv['payments'] ?? null)) {
            error_log("billing: فاتورة {$row['invoice_id']} مدفوعة بلا عملية دفع مطابقة للمبلغ — ما تفعّل");
            return q_one('SELECT * FROM billing_payments WHERE id = ?', [$ref]);
        }
        billing_apply($ref, $paymentId);
    } elseif (in_array($status, ['expired', 'canceled', 'voided', 'refunded'], true)) {
        q('UPDATE billing_payments SET status = ? WHERE id = ? AND applied_at IS NULL', [$status, $ref]);
    }
    return q_one('SELECT * FROM billing_payments WHERE id = ?', [$ref]);
}

/** يفعّل/يمدّد اشتراك المكتب ويسجل العملية — مرة واحدة لكل دفعة */
function billing_apply(string $ref, ?string $paymentId): void {
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $row = q_one('SELECT * FROM billing_payments WHERE id = ? FOR UPDATE', [$ref]);
        if ($row === null || $row['applied_at'] !== null) { $pdo->commit(); return; }
        $now = utc_now();
        $owner = store_row('users', '', (string) $row['tenant'], true);
        if ($owner === null) {
            // المبلغ محصّل والمكتب ما عاد موجود — نسجل الدفع للمراجعة اليدوية
            q("UPDATE billing_payments SET status = 'paid', paid_at = ?, payment_id = ? WHERE id = ?", [$now, $paymentId, $ref]);
            error_log("billing: دفعة $ref مدفوعة لكن المكتب {$row['tenant']} غير موجود");
            $pdo->commit();
            return;
        }
        $plan = json_decode((string) $row['plan'], true) ?: [];
        $data = $owner['data'];
        // تجديد نفس الباقة قبل انتهائها يمدّد فوق المدة المتبقية (ما تضيع أيام). تغيير الباقة يبدأ مدة
        // جديدة من اليوم — وإلا شهر من باقة أعلى يرقّي ما تبقى من سنة باقة أرخص. والتجربة تنتهي بالدفع.
        $currentEnd = is_string($data->subscriptionExpiry ?? null) ? strtotime($data->subscriptionExpiry) : false;
        $samePlan = ($data->planId ?? null) === ($plan['id'] ?? $row['plan_id']);
        $extend = $samePlan && ($data->subscriptionBilling ?? '') !== 'trial' && $currentEnd !== false && $currentEnd > time();
        $start = $extend ? $currentEnd : time();
        $expiry = gmdate('Y-m-d\TH:i:s', $start + billing_duration_days($plan) * 86400) . '.000Z';
        $iso = fn(int $t) => gmdate('Y-m-d\TH:i:s', $t) . '.000Z';
        $data->planId = (string) ($plan['id'] ?? $row['plan_id']);
        $data->plan = in_array($plan['tier'] ?? '', ['BASIC', 'PROFESSIONAL', 'PREMIUM'], true) ? $plan['tier'] : 'BASIC';
        $data->subscriptionBilling = ($plan['billing'] ?? '') === 'annual' ? 'annual' : 'monthly';
        $data->subscriptionExpiry = $expiry;
        if (!$extend) $data->subscriptionStart = $iso(time());
        unset($data->pendingPlanRequest);
        $data->updatedAt = $iso(time());
        store_put(['collection' => 'users', 'parent_path' => '', 'id' => (string) $row['tenant']], true, $data);
        bridge_sync_profile((string) $row['tenant'], json_decode((string) json_encode($data), true));

        // في «سجل المدفوعات والعمليات» لمدير المنصة — نفس مجموعة طلبات الاشتراك، مفعّل تلقائياً
        $record = [
            'name' => (string) ($data->name ?? ''), 'email' => (string) ($data->email ?? ''), 'phone' => (string) ($data->phone ?? ''),
            'officeName' => (string) ($data->officeName ?? ''),
            'plan' => $data->plan, 'planId' => $data->planId, 'planName' => (string) ($plan['name'] ?? $data->planId),
            'billing' => $data->subscriptionBilling, 'amount' => ((int) $row['amount']) / 100, 'currency' => $row['currency'],
            'userId' => (string) $row['tenant'], 'linkedUserId' => (string) $row['tenant'],
            'source' => 'moyasar', 'status' => 'approved', 'createdAt' => $iso(strtotime($row['created_at'] . ' UTC')),
            'approvedAt' => $iso(time()), 'subscriptionExpiry' => $expiry,
            'paymentRef' => $ref, 'invoiceId' => (string) $row['invoice_id'], 'paymentId' => $paymentId,
        ];
        // يكتب فوق أي مستند بنفس المعرّف (لو أحد زرعه مسبقاً بالمرجع) — السجل الرسمي من السيرفر فقط
        q("INSERT INTO docs (collection, parent_path, id, data) VALUES ('subscriptionRequests', '', ?, ?)
           ON DUPLICATE KEY UPDATE data = VALUES(data)",
            ['moyasar-' . $ref, json_encode($record, JSON_UNESCAPED_UNICODE)]);
        q("UPDATE billing_payments SET status = 'paid', paid_at = ?, applied_at = ?, payment_id = ?, subscription_expiry = ? WHERE id = ?",
            [$now, $now, $paymentId, $expiry, $ref]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function billing_public(array $row): array {
    $plan = json_decode((string) $row['plan'], true) ?: [];
    return [
        'ref' => $row['id'], 'planId' => $row['plan_id'], 'planName' => (string) ($plan['name'] ?? $row['plan_id']),
        'billing' => (string) ($plan['billing'] ?? ''), 'amount' => ((int) $row['amount']) / 100, 'currency' => $row['currency'],
        'status' => $row['applied_at'] !== null ? 'applied' : (string) $row['status'],
        'subscriptionExpiry' => $row['subscription_expiry'],
        'createdAt' => str_replace(' ', 'T', (string) $row['created_at']) . '.000Z',
        'paidAt' => $row['paid_at'] !== null ? str_replace(' ', 'T', (string) $row['paid_at']) . '.000Z' : null,
    ];
}

/** POST {ref} — صفحة الرجوع من ميسر تسأل: انتهى الدفع؟ (لمكتب الدفعة فقط) */
function route_billing_verify(): void {
    $u = require_fresh_member();
    $ref = (string) (json_body()['ref'] ?? '');
    $row = preg_match('/^[a-f0-9]{32}$/', $ref) ? q_one('SELECT tenant FROM billing_payments WHERE id = ?', [$ref]) : null;
    if ($row === null || $row['tenant'] !== tenant_of($u)) fail(404, 'عملية الدفع غير موجودة.', 'NOT_FOUND');
    respond(200, ['payment' => billing_public(billing_sync($ref))]);
}

/** إشعار ميسر (callback_url) — تنبيه فقط: نتحقق من الفاتورة عند ميسر ولا نقرأ جسم الطلب */
function route_billing_notify(): void {
    $ref = (string) ($_GET['ref'] ?? '');
    if (preg_match('/^[a-f0-9]{32}$/', $ref)) billing_sync($ref);
    respond(200, ['ok' => true]);
}

/** سجل الدفع: مدير المنصة يشوف الكل، ومالك المكتب مدفوعات مكتبه */
function route_billing_payments(): void {
    $u = require_fresh_member();
    if (is_super_admin($u)) {
        $rows = q('SELECT b.*, u.email AS office_email, u.name AS office_name FROM billing_payments b LEFT JOIN users u ON u.id = b.tenant
                    ORDER BY b.created_at DESC LIMIT 300')->fetchAll();
    } elseif (is_office_owner($u)) {
        $rows = q('SELECT * FROM billing_payments WHERE tenant = ? ORDER BY created_at DESC LIMIT 50', [tenant_of($u)])->fetchAll();
    } else {
        fail(403, 'سجل الدفع لمالك المكتب.', 'FORBIDDEN');
    }
    respond(200, ['payments' => array_map(fn($r) => billing_public($r) + (is_super_admin($u)
        ? ['office' => ['id' => $r['tenant'], 'name' => $r['office_name'] ?? null, 'email' => $r['office_email'] ?? null]] : []), $rows)]);
}
