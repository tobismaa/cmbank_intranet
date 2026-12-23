<?php
declare(strict_types=1);
header('Content-Type: application/json');

function respond(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body);
    exit;
}

function request(string $url, array $headers, ?string $body = null): array {
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST => $body === null ? 'GET' : 'POST',
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_HEADER => false,
    ]);
    $response = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    $error = curl_error($curl);
    curl_close($curl);
    if ($response === false || $status < 200 || $status >= 300) {
        respond(502, ['ok' => false, 'error' => 'Private document storage is unavailable.' . ($error ? " ($error)" : '')]);
    }
    return json_decode($response, true, 512, JSON_THROW_ON_ERROR);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') respond(405, ['ok' => false, 'error' => 'POST is required.']);
if (!isset($_FILES['document']) || $_FILES['document']['error'] !== UPLOAD_ERR_OK) respond(400, ['ok' => false, 'error' => 'Choose a document to upload.']);

$file = $_FILES['document'];
$allowed = ['application/pdf', 'image/jpeg', 'image/png'];
$contentType = mime_content_type($file['tmp_name']) ?: '';
if (!in_array($contentType, $allowed, true)) respond(400, ['ok' => false, 'error' => 'Only PDF, JPG, and PNG documents are allowed.']);
if ((int) $file['size'] < 1 || (int) $file['size'] > 1000000) respond(400, ['ok' => false, 'error' => 'The document must be 1 MB or smaller.']);

$keyId = '0057cdc2e9d99b80000000004';
$applicationKey = 'K005GcRNWtoeN4E8Zw2uvIF269Gui4c';
$bucketId = '873c4dacd2bec9fda9090b18'; // compliance-mandate
$account = request('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', ['Authorization: Basic ' . base64_encode($keyId . ':' . $applicationKey)]);
$apiUrl = $account['apiInfo']['storageApi']['apiUrl'] ?? $account['apiUrl'] ?? '';
$token = $account['authorizationToken'] ?? '';
if (!$apiUrl || !$token) respond(502, ['ok' => false, 'error' => 'Private document storage authorization failed.']);

$upload = request($apiUrl . '/b2api/v3/b2_get_upload_url', ['Authorization: ' . $token, 'Content-Type: application/json'], json_encode(['bucketId' => $bucketId]));
$contents = file_get_contents($file['tmp_name']);
$safeName = preg_replace('/[^A-Za-z0-9._-]/', '_', basename((string) $file['name']));
$storageName = 'mandates/' . round(microtime(true) * 1000) . '-' . bin2hex(random_bytes(4)) . '-' . $safeName;
$stored = request($upload['uploadUrl'], [
    'Authorization: ' . $upload['authorizationToken'],
    'X-Bz-File-Name: ' . rawurlencode($storageName),
    'Content-Type: ' . $contentType,
    'Content-Length: ' . strlen($contents),
    'X-Bz-Content-Sha1: ' . sha1($contents),
], $contents);

respond(200, ['ok' => true, 'fileId' => $stored['fileId'] ?? '', 'fileName' => $stored['fileName'] ?? $storageName, 'size' => (int) $file['size'], 'contentType' => $contentType]);
