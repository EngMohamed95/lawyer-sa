<?php
/**
 * اختبار الدفع الإلكتروني للاشتراكات (ميسر) مع خادم ميسر وهمي (fake_moyasar.php).
 *
 *   php database/tests/api_billing_test.php <مسار-إعداد-قاعدة-الاختبار>
 */

declare(strict_types=1);

require __DIR__ . '/_harness.php';

$fakePort = 8121;
$stateFile = sys_get_temp_dir() . '/fake_moyasar_' . getmypid() . '.json';
@unlink($stateFile);
$fakeEnv = getenv();
$fakeEnv['FAKE_MOYASAR_STATE'] = $stateFile;
$fake = proc_open([PHP_BINARY, '-S', "127.0.0.1:$fakePort", __DIR__ . '/fake_moyasar.php'],
    [0 => ['pipe', 'r'], 1 => ['file', 'NUL', 'w'], 2 => ['file', 'NUL', 'w']], $pipes, __DIR__, $fakeEnv);
for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $fakePort); $i++) usleep(100_000);
register_shutdown_function(function () use ($fake, $stateFile) { proc_terminate($fake); @unlink($stateFile); });
$fakeState = fn() => json_decode((string) @file_get_contents($stateFile), true) ?: [];
$control = function (string $action, string $id, string $qs = '') use ($fakePort) {
    file_get_contents("http://127.0.0.1:$fakePort/__control/$action/$id$qs", false, stream_context_create(['http' => ['method' => 'POST', 'ignore_errors' => true]]));
};

$pdo = harness_start($argv[1] ?? '', 8120, [
    'moyasar_secret_key' => 'sk_test_fake123',
    'moyasar_api_base' => "http://127.0.0.1:$fakePort/v1",
    'app_url' => 'https://app.test',
]);
$soon = gmdate('Y-m-d\TH:i:s', time() + 5 * 86400) . '.000Z';
harness_user($pdo, 'ownerA', 'a@t.l', 'LAWYER', null, ['subscriptionBilling' => 'trial', 'subscriptionExpiry' => $soon, 'name' => 'مالك أ', 'officeName' => 'مكتب أ',
    'pendingPlanRequest' => ['planId' => 'pro', 'planName' => 'احترافية', 'at' => 'x']]);
harness_user($pdo, 'ownerB', 'b@t.l', 'LAWYER', null);
harness_user($pdo, 'secA', 'sa@t.l', 'SECRETARY', 'ownerA');
harness_user($pdo, 'admin', 'ad@t.l', 'SUPER_ADMIN', 'ALL');
$plan = fn(string $id, array $over) => $pdo->prepare("INSERT INTO docs (collection, parent_path, id, data) VALUES ('subscriptionPlans', '', ?, ?)")
    ->execute([$id, json_encode($over + ['name' => $id, 'tier' => 'PROFESSIONAL', 'billing' => 'monthly', 'durationDays' => 30, 'active' => true,
        'prices' => ['SAR' => 299, 'EGP' => 0, 'USD' => 0]])]);
$plan('pro', ['name' => 'الباقة الاحترافية']);
$plan('premium', ['name' => 'باقة الشركات', 'tier' => 'PREMIUM', 'prices' => ['SAR' => 499, 'EGP' => 0, 'USD' => 0]]);
$plan('free', ['prices' => ['SAR' => 0, 'EGP' => 500, 'USD' => 0]]);
$plan('off', ['onlinePayment' => false]);
$plan('inactive', ['active' => false]);
$plan('trial', ['billing' => 'trial', 'prices' => ['SAR' => 10]]);
foreach (['a@t.l' => 'A', 'b@t.l' => 'B', 'sa@t.l' => 'SA', 'ad@t.l' => 'AD'] as $e => $jar) login($e, $jar);
$col = fn(string $sql, array $p = []) => (function () use ($pdo, $sql, $p) { $q = $pdo->prepare($sql); $q->execute($p); return $q->fetchColumn(); })();
$owner = fn() => json_decode((string) $col("SELECT data FROM docs WHERE collection = 'users' AND id = 'ownerA'"), true);
$resetThrottle = fn() => $pdo->exec('UPDATE billing_payments SET checked_at = NULL');
$notify = function (string $ref) {
    global $base;
    $ch = curl_init($base . 'billing/notify&ref=' . $ref);
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_POSTFIELDS => 'id=x&status=paid',
        CURLOPT_HTTPHEADER => ['Content-Type: application/x-www-form-urlencoded']]);
    curl_exec($ch);
    $st = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return $st;
};
$checkout = fn(string $jar, string $planId) => call('POST', 'billing/checkout', ['planId' => $planId], $jar);
$invoiceOf = fn(string $ref) => (string) $col('SELECT invoice_id FROM billing_payments WHERE id = ?', [$ref]);

echo "الإعداد والصلاحيات\n";
[$s, $r] = call('GET', 'billing/config', null, 'A');
check('الدفع الإلكتروني مفعّل (وضع اختبار) بدون كشف أي مفتاح', $s === 200 && ($r['enabled'] ?? false) && ($r['mode'] ?? '') === 'test' && !str_contains(json_encode($r), 'sk_'), $r);
check('بدون دخول ← 401', call('GET', 'billing/config', null, 'anon')[0] === 401);
check('عضو الفريق ما يدفع ← 403 (المالك فقط)', $checkout('SA', 'pro')[0] === 403);
check('مدير المنصة ما يدفع ← 403', $checkout('AD', 'pro')[0] === 403);
check('باقة بلا سعر بالريال ← 422', $checkout('A', 'free')[0] === 422);
check('باقة مطفأ دفعها الإلكتروني ← 422', $checkout('A', 'off')[0] === 422);
check('باقة موقوفة ← 422', $checkout('A', 'inactive')[0] === 422);
check('الباقة التجريبية ما تنباع ← 422', $checkout('A', 'trial')[0] === 422);
check('باقة غير موجودة ← 422', $checkout('A', '../users/x')[0] === 422);

echo "إنشاء الفاتورة\n";
[$s, $r] = $checkout('A', 'pro');
$ref = (string) ($r['ref'] ?? '');
$inv = $fakeState()['invoices'][$invoiceOf($ref)] ?? [];
check('المالك يبدأ الدفع ← رابط صفحة ميسر', $s === 200 && str_starts_with((string) ($r['url'] ?? ''), 'https://checkout.moyasar.test/') && preg_match('/^[a-f0-9]{32}$/', $ref) === 1, [$s, $r]);
check('… المبلغ من الباقة على السيرفر: 299 ر.س = 29900 هللة', ($inv['amount'] ?? 0) === 29900 && ($inv['currency'] ?? '') === 'SAR', $inv);
check('… روابط الرجوع والإشعار بمرجع الدفعة', str_ends_with((string) ($inv['success_url'] ?? ''), "/billing/return?ref=$ref")
    && str_ends_with((string) ($inv['callback_url'] ?? ''), "/api/v1/billing/notify?ref=$ref") && ($inv['metadata']['ref'] ?? '') === $ref, $inv);
check('مكتب ثاني ما يتحقق من دفعتي ← 404', call('POST', 'billing/verify', ['ref' => $ref], 'B')[0] === 404);
[$s, $r] = call('POST', 'billing/verify', ['ref' => $ref], 'A');
check('قبل الدفع: الحالة initiated والاشتراك ما تغيّر', $s === 200 && ($r['payment']['status'] ?? '') === 'initiated' && ($owner()['subscriptionBilling'] ?? '') === 'trial', [$s, $r]);

echo "التلاعب بالمبلغ\n";
$control('amount', $invoiceOf($ref), '?a=100');
$control('pay', $invoiceOf($ref));
$resetThrottle();
$notify($ref);
check('فاتورة مدفوعة بمبلغ غير مبلغ الباقة ← ما يتفعّل الاشتراك', ($owner()['subscriptionBilling'] ?? '') === 'trial' && $col('SELECT applied_at FROM billing_payments WHERE id = ?', [$ref]) === null);
// الفاتورة ترجع لمبلغها، لكن عملية الدفع داخلها 1 ر.س فقط
$control('amount', $invoiceOf($ref), '?a=29900');
$resetThrottle();
$notify($ref);
check('فاتورة «مدفوعة» وعملية الدفع داخلها بمبلغ أقل ← ما يتفعّل', ($owner()['subscriptionBilling'] ?? '') === 'trial');
$control('pay', $invoiceOf($ref)); // العميل يدفع المبلغ كاملاً

echo "الدفع والتفعيل\n";
$resetThrottle();
check('إشعار ميسر (جسم غير JSON) ← 200', $notify($ref) === 200);
$o = $owner();
$exp = strtotime((string) ($o['subscriptionExpiry'] ?? ''));
check('الاشتراك تفعّل: الباقة والمستوى والشهري', ($o['planId'] ?? '') === 'pro' && ($o['plan'] ?? '') === 'PROFESSIONAL' && ($o['subscriptionBilling'] ?? '') === 'monthly', $o);
check('… التجربة انتهت والمدة 30 يوم من اليوم (مو فوق التجربة)', abs($exp - (time() + 30 * 86400)) < 120, $o['subscriptionExpiry'] ?? null);
check('… وطلب الباقة المعلّق انشال', !isset($o['pendingPlanRequest']));
check('… وجدول الصلاحيات (office_writable) يشوف الاشتراك الجديد', $col("SELECT JSON_UNQUOTE(JSON_EXTRACT(data, '$.subscriptionBilling')) FROM users WHERE id = 'ownerA'") === 'monthly');
$rec = json_decode((string) $col("SELECT data FROM docs WHERE collection = 'subscriptionRequests' AND id = ?", ["moyasar-$ref"]), true);
check('… وانسجلت في سجل المدفوعات مفعّلة (299 ر.س، ميسر)', ($rec['status'] ?? '') === 'approved' && ($rec['amount'] ?? 0) == 299 && ($rec['currency'] ?? '') === 'SAR'
    && ($rec['source'] ?? '') === 'moyasar' && str_starts_with((string) ($rec['paymentId'] ?? ''), 'pay_'), $rec);
[$s, $r] = call('POST', 'billing/verify', ['ref' => $ref], 'A');
check('صفحة الرجوع تشوف «تم التفعيل»', ($r['payment']['status'] ?? '') === 'applied' && ($r['payment']['subscriptionExpiry'] ?? '') === ($o['subscriptionExpiry'] ?? '-'), $r);
$resetThrottle();
$notify($ref);
$resetThrottle();
call('POST', 'billing/verify', ['ref' => $ref], 'A');
check('إشعار مكرر ما يمدّد مرتين', ($owner()['subscriptionExpiry'] ?? '') === ($o['subscriptionExpiry'] ?? '-')
    && (int) $col("SELECT COUNT(*) FROM docs WHERE collection = 'subscriptionRequests'") === 1);

echo "التجديد المبكر والتزامن\n";
[, $r2] = $checkout('A', 'pro');
$ref2 = (string) ($r2['ref'] ?? '');
$control('pay', $invoiceOf($ref2));
// ثلاث إشعارات بنفس اللحظة على ثلاث سيرفرات — التفعيل لازم يصير مرة واحدة
$urls = [$base, harness_extra_server(8122), harness_extra_server(8123)];
$mh = curl_multi_init();
foreach ($urls as $u) {
    $ch = curl_init($u . 'billing/notify&ref=' . $ref2);
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_POSTFIELDS => '{}', CURLOPT_HTTPHEADER => ['Content-Type: application/json']]);
    curl_multi_add_handle($mh, $ch);
}
do { curl_multi_exec($mh, $running); curl_multi_select($mh); } while ($running > 0);
$exp2 = strtotime((string) ($owner()['subscriptionExpiry'] ?? ''));
check('تجديد قبل الانتهاء يمدّد فوق الاشتراك الساري (+30 يوم)', abs($exp2 - ($exp + 30 * 86400)) < 5, [$exp, $exp2]);
check('… وإشعارات متزامنة فعّلت مرة واحدة', (int) $col("SELECT COUNT(*) FROM docs WHERE collection = 'subscriptionRequests'") === 2
    && (int) $col('SELECT COUNT(*) FROM billing_payments WHERE applied_at IS NOT NULL') === 2);

echo "تغيير الباقة\n";
[, $r4] = $checkout('A', 'premium');
$ref4 = (string) ($r4['ref'] ?? '');
// المالك يزرع سجلاً مزيّفاً بمعرّف سجل الدفع قبل ما يدفع (المسار العام لطلبات الاشتراك)
call('POST', 'data/write', ['ops' => [['op' => 'create', 'path' => "subscriptionRequests/moyasar-$ref4", 'data' => ['amount' => 999999, 'planName' => 'مزيّف']]]], 'A');
$control('pay', $invoiceOf($ref4));
$resetThrottle();
call('POST', 'billing/verify', ['ref' => $ref4], 'A');
$o4 = $owner();
check('ثغرة: شهر من باقة أعلى ما يرقّي باقي السنة — تبدأ مدة جديدة من اليوم', ($o4['plan'] ?? '') === 'PREMIUM'
    && abs(strtotime((string) ($o4['subscriptionExpiry'] ?? '')) - (time() + 30 * 86400)) < 120, $o4['subscriptionExpiry'] ?? null);
$rec4 = json_decode((string) $col("SELECT data FROM docs WHERE collection = 'subscriptionRequests' AND id = ?", ["moyasar-$ref4"]), true);
check('ثغرة: سجل مزروع مسبقاً بمعرّف الدفعة ← يُستبدل بالسجل الحقيقي', ($rec4['amount'] ?? 0) == 499 && ($rec4['source'] ?? '') === 'moyasar', $rec4);
$exp2 = strtotime((string) ($o4['subscriptionExpiry'] ?? ''));

echo "فاتورة منتهية ومرجع مجهول\n";
[, $r3] = $checkout('A', 'pro');
$ref3 = (string) ($r3['ref'] ?? '');
$control('status', $invoiceOf($ref3), '?s=expired');
$resetThrottle();
[, $r] = call('POST', 'billing/verify', ['ref' => $ref3], 'A');
check('فاتورة منتهية ← حالتها expired وما تفعّل شي', ($r['payment']['status'] ?? '') === 'expired' && abs(strtotime((string) ($owner()['subscriptionExpiry'] ?? '')) - $exp2) < 5, $r);
check('إشعار بمرجع مجهول ← 200 بدون أي أثر', $notify(str_repeat('a', 32)) === 200);

echo "سجل المدفوعات\n";
[$s, $r] = call('GET', 'billing/payments', null, 'A');
check('المالك يشوف مدفوعات مكتبه', $s === 200 && count($r['payments'] ?? []) === 4 && !isset($r['payments'][0]['office']), [$s, count($r['payments'] ?? [])]);
check('مكتب ثاني ما يشوفها', count(call('GET', 'billing/payments', null, 'B')[1]['payments'] ?? [-1]) === 0);
check('عضو الفريق ← 403', call('GET', 'billing/payments', null, 'SA')[0] === 403);
[$s, $r] = call('GET', 'billing/payments', null, 'AD');
check('مدير المنصة يشوف الكل مع المكتب', $s === 200 && count($r['payments'] ?? []) === 4 && ($r['payments'][0]['office']['email'] ?? '') === 'a@t.l', $r['payments'][0] ?? null);

harness_finish();
