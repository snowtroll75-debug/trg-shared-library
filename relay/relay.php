<?php
/**
 * TRG Prime – Shared Library: sign-in relay.
 *
 * GitHub's two device sign-in addresses refuse calls made by a web page. This file passes those
 * two calls on, for ONE GitHub App, and returns GitHub's answer. That is all it does.
 *
 * It holds no secret: the client ID below is public by design, and the device flow uses no client
 * secret. It stores nothing and logs nothing. It cannot read or change the shared library.
 *
 * Setup: put your GitHub App's client ID in CLIENT_ID, upload this file over HTTPS, and enter its
 * address in the Shared Library setup wizard.
 */
const CLIENT_ID = 'PUT-YOUR-GITHUB-APP-CLIENT-ID-HERE';

const ENDPOINTS = [
    'device_code' => 'https://github.com/login/device/code',
    'token'       => 'https://github.com/login/oauth/access_token',
];
const ALLOWED_FIELDS = [
    'device_code' => ['client_id'],
    'token'       => ['client_id', 'device_code', 'grant_type', 'refresh_token'],
];
const ALLOWED_GRANTS = ['urn:ietf:params:oauth:grant-type:device_code', 'refresh_token'];

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Accept');
header('Access-Control-Max-Age: 86400');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function answer(int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') answer(405, ['error' => 'method_not_allowed']);

$action = $_GET['action'] ?? '';
if (!isset(ENDPOINTS[$action])) answer(400, ['error' => 'unknown_action']);

$raw = file_get_contents('php://input', false, null, 0, 4096);
$input = json_decode($raw ?: '', true);
if (!is_array($input)) answer(400, ['error' => 'bad_request']);

if (CLIENT_ID === 'PUT-YOUR-GITHUB-APP-CLIENT-ID-HERE') answer(500, ['error' => 'relay_not_configured']);
if (($input['client_id'] ?? '') !== CLIENT_ID) answer(403, ['error' => 'wrong_client']);

$fields = [];
foreach (ALLOWED_FIELDS[$action] as $name) {
    if (isset($input[$name]) && is_string($input[$name]) && strlen($input[$name]) <= 512) $fields[$name] = $input[$name];
}
if ($action === 'token') {
    if (!in_array($fields['grant_type'] ?? '', ALLOWED_GRANTS, true)) answer(400, ['error' => 'unsupported_grant_type']);
    $needs = $fields['grant_type'] === 'refresh_token' ? 'refresh_token' : 'device_code';
    if (empty($fields[$needs])) answer(400, ['error' => 'bad_request']);
}

$curl = curl_init(ENDPOINTS[$action]);
curl_setopt_array($curl, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query($fields),
    CURLOPT_HTTPHEADER     => ['Accept: application/json', 'User-Agent: trg-shared-library-relay'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 15,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_SSL_VERIFYPEER => true,
]);
$body = curl_exec($curl);
$status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
curl_close($curl);

if ($body === false || $status === 0) answer(502, ['error' => 'github_unreachable']);
$decoded = json_decode($body, true);
if (!is_array($decoded)) answer(502, ['error' => 'github_bad_answer']);
// GitHub answers 200 with an "error" field while the Gamesmaster has not yet typed the code.
answer($status >= 200 && $status < 300 ? 200 : 502, $decoded);
