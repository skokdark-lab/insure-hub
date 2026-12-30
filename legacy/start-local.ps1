# ============================================================
# Local HTTP Server (Zero-dependency PowerShell 5.1)
# รันในโฟลเดอร์โปรเจกต์เพื่อเปิดใช้งาน INSURE-HUB บน localhost
# ============================================================
param(
  [int]$Port = 8080,
  [switch]$NoBrowser
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Prefix = "http://localhost:$Port/"

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"
  ".ico"  = "image/x-icon"
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "=====================================================" -ForegroundColor Yellow
Write-Host "  ตอบโจทย์ประกันภัย (INSURE-HUB) Local Server" -ForegroundColor Cyan
Write-Host "  URL:  $Prefix" -ForegroundColor Green
Write-Host "  Test: ${Prefix}tests/test-suite.html" -ForegroundColor Green
Write-Host "  กด Ctrl+C เพื่อหยุดเซิร์ฟเวอร์" -ForegroundColor Gray
Write-Host "=====================================================" -ForegroundColor Yellow

if (-not $NoBrowser) {
  Start-Process $Prefix
}

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $ReqPath = $Context.Request.Url.AbsolutePath.TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($ReqPath)) { $ReqPath = "index.html" }

    $SafePath = [System.IO.Path]::GetFullPath((Join-Path $Root ($ReqPath -replace '/', '\')))
    if (-not $SafePath.StartsWith([System.IO.Path]::GetFullPath($Root))) {
      $Context.Response.StatusCode = 403
      $Context.Response.Close()
      continue
    }

    if (Test-Path $SafePath -PathType Leaf) {
      $Ext = [System.IO.Path]::GetExtension($SafePath).ToLower()
      $ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
      $Bytes = [System.IO.File]::ReadAllBytes($SafePath)
      $Context.Response.ContentType = $ContentType
      $Context.Response.ContentLength64 = $Bytes.Length
      $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    } else {
      $Context.Response.StatusCode = 404
      $Msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $ReqPath")
      $Context.Response.ContentType = "text/plain; charset=utf-8"
      $Context.Response.OutputStream.Write($Msg, 0, $Msg.Length)
    }
    $Context.Response.Close()
  }
} finally {
  $Listener.Stop()
  $Listener.Close()
}
