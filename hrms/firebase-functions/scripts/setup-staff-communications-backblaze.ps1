$ErrorActionPreference = 'Stop'

Write-Host 'Configure Backblaze B2 for staff communication photos.'
Write-Host 'Use the private FMS bucket and a separate application key restricted to staff-communications/.'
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
  $keyId = Read-RequiredSetting 'Backblaze communications application key ID'
  do {
    $secureKey = Read-Host 'Backblaze communications application key (hidden)' -AsSecureString
    if ($secureKey.Length -gt 0) { break }
    $secureKey.Dispose()
    $secureKey = $null
    Write-Host 'Backblaze application key is empty. Paste the actual secret key, then press Enter.'
  } while ($true)
  $bucketId = Read-RequiredSetting 'Private FMS bucket ID'
  $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
  $applicationKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
  foreach ($value in @($keyId, $applicationKey, $bucketId)) {
    if ($value -match '[\s\p{Cc}]|\^V' -or $value -match '^\*+$') {
      throw 'Invalid Backblaze input. No configuration was saved.'
    }
  }

  $authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($keyId + ':' + $applicationKey))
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
    if ($api.allowed.namePrefix -ne 'staff-communications/') {
      $verificationFailure = 'Restrict the application key filename prefix to staff-communications/.'
      throw $verificationFailure
    }
    $body = @{ accountId = $account.accountId; bucketId = $bucketId } | ConvertTo-Json -Compress
    $result = Invoke-RestMethod -Uri ($api.apiUrl + '/b2api/v4/b2_list_buckets') -Method Post -Headers @{ Authorization = $account.authorizationToken } -ContentType 'application/json' -Body $body -TimeoutSec 30
    $bucket = @($result.buckets | Where-Object { $_.bucketId -eq $bucketId })
    if ($bucket.Count -ne 1) {
      $verificationFailure = 'The bucket ID was not found or is not accessible to this key.'
      throw $verificationFailure
    }
    if ($bucket[0].bucketType -ne 'allPrivate') {
      $verificationFailure = 'Staff communication photos require a private Backblaze bucket.'
      throw $verificationFailure
    }
  } catch {
    if (!$verificationFailure) {
      $status = $_.Exception.Response.StatusCode
      if ($status) {
        $verificationFailure = "Backblaze rejected the settings (HTTP $([int]$status)). Check the key and bucket permissions."
      } else {
        $verificationFailure = 'Could not verify the Backblaze key and bucket. Check the connection and retry.'
      }
    }
    throw "Backblaze verification failed: $verificationFailure No configuration was saved."
  }

  $temporaryFile = [IO.Path]::GetTempFileName()
  $settings = @{ keyId = $keyId; applicationKey = $applicationKey; bucketId = $bucketId } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText($temporaryFile, $settings, (New-Object Text.UTF8Encoding($false)))
  Write-Host 'Backblaze settings verified. Saving the server secret...'
  & npx.cmd firebase-tools functions:secrets:set STAFF_COMMUNICATIONS_BACKBLAZE_CONFIG --project hrhub-b943c --data-file $temporaryFile
  if ($LASTEXITCODE -ne 0) { throw 'Secret setup failed. Sign in to Firebase and try again.' }
  Write-Host 'Backblaze photo configuration saved. Deploy staffCommunicationsPhotos next.'
} finally {
  if ($temporaryFile -and (Test-Path -LiteralPath $temporaryFile)) { Remove-Item -LiteralPath $temporaryFile -Force }
  if ($keyPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer) }
  $applicationKey = $null
  $authorization = $null
  $settings = $null
  $value = $null
  if ($secureKey) { $secureKey.Dispose() }
}
