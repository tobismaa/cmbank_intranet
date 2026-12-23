$ErrorActionPreference = 'Stop'

Write-Host 'Configure a private Backblaze bucket for FMS. This does not use Firebase Storage.'
Write-Host 'The application key needs listBuckets, readFiles, writeFiles and deleteFiles access.'
Write-Host 'If Ctrl+V displays ^V, clear the input and paste with right-click or Shift+Insert.'
function Read-RequiredSetting([string]$Prompt) {
  while ($true) {
    $inputValue = (Read-Host $Prompt).Trim()
    if ($inputValue) { return $inputValue }
    Write-Host "$Prompt is empty. Paste its value, then press Enter."
  }
}

$secureKey = $null
$temporaryFile = $null
$keyPointer = [IntPtr]::Zero
try {
  $keyId = Read-RequiredSetting 'Backblaze application key ID'
  do {
    $secureKey = Read-Host 'Backblaze application key (hidden)' -AsSecureString
    if ($secureKey.Length -gt 0) { break }
    $secureKey.Dispose()
    $secureKey = $null
    Write-Host 'Backblaze application key is empty. Paste the actual secret key, then press Enter. Its text stays hidden.'
  } while ($true)
  $bucketId = Read-RequiredSetting 'Private FMS bucket ID'
  $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
  $applicationKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
  foreach ($value in @($keyId, $applicationKey, $bucketId)) {
    if ($value -match '[\s\p{Cc}]|\^V' -or $value -match '^\*+$') {
      throw 'Invalid Backblaze input: a setting contains whitespace, a control character, ^V or a masked placeholder. Paste the actual value using right-click or Shift+Insert. No configuration was saved.'
    }
  }
  $authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($keyId + ':' + $applicationKey))
  $stage = 'application key authorization'
  $verificationFailure = $null
  try {
    $account = Invoke-RestMethod -Uri 'https://api.backblazeb2.com/b2api/v4/b2_authorize_account' -Headers @{ Authorization = $authorization } -TimeoutSec 30
    $api = $account.apiInfo.storageApi
    if (!$api.apiUrl -or !$account.authorizationToken) {
      $verificationFailure = 'Backblaze returned an incomplete authorization response.'
      throw $verificationFailure
    }
    foreach ($capability in @('listBuckets', 'readFiles', 'writeFiles', 'deleteFiles')) {
      if ($api.allowed.capabilities -notcontains $capability) {
        $verificationFailure = "The application key is missing the required $capability capability."
        throw $verificationFailure
      }
    }
    if ($api.allowed.namePrefix -and !('fms/'.StartsWith($api.allowed.namePrefix, [StringComparison]::Ordinal))) {
      $verificationFailure = 'The key name prefix excludes FMS. Use an unrestricted prefix or fms/.'
      throw $verificationFailure
    }
    $stage = 'private bucket lookup'
    $body = @{ accountId = $account.accountId; bucketId = $bucketId } | ConvertTo-Json -Compress
    $result = Invoke-RestMethod -Uri ($api.apiUrl + '/b2api/v4/b2_list_buckets') -Method Post -Headers @{ Authorization = $account.authorizationToken } -ContentType 'application/json' -Body $body -TimeoutSec 30
    $bucket = @($result.buckets | Where-Object { $_.bucketId -eq $bucketId })
    if ($bucket.Count -ne 1) {
      $verificationFailure = 'The bucket ID was not found or is not accessible to this key. Use the bucket ID, not its name.'
      throw $verificationFailure
    }
    if ($bucket[0].bucketType -ne 'allPrivate') {
      $verificationFailure = 'The selected bucket is not private. FMS requires an allPrivate bucket.'
      throw $verificationFailure
    }
  } catch {
    if (!$verificationFailure) {
      $status = $_.Exception.Response.StatusCode
      if ($status) {
        $verificationFailure = "Backblaze rejected $stage (HTTP $([int]$status)). Check the key ID and application key, bucket access and required capabilities."
      } else {
        $verificationFailure = "Could not complete $stage. Check your internet connection, proxy and TLS settings, then retry."
      }
    }
    throw "Backblaze verification failed: $verificationFailure No configuration was saved."
  }
  $temporaryFile = [IO.Path]::GetTempFileName()
  $settings = @{ keyId = $keyId; applicationKey = $applicationKey; bucketId = $bucketId } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText($temporaryFile, $settings, (New-Object Text.UTF8Encoding($false)))
  Write-Host 'Private bucket verified. Saving the backend configuration to Secret Manager...'
  & npx.cmd firebase-tools functions:secrets:set FMS_BACKBLAZE_CONFIG --project hrhub-b943c --data-file $temporaryFile
  if ($LASTEXITCODE -ne 0) { throw 'Secret setup failed. Sign in to Firebase and try again.' }
  Write-Host 'Backblaze configuration saved. Deploy fmsFiles next. Keep this bucket for existing FMS files.'
} finally {
  if ($temporaryFile -and (Test-Path -LiteralPath $temporaryFile)) { Remove-Item -LiteralPath $temporaryFile -Force }
  if ($keyPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer) }
  $applicationKey = $null
  $authorization = $null
  $settings = $null
  $value = $null
  if ($secureKey) { $secureKey.Dispose() }
}
