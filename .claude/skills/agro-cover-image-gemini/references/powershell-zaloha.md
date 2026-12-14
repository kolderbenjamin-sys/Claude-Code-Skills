# Záložní postup: upload coveru a PUT v PowerShellu

Použij jen tam, kde nejde spustit `python3 .claude/skills/agro-journalist/scripts/clanky.py cover`
(lokální Windows bez Pythonu). Jinak vždy skript: kontroluje alt, velikost, existující cover
i výsledek.

Obrázek nad 10 MB nejdřív zmenši (JPEG kvalita 85, pak 70) přes System.Drawing.

## 1. Upload na Cloudinary (složka ČLÁNKY)
Nahraď `[IMG_PATH]` a `[MIME_TYPE]` (image/jpeg, image/png, image/webp).

```powershell
$filePath = "[IMG_PATH]"
$cloudName = [System.Environment]::GetEnvironmentVariable('CLOUDINARY_CLOUD_NAME', 'User')
$apiKey    = [System.Environment]::GetEnvironmentVariable('CLOUDINARY_API_KEY', 'User')
$apiSecret = [System.Environment]::GetEnvironmentVariable('CLOUDINARY_API_SECRET', 'User')
if (-not $cloudName -or -not $apiKey -or -not $apiSecret) {
    Write-Output "[COVER-GEMINI] CHYBA — Cloudinary env proměnné chybí (CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET). Viz SECRETS.md."
    exit 1
}
$folder = "ČLÁNKY"

$epoch = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$timestamp = $epoch.ToString()
$paramString = "folder=$folder&overwrite=true&timestamp=$timestamp" + $apiSecret
$sha1 = [System.Security.Cryptography.SHA1]::Create()
$bytes = [System.Text.Encoding]::UTF8.GetBytes($paramString)
$hash = $sha1.ComputeHash($bytes)
$signature = -join ($hash | ForEach-Object { $_.ToString("x2") })

$boundary = [System.Guid]::NewGuid().ToString()
$LF = "`r`n"
$url = "https://api.cloudinary.com/v1_1/$cloudName/image/upload"
$webRequest = [System.Net.HttpWebRequest]::Create($url)
$webRequest.Method = "POST"
$webRequest.ContentType = "multipart/form-data; boundary=$boundary"
$webRequest.Timeout = 120000
$requestStream = $webRequest.GetRequestStream()
$encoding = [System.Text.Encoding]::UTF8

function Add-FormField($stream, $boundary, $name, $value) {
    $fieldData = "--$boundary$LF" + "Content-Disposition: form-data; name=`"$name`"$LF$LF" + "$value$LF"
    $b = $encoding.GetBytes($fieldData)
    $stream.Write($b, 0, $b.Length)
}
Add-FormField $requestStream $boundary "api_key" $apiKey
Add-FormField $requestStream $boundary "timestamp" $timestamp
Add-FormField $requestStream $boundary "signature" $signature
Add-FormField $requestStream $boundary "folder" $folder
Add-FormField $requestStream $boundary "overwrite" "true"

$mimeType = "[MIME_TYPE]"
$fileName = [System.IO.Path]::GetFileName($filePath)
$fileHeader = "--$boundary$LF" + "Content-Disposition: form-data; name=`"file`"; filename=`"$fileName`"$LF" + "Content-Type: $mimeType$LF$LF"
$headerBytes = $encoding.GetBytes($fileHeader)
$requestStream.Write($headerBytes, 0, $headerBytes.Length)

$fileStream = [System.IO.File]::OpenRead($filePath)
$fileStream.CopyTo($requestStream)
$fileStream.Close()
$endBytes = $encoding.GetBytes("$LF--$boundary--$LF")
$requestStream.Write($endBytes, 0, $endBytes.Length)
$requestStream.Close()

try {
    $response = $webRequest.GetResponse()
    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    Write-Output "SUCCESS: $($reader.ReadToEnd())"
} catch [System.Net.WebException] {
    $errReader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
    Write-Output "ERROR: $($errReader.ReadToEnd())"
}
```

Z odpovědi `SUCCESS:` vezmi `secure_url`.

## 2. PUT cover a alt
```powershell
$token = [System.Environment]::GetEnvironmentVariable('AI_API_KEY', 'User')
$body = @{ id = "[ARTICLE.id]"; cover_image_url = "[CLOUDINARY_URL]"; cover_image_alt = "[ALT_TEXT]" }
# Jen když zadání výslovně řeklo „publikuj" a článek je draft:
# $body.status = "published"
$bytes = [System.Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))
$r = Invoke-WebRequest -Uri "https://profifarmar.cz/api/webhook.php" -Method PUT `
  -Headers @{ "Authorization" = "Bearer $token"; "Content-Type" = "application/json; charset=utf-8" } `
  -Body $bytes -UseBasicParsing
Write-Output $r.Content
```

Ověř `"success":true`. Hláška „Nebyly provedeny žádné změny“ = nic se nezapsalo.
