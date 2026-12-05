<?php
/**
 * خادم ميسر وهمي لاختبار الدفع (php -S ... fake_moyasar.php) — نفس شكل Invoices API الموثّق:
 * POST /v1/invoices · GET /v1/invoices/{id}، Basic بالمفتاح السري، المبلغ بالهللة (>= 100).
 * مسارات التحكم /__control/* يستدعيها الاختبار لمحاكاة دفع العميل أو تلاعب.
 * الحالة في ملف JSON (المسار من FAKE_MOYASAR_STATE).
 */

declare(strict_types=1);

const FAKE_KEY = 'sk_test_fake123';
$stateFile = getenv('FAKE_MOYASAR_STATE') ?: sys_get_temp_dir() . '/fake_moyasar.json';
$state = is_file($stateFile) ? (json_decode((string) file_get_contents($stateFile), true) ?: []) : [];
$save = function () use (&$state, $stateFile) { file_put_contents($stateFile, json_encode($state)); };
$out = function (int $status, array $body) { http_response_code($status); header('Content-Type: application/json'); echo json_encode($body); exit; };

$path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if (str_starts_with($path, '/__control/')) {
    [, , $action, $id] = array_pad(explode('/', $path), 4, '');
    if (!isset($state['invoices'][$id])) $out(404, ['message' => 'no invoice']);
    $inv = &$state['invoices'][$id];
    if ($action === 'pay') { $inv['status'] = 'paid'; $inv['payments'] = [['id' => 'pay_' . substr($id, 0, 8), 'status' => 'paid', 'amount' => $inv['amount']]]; }
    if ($action === 'status') $inv['status'] = (string) ($_GET['s'] ?? 'expired');
    if ($action === 'amount') $inv['amount'] = (int) ($_GET['a'] ?? 0);
    unset($inv);
    $save();
    $out(200, ['ok' => true]);
}

$auth = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
if ($auth !== 'Basic ' . base64_encode(FAKE_KEY . ':')) $out(401, ['type' => 'authentication_error', 'message' => 'Invalid authorization credentials']);
$state['calls'] = ($state['calls'] ?? 0) + 1;

if ($method === 'POST' && $path === '/v1/invoices') {
    $b = json_decode((string) file_get_contents('php://input'), true) ?: [];
    if (!is_int($b['amount'] ?? null) || $b['amount'] < 100 || ($b['currency'] ?? '') === '' || ($b['description'] ?? '') === '') {
        $out(400, ['type' => 'invalid_request_error', 'message' => 'Validation Failed']);
    }
    $id = sprintf('%08x-%04x-4%03x-a%03x-%012x', random_int(0, 0xffffffff), random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffffffffffff));
    $state['invoices'][$id] = ['id' => $id, 'status' => 'initiated', 'amount' => $b['amount'], 'currency' => $b['currency'],
        'description' => $b['description'], 'url' => "https://checkout.moyasar.test/invoices/$id", 'callback_url' => $b['callback_url'] ?? null,
        'success_url' => $b['success_url'] ?? null, 'back_url' => $b['back_url'] ?? null, 'metadata' => $b['metadata'] ?? null, 'payments' => []];
    $save();
    $out(201, $state['invoices'][$id]);
}
if ($method === 'GET' && preg_match('#^/v1/invoices/([a-f0-9-]+)$#', $path, $m)) {
    $save();
    if (!isset($state['invoices'][$m[1]])) $out(404, ['type' => 'api_error', 'message' => 'Object not found']);
    $out(200, $state['invoices'][$m[1]]);
}
$out(404, ['message' => 'not found']);
